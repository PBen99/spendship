import { MAX_AMOUNT } from "./money";

export type SplitMethod = "equal" | "exact";
export type Share = { participantId: string; amount: number };
export type SplitInput =
  | { method: "equal"; participants: string[] }
  | { method: "exact"; shares: Share[] };

export const SPLIT_MESSAGES = {
  none: "Chọn ít nhất một người.",
  outside: "Chọn người trong sổ.",
  unbalanced: "Các phần phải bằng tổng.",
} as const;

type Parsed = { ok: true; value: SplitInput | null } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const isId = (v: unknown): v is string => typeof v === "string" && v !== "";

export function parseSplit(v: unknown): Parsed {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v !== "object" || Array.isArray(v)) return fail(SPLIT_MESSAGES.outside);
  const o = v as Record<string, unknown>;
  if (o.method === "equal") {
    const list = o.participants;
    if (!Array.isArray(list)) return fail(SPLIT_MESSAGES.outside);
    if (list.length === 0) return fail(SPLIT_MESSAGES.none);
    if (!list.every(isId) || new Set(list).size !== list.length) return fail(SPLIT_MESSAGES.outside);
    return { ok: true, value: { method: "equal", participants: list } };
  }
  if (o.method === "exact") {
    const list = o.shares;
    if (!Array.isArray(list) || list.length === 0) return fail(SPLIT_MESSAGES.outside);
    const shares: Share[] = [];
    for (const s of list) {
      if (typeof s !== "object" || s === null) return fail(SPLIT_MESSAGES.outside);
      const { participantId, amount } = s as Record<string, unknown>;
      if (!isId(participantId) || typeof amount !== "number" || !Number.isInteger(amount) || amount < 0 || amount > MAX_AMOUNT) {
        return fail(SPLIT_MESSAGES.outside);
      }
      shares.push({ participantId, amount });
    }
    if (new Set(shares.map((s) => s.participantId)).size !== shares.length) return fail(SPLIT_MESSAGES.outside);
    return { ok: true, value: { method: "exact", shares } };
  }
  return fail(SPLIT_MESSAGES.outside);
}

/** `ids` are already in sheet order; the leftover goes one each to the first ones. */
export function splitEqually(amount: number, ids: readonly string[]): Share[] {
  const n = ids.length;
  const base = Math.floor(amount / n);
  const extra = amount % n;
  return ids.map((participantId, i) => ({ participantId, amount: base + (i < extra ? 1 : 0) }));
}

export function resolveSplit(
  input: SplitInput,
  amount: number | null,
  order: readonly string[],
  allowed: ReadonlySet<string>,
): { ok: true; shares: Share[] } | { ok: false; error: string } {
  const ids = input.method === "equal" ? input.participants : input.shares.map((s) => s.participantId);
  if (ids.some((id) => !allowed.has(id))) return fail(SPLIT_MESSAGES.outside);
  if (amount === null) return { ok: true, shares: [] };
  const index = (id: string) => order.indexOf(id);
  if (input.method === "equal") {
    const sorted = [...input.participants].sort((a, b) => index(a) - index(b));
    return { ok: true, shares: splitEqually(amount, sorted) };
  }
  const shares = input.shares.filter((s) => s.amount > 0).sort((a, b) => index(a.participantId) - index(b.participantId));
  return { ok: true, shares };
}

export function isBalanced(amount: number | null, shares: readonly Share[]): boolean {
  return amount !== null && shares.reduce((sum, s) => sum + s.amount, 0) === amount;
}

type Split = { method: SplitMethod; shares: readonly Share[] };

export function sameSplit(a: Split, b: Split): boolean {
  if (a.method !== b.method || a.shares.length !== b.shares.length) return false;
  if (a.method === "equal") {
    const ids = new Set(b.shares.map((s) => s.participantId));
    return a.shares.every((s) => ids.has(s.participantId));
  }
  const amounts = new Map(b.shares.map((s) => [s.participantId, s.amount]));
  return a.shares.every((s) => amounts.get(s.participantId) === s.amount);
}
