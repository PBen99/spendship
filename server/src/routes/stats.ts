import { Hono } from "hono";
import type { AppEnv } from "../env";
import { badMonth, notFound } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthRange } from "../shared/dates";
import type { Category } from "../shared/expense";
import { sortCategories } from "../shared/stats";
import type { Stats } from "../shared/types";
import { IN_SHEET, loadSheet } from "./access";

export const stats = new Hono<AppEnv>();

stats.use("/stats", requireUser);

stats.get("/stats", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);

  // A present `sheet` parameter must name one of the user's sheets, even when empty.
  const sheetId = c.req.query("sheet");
  const [scope, scopeBinds] = sheetId === undefined ? ["", []] : [" AND s.id = ?", [sheetId]];
  const me = c.var.user.id;
  const range = monthRange(month);
  // Only the user's own part counts (spec 006): their participant is the one linked to their account,
  // which also limits this to the sheets they are in (spec 009).
  const mine = `JOIN expense_shares my ON my.expense_id = e.id
        JOIN participants mp ON mp.id = my.participant_id AND mp.user_id = ?`;
  // Drafts may have no amount and so no part: the user's part is left-joined as one unit. Drafts are
  // seen only by their creator, in sheets the user is still in.
  const minePart = `LEFT JOIN (SELECT x.expense_id, x.amount FROM expense_shares x
        JOIN participants xp ON xp.id = x.participant_id AND xp.user_id = ?) my ON my.expense_id = e.id`;
  const base = (join: string, where: string) => `FROM expenses e JOIN sheets s ON s.id = e.sheet_id ${join}
        WHERE ${where}${scope} AND e.spent_on >= ? AND e.spent_on < ? AND e.currency = 'VND'`;

  const [inSheet, ready, draft] = await Promise.all([
    sheetId === undefined ? true : loadSheet(c, sheetId),
    c.env.DB.prepare(
      `SELECT e.category AS category, SUM(my.amount) AS amount, COUNT(*) AS n ${base(mine, "1 = 1")}
          AND my.amount > 0 AND e.status = 'ready' GROUP BY e.category`,
    )
      .bind(me, ...scopeBinds, ...range)
      .all<{ category: Category; amount: number; n: number }>(),
    // An aggregate without GROUP BY always returns exactly one row.
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(my.amount), 0) AS amount, MIN(e.id) AS id ${base(minePart, `e.created_by = ? AND ${IN_SHEET}`)}
          AND e.status = 'draft' AND (e.amount IS NULL OR my.amount > 0)`,
    )
      .bind(me, me, me, me, ...scopeBinds, ...range)
      .first<{ n: number; amount: number; id: string }>()
      .then((row) => row!),
  ]);
  if (!inSheet) return notFound(c);

  const categories = sortCategories(ready.results.map((r) => ({ category: r.category, amount: r.amount, count: r.n })));
  const body: Stats = {
    month,
    total: categories.reduce((sum, r) => sum + r.amount, 0),
    categories,
    drafts: { count: draft.n, amount: draft.amount, onlyId: draft.n === 1 ? draft.id : null },
  };
  return c.json(body);
});
