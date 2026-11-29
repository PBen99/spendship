import { Hono } from "hono";
import type { AppEnv } from "../env";
import { badMonth, notFound } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthRange } from "../shared/dates";
import type { Category } from "../shared/expense";
import { sortCategories } from "../shared/stats";
import type { Stats } from "../shared/types";
import { loadOwnedSheet } from "./sheets";

export const stats = new Hono<AppEnv>();

stats.use("/stats", requireUser);

stats.get("/stats", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);

  // A present `sheet` parameter must name one of the user's sheets, even when empty.
  const sheetId = c.req.query("sheet");
  const [scope, scopeBinds] = sheetId === undefined ? ["", []] : [" AND s.id = ?", [sheetId]];
  const binds = [c.var.user.id, ...scopeBinds, ...monthRange(month)];
  const base = `FROM expenses e JOIN sheets s ON s.id = e.sheet_id
        WHERE s.owner_id = ?${scope} AND e.spent_on >= ? AND e.spent_on < ? AND e.currency = 'VND'`;

  const [owned, ready, draft] = await Promise.all([
    sheetId === undefined ? true : loadOwnedSheet(c, sheetId),
    c.env.DB.prepare(
      `SELECT e.category AS category, SUM(e.amount) AS amount, COUNT(*) AS n ${base}
          AND e.status = 'ready' GROUP BY e.category`,
    )
      .bind(...binds)
      .all<{ category: Category; amount: number; n: number }>(),
    // An aggregate without GROUP BY always returns exactly one row.
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(e.amount), 0) AS amount, MIN(e.id) AS id ${base} AND e.status = 'draft'`,
    )
      .bind(...binds)
      .first<{ n: number; amount: number; id: string }>()
      .then((row) => row!),
  ]);
  if (!owned) return notFound(c);

  const categories = sortCategories(ready.results.map((r) => ({ category: r.category, amount: r.amount, count: r.n })));
  const body: Stats = {
    month,
    total: categories.reduce((sum, r) => sum + r.amount, 0),
    categories,
    drafts: { count: draft.n, amount: draft.amount, onlyId: draft.n === 1 ? draft.id : null },
  };
  return c.json(body);
});
