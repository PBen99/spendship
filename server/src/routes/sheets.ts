import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { badMonth, notFound, readJson } from "../lib/json";
import { str, type FieldErrors } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthRange, prevMonth } from "../shared/dates";
import { checkCurrency, checkSheetName } from "../shared/expense";
import { checkParticipantName } from "../shared/participants";
import type { Counts, Currency, Totals } from "../shared/money";
import type { MonthSummary, Sheet, Summary } from "../shared/types";
import { participantBalances, sheetBalanceSummary } from "./balance-queries";

export type SheetRow = {
  id: string;
  owner_id: string;
  name: string;
  currency: Currency;
  created_at: number;
  activity_at: number;
  members: number;
};

/** Counts the active participants of sheet alias `s`. */
const MEMBERS = "(SELECT COUNT(*) FROM participants p WHERE p.sheet_id = s.id AND p.removed_at IS NULL) AS members";

export const sheets = new Hono<AppEnv>();

sheets.use("/sheets", requireUser);
sheets.use("/sheets/*", requireUser);
sheets.use("/summary", requireUser);

/** The sheet when it belongs to the signed-in user, otherwise null (callers answer 404). */
export async function loadOwnedSheet(c: AppContext, id: string): Promise<SheetRow | null> {
  return c.env.DB.prepare(`SELECT s.*, ${MEMBERS} FROM sheets s WHERE s.id = ? AND s.owner_id = ?`)
    .bind(id, c.var.user.id)
    .first<SheetRow>();
}

/**
 * The id of the owner's participant on a sheet. Sheets created by the previous Worker between the
 * 0003 migration and the deploy have none; it is created here, as the migration's backfill would.
 */
export async function ownerParticipant(db: D1Database, sheetId: string): Promise<string> {
  const find = db.prepare("SELECT id FROM participants WHERE sheet_id = ? AND user_id IS NOT NULL").bind(sheetId);
  const row = await find.first<{ id: string }>();
  if (row) return row.id;
  await db
    .prepare(
      `INSERT INTO participants (id, sheet_id, name, user_id, created_at)
       SELECT ?, s.id, u.display_name, s.owner_id, s.created_at
         FROM sheets s JOIN users u ON u.id = s.owner_id
        WHERE s.id = ? AND NOT EXISTS (SELECT 1 FROM participants p WHERE p.sheet_id = s.id AND p.user_id IS NOT NULL)`,
    )
    .bind(crypto.randomUUID(), sheetId)
    .run();
  const created = await find.first<{ id: string }>();
  if (!created) throw new Error(`sheet ${sheetId} has no owner`);
  return created.id;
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
    .bind(...binds, ...monthRange(month))
    .all<{ sheet_id: string; currency: Currency; total: number }>();
  const map = new Map<string, Totals>();
  for (const r of results) map.set(r.sheet_id, { ...map.get(r.sheet_id), [r.currency]: r.total });
  return map;
}

/** The owner's own part of Ready totals and counts per currency across all sheets for one month. */
async function monthSummary(db: D1Database, owner: string, month: string): Promise<MonthSummary> {
  const { results } = await db
    .prepare(
      `SELECT e.currency AS currency, SUM(my.amount) AS total, COUNT(*) AS n
         FROM expenses e JOIN sheets s ON s.id = e.sheet_id
         JOIN expense_shares my ON my.expense_id = e.id
         JOIN participants mp ON mp.id = my.participant_id AND mp.user_id IS NOT NULL
        WHERE s.owner_id = ? AND e.status = 'ready' AND my.amount > 0 AND e.spent_on >= ? AND e.spent_on < ?
        GROUP BY e.currency`,
    )
    .bind(owner, ...monthRange(month))
    .all<{ currency: Currency; total: number; n: number }>();
  const totals: Totals = {};
  const counts: Counts = {};
  for (const r of results) {
    totals[r.currency] = r.total;
    counts[r.currency] = r.n;
  }
  return { totals, counts };
}

type SheetBalance = { myBalance: number; settled: boolean };
const EVEN: SheetBalance = { myBalance: 0, settled: true };

function toSheet(row: SheetRow, totals: Totals = {}, balance: SheetBalance = EVEN): Sheet {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    activityAt: row.activity_at,
    members: row.members,
    totals,
    myBalance: balance.myBalance,
    settled: balance.settled,
  };
}

/** The owner's balance and whether it is settled, for one sheet. */
async function oneSheetBalance(db: D1Database, sheetId: string): Promise<SheetBalance> {
  return sheetBalanceSummary(await participantBalances(db, "s.id = ?", [sheetId])).get(sheetId) ?? EVEN;
}

