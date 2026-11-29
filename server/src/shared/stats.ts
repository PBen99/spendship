// Shared by server and client: pure TypeScript, no runtime-specific imports.

import { monthName } from "./dates";
import { CATEGORY_KEYS, CATEGORY_LABELS } from "./expense";
import { formatMoney } from "./money";
import type { StatsCategory } from "./types";

export const DONUT_GAP = 1.5;
export const DONUT_MIN = 0.5;

export function sortCategories(rows: StatsCategory[]): StatsCategory[] {
  return [...rows].sort(
    (a, b) => b.amount - a.amount || CATEGORY_KEYS.indexOf(a.category) - CATEGORY_KEYS.indexOf(b.category),
  );
}

export const share = (amount: number, total: number): number => (total === 0 ? 0 : amount / total);

export const wholePercent = (amount: number, total: number): string =>
  `${Math.round(share(amount, total) * 100)}%`;

/** Dash segments for a donut whose circumference is 100 (r = 15.9155). */
export function donutSegments(categories: StatsCategory[], total: number) {
  const gap = categories.length >= 2 ? DONUT_GAP : 0;
  let before = 0;
  return categories.map((c) => {
    const exact = share(c.amount, total) * 100;
    const segment = { category: c.category, length: Math.max(exact - gap, DONUT_MIN), offset: -before };
    before += exact;
    return segment;
  });
}

export function draftHint(d: { count: number; amount: number }): string {
  const money = d.amount === 0 ? "" : ` (${formatMoney(d.amount)})`;
  return `${d.count} khoản nháp${money} đang chờ. Hãy chốt để xem ở đây.`;
}

export function chartLabel(month: string, total: number, top: StatsCategory): string {
  return `Chi tiêu ${monthName(month)}: ${formatMoney(total)}, nhiều nhất là ${CATEGORY_LABELS[top.category]} (${wholePercent(top.amount, total)})`;
}
