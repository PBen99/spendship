// Balances on the client (spec 007): labels, signs and the transfers computed from a sheet's balances.
import { fewestTransfers, type Transfer } from "@shared/balances";
import { formatMoney } from "@shared/money";
import type { Balances, Person, Sheet } from "@shared/types";

/** A sheet shows balances while it is shared or while someone (maybe a removed person) is not even. */
export function hasBalances(sheet: Pick<Sheet, "members" | "settled">): boolean {
  return sheet.members > 1 || !sheet.settled;
}

/** "+ 450.000 ₫", "− 120.000 ₫", "0 ₫". */
export function signedMoney(n: number): string {
  if (n === 0) return formatMoney(0);
  return `${n > 0 ? "+" : "−"} ${formatMoney(Math.abs(n))}`;
}

/** "Bạn sẽ nhận" / "Bạn nợ" / "Đã thanh toán xong". */
export function myBalanceLabel(n: number): string {
  return n > 0 ? "Bạn sẽ nhận" : n < 0 ? "Bạn nợ" : "Đã thanh toán xong";
}

export type People = Map<string, Person>;

export function peopleOf(b: Balances): People {
  return new Map(b.balances.map((r) => [r.participant.id, r.participant]));
}

export function transfersOf(b: Balances): Transfer[] {
  return fewestTransfers(b.balances.map((r) => ({ id: r.participant.id, balance: r.balance })));
}

/** "Huy trả bạn" / "Bạn trả Huy" / "Mai trả An". */
export function transferTitle(people: People, t: { from: string; to: string }): string {
  const from = people.get(t.from);
  const to = people.get(t.to);
  if (to?.isOwner) return `${from?.name ?? ""} trả bạn`;
  if (from?.isOwner) return `Bạn trả ${to?.name ?? ""}`;
  return `${from?.name ?? ""} trả ${to?.name ?? ""}`;
}

/** "An đã trả Huy" / "Huy đã trả bạn" / "Bạn đã trả Huy". */
export function paymentTitle(people: People, p: { from: string; to: string }): string {
  const from = people.get(p.from);
  const to = people.get(p.to);
  if (to?.isOwner) return `${from?.name ?? ""} đã trả bạn`;
  if (from?.isOwner) return `Bạn đã trả ${to?.name ?? ""}`;
  return `${from?.name ?? ""} đã trả ${to?.name ?? ""}`;
}

/** Owner's transfers in first (owner receives), then out, then between others; each group largest first. */
export function orderTransfers(people: People, ts: readonly Transfer[]): Transfer[] {
  const group = (t: Transfer) => (people.get(t.to)?.isOwner ? 0 : people.get(t.from)?.isOwner ? 1 : 2);
  return [...ts].sort((a, b) => group(a) - group(b) || b.amount - a.amount);
}

/** Tone of an amount from the owner's side. */
export function transferTone(people: People, t: Transfer): "positive" | "negative" | "" {
  return people.get(t.to)?.isOwner ? "positive" : people.get(t.from)?.isOwner ? "negative" : "";
}

/** "1/11" for a payment date in this year, "1/11/2025" otherwise. */
export function shortDate(date: string, today: string): string {
  const d = Number(date.slice(8, 10));
  const m = Number(date.slice(5, 7));
  return date.slice(0, 4) === today.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${date.slice(0, 4)}`;
}