sheets.get("/sheets", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);
  const owner = c.var.user.id;
  const [{ results }, totals, rows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT s.*, ${MEMBERS} FROM sheets s WHERE s.owner_id = ? ORDER BY s.activity_at DESC, s.created_at DESC`,
    )
      .bind(owner)
      .all<SheetRow>(),
    readyTotals(c.env.DB, "s.owner_id = ?", [owner], month),
    participantBalances(c.env.DB, "s.owner_id = ?", [owner]),
  ]);
  const balances = sheetBalanceSummary(rows);
  return c.json({ sheets: results.map((r) => toSheet(r, totals.get(r.id), balances.get(r.id))) });
});

sheets.get("/summary", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);
  const owner = c.var.user.id;
  const [current, previous, rows, order] = await Promise.all([
    monthSummary(c.env.DB, owner, month),
    monthSummary(c.env.DB, owner, prevMonth(month)),
    participantBalances(c.env.DB, "s.owner_id = ?", [owner]),
    c.env.DB.prepare("SELECT id FROM sheets WHERE owner_id = ? ORDER BY activity_at DESC, created_at DESC")
      .bind(owner)
      .all<{ id: string }>(),
  ]);
  const balances = sheetBalanceSummary(rows);
  const unsettledSheets = order.results.map((r) => r.id).filter((id) => balances.get(id)?.settled === false);
  const body: Summary = { month: current, previous, unsettledSheets };
  return c.json(body);
});

sheets.post("/sheets", async (c) => {
  const body = await readJson(c);
  const name = str(body.name).trim();
  const errors: FieldErrors = {};
  const nameError = checkSheetName(name);
  if (nameError) errors.name = nameError;
  const currencyError = checkCurrency(body.currency);
  if (currencyError) errors.currency = currencyError;

  const owner = c.var.user;
  const names = Array.isArray(body.participants) ? body.participants.map((n) => str(n).trim()) : [];
  const accepted: string[] = [];
  for (const n of names) {
    const problem = checkParticipantName(n, [owner.display_name, ...accepted], 1 + accepted.length);
    if (problem) {
      errors.participants = problem;
      break;
    }
    accepted.push(n);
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
    members: 1 + accepted.length,
  };
  const addParticipant = c.env.DB.prepare(
    "INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES (?, ?, ?, ?, ?)",
  );
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(row.id, row.owner_id, row.name, row.currency, row.created_at, row.activity_at),
    addParticipant.bind(crypto.randomUUID(), row.id, owner.display_name, owner.id, now),
    ...accepted.map((n) => addParticipant.bind(crypto.randomUUID(), row.id, n, null, now)),
  ]);
  return c.json({ sheet: toSheet(row) }, 201);
});

sheets.get("/sheets/:id", async (c) => {
  const month = c.req.query("month");
  if (month !== undefined && !isMonth(month)) return badMonth(c);
  const row = await loadOwnedSheet(c, c.req.param("id"));
  if (!row) return notFound(c);
  const [totals, balance] = await Promise.all([
    month ? readyTotals(c.env.DB, "s.id = ?", [row.id], month) : undefined,
    oneSheetBalance(c.env.DB, row.id),
  ]);
  return c.json({ sheet: toSheet(row, totals?.get(row.id), balance) });
});

sheets.patch("/sheets/:id", async (c) => {
  const monthParam = c.req.query("month");
  if (monthParam !== undefined && !isMonth(monthParam)) return badMonth(c);
  const row = await loadOwnedSheet(c, c.req.param("id"));
  if (!row) return notFound(c);

  const body = await readJson(c);
  const errors: FieldErrors = {};
  let name = row.name;
  if ("name" in body) {
    name = str(body.name).trim();
    const nameError = checkSheetName(name);
    if (nameError) errors.name = nameError;
  }
  const currencyError = checkCurrency(body.currency);
  if (currencyError) errors.currency = currencyError;
  if (Object.keys(errors).length > 0) return c.json({ errors }, 400);

  const now = Date.now();
  await c.env.DB.prepare("UPDATE sheets SET name = ?, currency = ?, activity_at = ? WHERE id = ?")
    .bind(name, row.currency, now, row.id)
    .run();
  const updated: SheetRow = { ...row, name, activity_at: now };
  const [totals, balance] = await Promise.all([
    monthParam ? readyTotals(c.env.DB, "s.id = ?", [row.id], monthParam) : undefined,
    oneSheetBalance(c.env.DB, row.id),
  ]);
  return c.json({ sheet: toSheet(updated, totals?.get(row.id), balance) });
});

/** Spec 015: the owner deletes a sheet; expenses, history, shares, participants and payments go by cascade. */
sheets.delete("/sheets/:id", async (c) => {
  const row = await loadOwnedSheet(c, c.req.param("id"));
  if (!row) return notFound(c);
  await c.env.DB.prepare("DELETE FROM sheets WHERE id = ? AND owner_id = ?").bind(row.id, c.var.user.id).run();
  return c.body(null, 204);
});
