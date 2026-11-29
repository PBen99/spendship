// Shared by server and client: pure TypeScript, no runtime-specific imports.

export const CURRENCY_CODES = ["VND", "EUR", "USD"] as const;
export type Currency = (typeof CURRENCY_CODES)[number];

export const DECIMALS: Record<Currency, 0 | 2> = { VND: 0, EUR: 2, USD: 2 };

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCY_CODES as readonly string[]).includes(v);
}

export const MAX_MINOR = 999_999_999_999;

export type Totals = Partial<Record<Currency, number>>;
export type Counts = Partial<Record<Currency, number>>;

export type ParseResult = { ok: true; minor: number } | { ok: false; error: string };

const fail = (error: string): ParseResult => ({ ok: false, error });

export function parseAmount(text: string, currency: Currency): ParseResult {
  const s = text.replace(/\s+/g, "");
  if (s === "") return fail("Enter an amount above 0.");
  if (!/^[0-9.,]+$/.test(s)) return fail("Enter a valid amount.");

  const parts = s.split(/[.,]/);
  const last = parts[parts.length - 1];
  // The last separator is the decimal mark only when 1-2 digits follow it.
  const hasDecimal = parts.length > 1 && (last.length === 1 || last.length === 2);
  const groups = hasDecimal ? parts.slice(0, -1) : parts;
  const frac = hasDecimal ? last : "";

  // Every group after the first (grouping separators) must be exactly 3 digits.
  if (groups.slice(1).some((g) => g.length !== 3)) return fail("Enter a valid amount.");
  if (groups.length > 1 && (groups[0].length < 1 || groups[0].length > 3)) {
    return fail("Enter a valid amount.");
  }
  if (groups.length === 1 && groups[0] === "" && frac === "") return fail("Enter a valid amount.");

  if (frac !== "" && DECIMALS[currency] === 0) return fail(`${currency} has no decimals.`);

  const whole = Number(groups.join("") || "0");
  const minor =
    DECIMALS[currency] === 0 ? whole : whole * 100 + Number(frac.padEnd(2, "0") || "0");

  if (minor === 0) return fail("Enter an amount above 0.");
  if (minor > MAX_MINOR) return fail("Amount is too large.");
  return { ok: true, minor };
}

export function formatAmount(minor: number, currency: Currency): string {
  const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (DECIMALS[currency] === 0) return group(minor);
  const whole = Math.floor(minor / 100);
  const cents = String(minor % 100).padStart(2, "0");
  return `${group(whole)}.${cents}`;
}

export function formatMoney(minor: number, currency: Currency): string {
  return `${currency} ${formatAmount(minor, currency)}`;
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

export function headlineCurrency(counts: Counts): Currency | null {
  let best: Currency | null = null;
  let bestCount = 0;
  for (const c of CURRENCY_CODES) {
    const n = counts[c] ?? 0;
    if (n > bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return best;
}

export function otherCurrencies(
  totals: Totals,
  main: Currency,
): { currency: Currency; minor: number }[] {
  return CURRENCY_CODES.filter((c) => c !== main && (totals[c] ?? 0) !== 0).map((c) => ({
    currency: c,
    minor: totals[c] as number,
  }));
}

export function otherCurrenciesLine(others: { currency: Currency; minor: number }[]): string {
  if (others.length === 0) return "";
  const list = others.map((o) => formatMoney(o.minor, o.currency)).join(", ");
  return `+ ${list} in ${others.length === 1 ? "another currency" : "other currencies"}`;
}

export function percentChange(current: number, previous: number): string {
  if (previous === 0) return "—";
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return "0%";
  return pct < 0 ? `−${-pct}%` : `+${pct}%`;
}
