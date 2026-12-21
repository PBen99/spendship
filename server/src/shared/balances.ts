// Shared by server and client: balances of a sheet, the fewest transfers that settle them, payments.
import { isDate } from "./dates";
import { NOTE_MESSAGE, isAmount, parseNote } from "./expense";
import { formatMoney } from "./money";

export type PaymentMethod = "bank" | "cash";

export const METHOD_LABELS: Record<PaymentMethod, string> = { bank: "Chuyển khoản", cash: "Tiền mặt" };

export type Transfer = { from: string; to: string; amount: number };

const bitIndex = (bit: number) => 31 - Math.clz32(bit);

/** Within a group whose balances add up to 0: the one who owes most pays the one owed most, ties by order. */
function settleGroup(group: { id: string; balance: number; order: number }[]): Transfer[] {
  const left = group.map((p) => ({ ...p }));
  const out: Transfer[] = [];
  for (;;) {
    let debtor: (typeof left)[number] | null = null;
    let creditor: (typeof left)[number] | null = null;
    for (const p of left) {
      if (p.balance < 0 && (!debtor || p.balance < debtor.balance)) debtor = p;
      if (p.balance > 0 && (!creditor || p.balance > creditor.balance)) creditor = p;
    }
    if (!debtor || !creditor) return out;
    const amount = Math.min(-debtor.balance, creditor.balance);
    out.push({ from: debtor.id, to: creditor.id, amount });
    debtor.balance += amount;
    creditor.balance -= amount;
  }
}

/**
 * The fewest transfers that bring every balance to 0. `balances` are in sheet order and add up to 0.
 * The people who are not even are split into as many groups adding up to 0 as possible (a group of k
 * people needs k − 1 transfers); the search is over subsets, so it stays in the client (n ≤ 20).
 */
export function fewestTransfers(balances: readonly { id: string; balance: number }[]): Transfer[] {
  if (balances.reduce((s, b) => s + b.balance, 0) !== 0) throw new Error("balances do not add up to 0");
  const people = balances.map((b, order) => ({ ...b, order })).filter((b) => b.balance !== 0);
  const n = people.length;
  if (n === 0) return [];
  if (n > 24) throw new Error("too many people");

  const size = 1 << n;
  const sum = new Float64Array(size);
  const dp = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask;
    sum[mask] = sum[mask ^ low]! + people[bitIndex(low)]!.balance;
    let best = 0;
    for (let m = mask; m !== 0; m &= m - 1) {
      const v = dp[mask ^ (m & -m)]!;
      if (v > best) best = v;
    }
    dp[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }

  // Walk back from everyone, removing the lowest person that keeps the best count.
  const removed: number[] = [];
  for (let mask = size - 1; mask !== 0; ) {
    const need = dp[mask]! - (sum[mask] === 0 ? 1 : 0);
    for (let m = mask; m !== 0; m &= m - 1) {
      const bit = m & -m;
      if (dp[mask ^ bit] === need) {
        removed.push(bitIndex(bit));
        mask ^= bit;
        break;
      }
    }
  }

  // Added back in reverse, every prefix that adds up to 0 closes a group.
  const out: Transfer[] = [];
  let group: (typeof people)[number][] = [];
  let running = 0;
  for (const i of removed.reverse()) {
    group.push(people[i]!);
    running += people[i]!.balance;
    if (running === 0) {
      out.push(...settleGroup(group.sort((a, b) => a.order - b.order)));
      group = [];
    }
  }
  return out;
}

/** The most a payment may be: what the payer owes, and no more than what the receiver is owed. */
export function paymentLimit(fromBalance: number, toBalance: number): number {
  return Math.max(0, Math.min(-fromBalance, toBalance));
}

export const PAYMENT_MESSAGES = {
  amount: "Nhập số tiền lớn hơn 0.",
  person: "Chọn người trong sổ.",
  method: "Chọn cách trả.",
  date: "Nhập ngày hợp lệ.",
  note: NOTE_MESSAGE,
  over: (limit: number) => `Nhiều hơn số cần chuyển (${formatMoney(limit)}).`,
} as const;

export type PaymentFields = {
  from: string;
  to: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  note: string | null;
};

const isId = (v: unknown): v is string => typeof v === "string" && v !== "";

export function validatePaymentBody(
  body: Record<string, unknown>,
): { ok: true; value: PaymentFields } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const { from, to, amount, method, paidOn } = body;

  if (!isAmount(amount)) errors.amount = PAYMENT_MESSAGES.amount;
  if (!isId(from) || !isId(to) || from === to) errors.to = PAYMENT_MESSAGES.person;
  if (method !== "bank" && method !== "cash") errors.method = PAYMENT_MESSAGES.method;
  if (!isDate(paidOn)) errors.paidOn = PAYMENT_MESSAGES.date;

  const parsedNote = parseNote(body.note);
  if (!parsedNote.ok) errors.note = PAYMENT_MESSAGES.note;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      from: from as string,
      to: to as string,
      amount: amount as number,
      method: method as PaymentMethod,
      paidOn: paidOn as string,
      note: parsedNote.ok ? parsedNote.value : null,
    },
  };
}

/** A period of a sheet's balances (spec 026): both days inclusive, either open; payments counted or not. */
export type BalancePeriod = { from: string | null; to: string | null; payments: boolean };

export const PERIOD_MESSAGES = {
  date: "Nhập ngày hợp lệ.",
  order: "Đến ngày phải từ ngày bắt đầu trở đi.",
} as const;

/** Reads `from`, `to` and `payments=0` from a query; empty values mean no bound. */
export function parseBalancePeriod(
  query: { from?: string | undefined; to?: string | undefined; payments?: string | undefined },
): { ok: true; value: BalancePeriod } | { ok: false; errors: Record<string, string> } {
  const from = query.from || null;
  const to = query.to || null;
  const errors: Record<string, string> = {};
  if (from !== null && !isDate(from)) errors.from = PERIOD_MESSAGES.date;
  if (to !== null && !isDate(to)) errors.to = PERIOD_MESSAGES.date;
  if (!errors.from && !errors.to && from !== null && to !== null && to < from) errors.to = PERIOD_MESSAGES.order;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { from, to, payments: query.payments !== "0" } };
}
