import type { Share, SplitContext, SplitMethod } from "../shared/splits";
import { sheetOrder } from "./access";
import { ownerParticipant } from "./sheets";

/**
 * Selected next to `e.*`: the signed-in user's part, how many people have a part, and the sum of the
 * parts. Its one parameter is the user's id, so it is bound before the query's other values.
 */
export const SHARE_COLUMNS = `
  (SELECT x.amount FROM expense_shares x JOIN participants p ON p.id = x.participant_id
    WHERE x.expense_id = e.id AND p.user_id = ?) AS my_share,
  (SELECT COUNT(*) FROM expense_shares x WHERE x.expense_id = e.id AND x.amount > 0) AS share_count,
  (SELECT COALESCE(SUM(x.amount), 0) FROM expense_shares x WHERE x.expense_id = e.id) AS share_sum`;

export type ShareColumns = { my_share: number | null; share_count: number; share_sum: number };

export async function loadSplitContext(db: D1Database, sheetId: string, expenseId: string | null): Promise<SplitContext> {
  const ownerId = await ownerParticipant(db, sheetId);
  const [people, stored, method] = await Promise.all([
    db
      .prepare(`SELECT p.id, p.removed_at FROM participants p WHERE p.sheet_id = ? ORDER BY ${sheetOrder("p")}`)
      .bind(sheetId)
      .all<{ id: string; removed_at: number | null }>(),
    expenseId === null
      ? null
      : db
          .prepare(
            `SELECT x.participant_id AS participantId, x.amount AS amount FROM expense_shares x
               JOIN participants p ON p.id = x.participant_id
              WHERE x.expense_id = ? ORDER BY ${sheetOrder("p")}`,
          )
          .bind(expenseId)
          .all<Share>(),
    expenseId === null ? null : db.prepare("SELECT split_method FROM expenses WHERE id = ?").bind(expenseId).first<SplitMethod>("split_method"),
  ]);
  const order = people.results.map((p) => p.id);
  const keepsOthers = (stored?.results ?? []).some((s) => s.participantId !== ownerId);
  const active = new Set(people.results.filter((p) => p.removed_at === null).map((p) => p.id));
  return {
    order,
    active,
    current: stored && method ? { method, shares: stored.results } : null,
    ownerId,
    shared: active.size > 1 || keepsOthers,
  };
}

/**
 * Replaces the split of an expense; run in the same batch as the expense write that set its
 * `updated_at` to `writtenAt`. Each statement runs only when that write went through (spec 011).
 */
export function splitWrites(db: D1Database, expenseId: string, method: SplitMethod, shares: readonly Share[], writtenAt: number): D1PreparedStatement[] {
  const written = "EXISTS (SELECT 1 FROM expenses WHERE id = ?1 AND updated_at = ?2)";
  return [
    db.prepare("UPDATE expenses SET split_method = ?3 WHERE id = ?1 AND updated_at = ?2").bind(expenseId, writtenAt, method),
    db.prepare(`DELETE FROM expense_shares WHERE expense_id = ?1 AND ${written}`).bind(expenseId, writtenAt),
    ...shares.map((s) =>
      db
        .prepare(`INSERT INTO expense_shares (expense_id, participant_id, amount) SELECT ?1, ?3, ?4 WHERE ${written}`)
        .bind(expenseId, writtenAt, s.participantId, s.amount),
    ),
  ];
}

/** The share columns a read by participant `me` would return after writing `shares`. */
export function shareColumns(me: string, shares: readonly Share[]): ShareColumns {
  return {
    my_share: shares.find((s) => s.participantId === me)?.amount ?? null,
    share_count: shares.filter((s) => s.amount > 0).length,
    share_sum: shares.reduce((sum, s) => sum + s.amount, 0),
  };
}
