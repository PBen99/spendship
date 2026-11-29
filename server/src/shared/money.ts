// Shared by server and client: pure TypeScript, no runtime-specific imports.

export const CURRENCY_CODES = ["VND"] as const;
export type Currency = (typeof CURRENCY_CODES)[number];

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCY_CODES as readonly string[]).includes(v);
}

export const MAX_MINOR = 999_999_999_999;

export type Totals = Partial<Record<Currency, number>>;
export type Counts = Partial<Record<Currency, number>>;

export type ParseResult = { ok: true; minor: number } | { ok: false; error: string };

const fail = (error: string): ParseResult => ({ ok: false, error });

export function parseAmount(text: string): ParseResult {
  const s = text.replace(/\s+/g, "");
  if (s === "") return fail("Nhập số tiền lớn hơn 0.");

  let digits: string;
  if (/^\d+$/.test(s)) digits = s;
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) digits = s.replace(/\./g, "");
  else if (/^(\d{1,3}(\.\d{3})+|\d+)[.,]\d+$/.test(s) || /^\d+,\d+$/.test(s)) {
    return fail("Số tiền không có phần lẻ.");
  } else return fail("Nhập số tiền hợp lệ.");

  const amount = Number(digits);
  if (amount === 0) return fail("Nhập số tiền lớn hơn 0.");
  if (amount > MAX_MINOR) return fail("Số tiền quá lớn.");
  return { ok: true, minor: amount };
}

export function formatAmount(amount: number): string {
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatMoney(amount: number): string {
  return `${formatAmount(amount)} ₫`;
}

export function sumReady(
  rows: { status: string; amount: number | null; currency: Currency }[],
): Totals {
  const totals: Totals = {};
  for (const r of rows) {
    if (r.status !== "ready" || r.amount === null) continue;
    totals[r.currency] = (totals[r.currency] ?? 0) + r.amount;
  }
  return totals;
}

export function percentChange(current: number, previous: number): string {
  if (previous === 0) return "—";
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return "0%";
  return pct < 0 ? `−${-pct}%` : `+${pct}%`;
}
