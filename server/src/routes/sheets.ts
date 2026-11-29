import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { readJson } from "../lib/json";
import { str, type FieldErrors } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthStart, nextMonth, prevMonth } from "../shared/dates";
import { CURRENCY_MESSAGE, checkSheetName } from "../shared/expense";
import type { Counts, Currency, Totals } from "../shared/money";
import type { MonthSummary, Sheet, Summary } from "../shared/types";

export type SheetRow = {
  id: string;
  owner_id: string;
  name: string;
  currency: Currency;
  created_at: number;
  activity_at: number;
};

export const sheets = new Hono<AppEnv>();

sheets.use("/sheets", requireUser);
sheets.use("/sheets/*", requireUser);
sheets.use("/summary", requireUser);

const notFound = (c: AppContext) => c.json({ error: "not_found" }, 404);
const badMonth = (c: AppContext) => c.json({ error: "bad_month" }, 400);

/** The sheet when it belongs to the signed-in user, otherwise null (callers answer 404). */
export async function loadOwnedSheet(c: AppContext, id: string): Promise<SheetRow | null> {
  return c.env.DB.prepare("SELECT * FROM sheets WHERE id = ? AND owner_id = ?")
    .bind(id, c.var.user.id)
    .first<SheetRow>();
}

/** Marks the sheet as changed now; for use inside batches with the expense writes. */
export function touchSheet(db: D1Database, sheetId: string, now: number): D1PreparedStatement {
  return db.prepare("UPDATE sheets SET activity_at = ? WHERE id = ?").bind(now, sheetId);
}

/** Ready totals per sheet for one month, for the sheets selected by `sheetWhere` (on table `s`). */
async function readyTotals(
  db: D1Database,
  sheetWhere: string,
  binds: string[],
  month: string,
): Promise<Map<string, Totals>> {
  const { results } = await db
    .prepare(
      `SELECT e.sheet_id AS sheet_id, e.currency AS currency, SUM(e.amount) AS total
         FROM expenses e JOIN sheets s ON s.id = e.sheet_id
        WHERE ${sheetWhere} AND e.status = 'ready' AND e.spent_on >= ? AND e.spent_on < ?
        GROUP BY e.sheet_id, e.currency`,
    )
    .bind(...binds, monthStart(month), monthStart(nextMonth(month)))
    .all<{ sheet_id: string; currency: Currency; total: number }>();
  const map = new Map<string, Totals>();
  for (const r of results) map.set(r.sheet_id, { ...map.get(r.sheet_id), [r.currency]: r.total });
  return map;
}

/** Ready totals and counts per currency across all of the owner's sheets for one month. */
async function monthSummary(db: D1Database, owner: string, month: string): Promise<MonthSummary> {
  const { results } = await db
    .prepare(
      `SELECT e.currency AS currency, SUM(e.amount) AS total, COUNT(*) AS n
         FROM expenses e JOIN sheets s ON s.id = e.sheet_id
        WHERE s.owner_id = ? AND e.status = 'ready' AND e.spent_on >= ? AND e.spent_on < ?
        GROUP BY e.currency`,
    )
    .bind(owner, monthStart(month), monthStart(nextMonth(month)))
    .all<{ currency: Currency; total: number; n: number }>();
  const totals: Totals = {};
  const counts: Counts = {};
  for (const r of results) {
    totals[r.currency] = r.total;
    counts[r.currency] = r.n;
  }
  return { totals, counts };
}

function toSheet(row: SheetRow, totals: Totals = {}): Sheet {
  return { id: row.id, name: row.name, currency: row.currency, activityAt: row.activity_at, totals };
}

sheets.get("/sheets", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);
  const owner = c.var.user.id;
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM sheets WHERE owner_id = ? ORDER BY activity_at DESC, created_at DESC",
  )
    .bind(owner)
    .all<SheetRow>();
  const totals = await readyTotals(c.env.DB, "s.owner_id = ?", [owner], month);
  return c.json({ sheets: results.map((r) => toSheet(r, totals.get(r.id))) });
});

sheets.get("/summary", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);
  const owner = c.var.user.id;
  const [current, previous] = await Promise.all([
    monthSummary(c.env.DB, owner, month),
    monthSummary(c.env.DB, owner, prevMonth(month)),
  ]);
  const body: Summary = { month: current, previous };
  return c.json(body);
});

sheets.post("/sheets", async (c) => {
  const body = await readJson(c);
  const name = str(body.name).trim();
  const errors: FieldErrors = {};
  const nameError = checkSheetName(name);
  if (nameError) errors.name = nameError;
  if (body.currency !== undefined && body.currency !== null && body.currency !== "VND") {
    errors.currency = CURRENCY_MESSAGE;
  }
  if (Object.keys(errors).length > 0) return c.json({ errors }, 400);

  const now = Date.now();
  const row: SheetRow = {
    id: crypto.randomUUID(),
    owner_id: c.var.user.id,
    name,
    currency: "VND",
    created_at: now,
    activity_at: now,
  };
  await c.env.DB.prepare(
    "INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(row.id, row.owner_id, row.name, row.currency, row.created_at, row.activity_at)
    .run();
  return c.json({ sheet: toSheet(row) }, 201);
});

sheets.get("/sheets/:id", async (c) => {
  const month = c.req.query("month");
  if (month !== undefined && !isMonth(month)) return badMonth(c);
  const row = await loadOwnedSheet(c, c.req.param("id"));
  if (!row) return notFound(c);
  const totals = month ? await readyTotals(c.env.DB, "s.id = ?", [row.id], month) : undefined;
  return c.json({ sheet: toSheet(row, totals?.get(row.id)) });
});

sheets.patch("/sheets/:id", async (c) => {
  const monthParam = c.req.query("month");
  if (monthParam !== undefined && !isMonth(monthParam)) return badMonth(c);
  const row = await loadOwnedSheet(c, c.req.param("id"));
  if (!row) return notFound(c);

  const body = await readJson(c);
  const errors: FieldErrors = {};
  let name = row.name;
  let currency = row.currency;
  if ("name" in body) {
    name = str(body.name).trim();
    const nameError = checkSheetName(name);
    if (nameError) errors.name = nameError;
  }
  if (body.currency !== undefined && body.currency !== null) {
    if (body.currency === "VND") currency = "VND";
    else errors.currency = CURRENCY_MESSAGE;
  }
  if (Object.keys(errors).length > 0) return c.json({ errors }, 400);

  const now = Date.now();
  await c.env.DB.prepare("UPDATE sheets SET name = ?, currency = ?, activity_at = ? WHERE id = ?")
    .bind(name, currency, now, row.id)
    .run();
  const updated: SheetRow = { ...row, name, currency, activity_at: now };
  const totals = monthParam ? await readyTotals(c.env.DB, "s.id = ?", [row.id], monthParam) : undefined;
  return c.json({ sheet: toSheet(updated, totals?.get(row.id)) });
});
