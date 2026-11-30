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
  // Only the owner's own part counts (spec 006); the owner's participant is the one with a user.
  const mine = `JOIN expense_shares my ON my.expense_id = e.id
        JOIN participants mp ON mp.id = my.participant_id AND mp.user_id IS NOT NULL`;
  // Drafts may have no amount and so no part: the owner's part is left-joined as one unit.
  const minePart = `LEFT JOIN (SELECT x.expense_id, x.amount FROM expense_shares x
        JOIN participants xp ON xp.id = x.participant_id AND xp.user_id IS NOT NULL) my ON my.expense_id = e.id`;
  const base = (join: string) => `FROM expenses e JOIN sheets s ON s.id = e.sheet_id ${join}
        WHERE s.owner_id = ?${scope} AND e.spent_on >= ? AND e.spent_on < ? AND e.currency = 'VND'`;

  const [owned, ready, draft] = await Promise.all([
    sheetId === undefined ? true : loadOwnedSheet(c, sheetId),
    c.env.DB.prepare(
      `SELECT e.category AS category, SUM(my.amount) AS amount, COUNT(*) AS n ${base(mine)}
          AND my.amount > 0 AND e.status = 'ready' GROUP BY e.category`,
    )
      .bind(...binds)
      .all<{ category: Category; amount: number; n: number }>(),
    // An aggregate without GROUP BY always returns exactly one row.
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(my.amount), 0) AS amount, MIN(e.id) AS id ${base(minePart)}
          AND e.status = 'draft' AND (e.amount IS NULL OR my.amount > 0)`,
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
