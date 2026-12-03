import { resolveSplit, splitEqually, type Share, type SplitInput, type SplitMethod } from "../shared/splits";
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

export type SplitContext = {
  /** Every participant of the sheet in sheet order (owner first, then created_at, then rowid). */
  order: string[];
  active: Set<string>;
  /** The stored split of the expense, null for a new expense. */
  current: { method: SplitMethod; shares: Share[] } | null;
  ownerId: string;
  /** More than one active participant, or the expense still holds a part of someone but the owner. */
  shared: boolean;
};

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

export type Plan = { ok: true; method: SplitMethod; shares: Share[] } | { ok: false; error: string };

/**
 * The split to store. A private sheet always stores the owner alone; otherwise the requested split,
 * or (none requested) equal between the stored people (all active people for a new expense or one
 * without parts), with an exact split kept as it is.
 */
export function planSplit(ctx: SplitContext, input: SplitInput | null, amount: number | null, storedAmount: number | null = null): Plan {
  if (!ctx.shared) {
    return { ok: true, method: "equal", shares: amount === null ? [] : [{ participantId: ctx.ownerId, amount }] };
  }
  const stored = ctx.current?.shares ?? [];
  if (input) {
    const allowed = new Set([...ctx.active, ...stored.map((s) => s.participantId)]);
    const r = resolveSplit(input, amount, ctx.order, allowed);
    return r.ok ? { ok: true, method: input.method, shares: r.shares } : r;
  }
  if (amount === null) return { ok: true, method: ctx.current?.method ?? "equal", shares: [] };
  // An unchanged amount keeps the stored parts, so an unrelated edit never moves the leftover đồng.
  if (ctx.current && stored.length > 0 && amount === storedAmount) return { ok: true, method: ctx.current.method, shares: stored };
  if (ctx.current?.method === "exact" && stored.length > 0) return { ok: true, method: "exact", shares: stored };
  const ids = stored.length > 0 ? stored.map((s) => s.participantId) : ctx.order.filter((id) => ctx.active.has(id));
  return { ok: true, method: "equal", shares: splitEqually(amount, ids) };
}

/** Replaces the split of an expense; run in the same batch as the expense write. */
export function splitWrites(db: D1Database, expenseId: string, method: SplitMethod, shares: readonly Share[]): D1PreparedStatement[] {
  return [
    db.prepare("UPDATE expenses SET split_method = ? WHERE id = ?").bind(method, expenseId),
    db.prepare("DELETE FROM expense_shares WHERE expense_id = ?").bind(expenseId),
    ...shares.map((s) =>
      db.prepare("INSERT INTO expense_shares (expense_id, participant_id, amount) VALUES (?, ?, ?)").bind(expenseId, s.participantId, s.amount),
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
