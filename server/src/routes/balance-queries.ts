// Balances are computed on read (spec 007); every reader goes through these helpers.
import type { Role } from "../shared/types";
import { sheetOrder } from "./access";

export type BalanceRow = {
  sheet_id: string;
  id: string;
  name: string;
  user_id: string | null;
  role: Role | null;
  removed_at: number | null;
  position: number;
  paid: number;
  share: number;
  sent: number;
  received: number;
};

/** Sheet order of participant `p` (owner first, then by creation), 0-based; one pass per sheet. */
export const POSITION = `ROW_NUMBER() OVER (PARTITION BY p.sheet_id ORDER BY ${sheetOrder("p")}) - 1`;

/** paid − share + sent − received: positive when the others owe this person. */
export const balanceOf = (r: BalanceRow) => r.paid - r.share + r.sent - r.received;

/**
 * Every participant (removed ones included) of the sheets selected by `sheetWhere` (on table `s`),
 * in sheet order per sheet, with what they paid and owe from Ready expenses and their payments.
 */
export async function participantBalances(db: D1Database, sheetWhere: string, binds: string[]): Promise<BalanceRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.sheet_id, p.id, p.name, p.user_id, p.role, p.removed_at,
              ${POSITION} AS position,
              COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.paid_by = p.id AND e.status = 'ready'), 0) AS paid,
              COALESCE((SELECT SUM(x.amount) FROM expense_shares x JOIN expenses e ON e.id = x.expense_id
                         WHERE x.participant_id = p.id AND e.status = 'ready'), 0) AS share,
              COALESCE((SELECT SUM(m.amount) FROM payments m WHERE m.from_participant = p.id), 0) AS sent,
              COALESCE((SELECT SUM(m.amount) FROM payments m WHERE m.to_participant = p.id), 0) AS received
         FROM participants p JOIN sheets s ON s.id = p.sheet_id
        WHERE ${sheetWhere}
        ORDER BY p.sheet_id, ${sheetOrder("p")}`,
    )
    .bind(...binds)
    .all<BalanceRow>();
  return results;
}

/** The owner's row. */
export const ownerOf = (rows: readonly BalanceRow[]) => rows.find((r) => r.role === "owner");

/** Every balance of one sheet's rows is 0. */
export const isSettled = (rows: readonly BalanceRow[]) => rows.every((r) => balanceOf(r) === 0);

export type SheetBalance = { myBalance: number; settled: boolean };
export const EVEN: SheetBalance = { myBalance: 0, settled: true };

/** Per sheet: the balance of `userId`'s participant and whether every balance is 0. */
export function sheetBalanceSummary(rows: readonly BalanceRow[], userId: string): Map<string, SheetBalance> {
  const map = new Map<string, SheetBalance>();
  for (const r of rows) {
    const entry = map.get(r.sheet_id) ?? { ...EVEN };
    const b = balanceOf(r);
    if (r.user_id === userId) entry.myBalance = b;
    if (b !== 0) entry.settled = false;
    map.set(r.sheet_id, entry);
  }
  return map;
}
