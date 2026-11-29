import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthStart, nextMonth } from "../shared/dates";
import type { Category } from "../shared/expense";
import { sortCategories } from "../shared/stats";
import type { Stats } from "../shared/types";
import { loadOwnedSheet } from "./sheets";

export const stats = new Hono<AppEnv>();

stats.use("/stats", requireUser);

stats.get("/stats", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return c.json({ error: "bad_month" }, 400);

  // A present `sheet` parameter must name one of the user's sheets, even when empty.
  const sheetId = c.req.query("sheet");
  if (sheetId !== undefined && !(await loadOwnedSheet(c, sheetId))) return c.json({ error: "not_found" }, 404);

  const scope = sheetId === undefined ? "" : " AND s.id = ?";
  const binds = [c.var.user.id, ...(sheetId === undefined ? [] : [sheetId]), monthStart(month), monthStart(nextMonth(month))];
  const base = `FROM expenses e JOIN sheets s ON s.id = e.sheet_id
        WHERE s.owner_id = ?${scope} AND e.spent_on >= ? AND e.spent_on < ? AND e.currency = 'VND'`;

  const [ready, draft] = await Promise.all([
    c.env.DB.prepare(
      `SELECT e.category AS category, SUM(e.amount) AS amount, COUNT(*) AS n ${base}
          AND e.status = 'ready' GROUP BY e.category`,
    )
      .bind(...binds)
      .all<{ category: Category; amount: number; n: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(e.amount), 0) AS amount, MIN(e.id) AS id ${base} AND e.status = 'draft'`,
    )
      .bind(...binds)
      .first<{ n: number; amount: number; id: string | null }>(),
  ]);

  const categories = sortCategories(ready.results.map((r) => ({ category: r.category, amount: r.amount, count: r.n })));
  const count = draft?.n ?? 0;
  const body: Stats = {
    month,
    total: categories.reduce((sum, r) => sum + r.amount, 0),
    categories,
    drafts: { count, amount: draft?.amount ?? 0, onlyId: count === 1 ? (draft?.id ?? null) : null },
  };
  return c.json(body);
});
