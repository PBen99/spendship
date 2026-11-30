// Balances on the client (spec 007): labels, signs and the transfers computed from a sheet's balances.
import { useMemo } from "react";
import { fewestTransfers, type Transfer } from "@shared/balances";
import { formatMoney } from "@shared/money";
import type { Balance, Balances, Sheet } from "@shared/types";
import { payerName } from "./participants";

/** A sheet shows balances while it is shared or while someone (maybe a removed person) is not even. */
export function hasBalances(sheet: Pick<Sheet, "members" | "settled">): boolean {
  return sheet.members > 1 || !sheet.settled;
}

/** "+ 450.000 ₫", "− 120.000 ₫", "0 ₫". */
export function signedMoney(n: number): string {
  if (n === 0) return formatMoney(0);
  return `${n > 0 ? "+" : "−"} ${formatMoney(Math.abs(n))}`;
}

/** CSS tone of a balance: owed money is positive, owing is negative, even is plain. */
export function balanceTone(n: number): "positive" | "negative" | "" {
  return n > 0 ? "positive" : n < 0 ? "negative" : "";
}

/** "Bạn sẽ nhận" / "Bạn nợ" / "Đã thanh toán xong". */
export function myBalanceLabel(n: number): string {
  return n > 0 ? "Bạn sẽ nhận" : n < 0 ? "Bạn nợ" : "Đã thanh toán xong";
}

/** Every participant's balance row by participant id. */
export type People = Map<string, Balance>;

type Pair = { from: string; to: string };

/** Money comes "in" to the owner, goes "out" from the owner, or moves between two others. */
export function direction(people: People, t: Pair): "in" | "out" | "other" {
  if (people.get(t.to)?.participant.isOwner) return "in";
  if (people.get(t.from)?.participant.isOwner) return "out";
  return "other";
}

/** "Huy trả bạn" / "Bạn trả Huy" / "Mai trả An", with `verb` "trả" or "đã trả". */
export function pairTitle(people: People, t: Pair, verb: string): string {
  const to = people.get(t.to)?.participant;
  const object = to?.isOwner ? "bạn" : (to?.name ?? "");
  return `${payerName(people.get(t.from)?.participant)} ${verb} ${object}`;
}

const TONES = { in: "positive", out: "negative", other: "" } as const;
const GROUP = { in: 0, out: 1, other: 2 } as const;

/** Tone of a transfer from the owner's side. */
export function transferTone(people: People, t: Transfer): "positive" | "negative" | "" {
  return TONES[direction(people, t)];
}

/**
 * People and the fewest transfers for a sheet, computed once per balances response: the owner's
 * transfers in first, then out, then between others, each group largest first.
 */
export function useSettleView(balances: Balances): { people: People; transfers: Transfer[] } {
  return useMemo(() => {
    const people: People = new Map(balances.balances.map((b) => [b.participant.id, b]));
    const transfers = fewestTransfers(balances.balances.map((b) => ({ id: b.participant.id, balance: b.balance })));
    transfers.sort((a, b) => GROUP[direction(people, a)] - GROUP[direction(people, b)] || b.amount - a.amount);
    return { people, transfers };
  }, [balances]);
}

