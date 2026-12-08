// Spec 020: recurring expenses. Due dates and the rule's checks, shared by the server and the client.
import { DAY_MS, addDays, daysInMonth, isDate, monthOf, shiftMonth, shortDate, weekdayShort } from "./dates";
import { READY_MESSAGES, isAmount, isCategory, parseNote, NOTE_MESSAGE, type Category } from "./expense";
import type { Share } from "./splits";

export const FREQUENCIES = ["daily", "monthly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  daily: "Hàng ngày",
  monthly: "Hàng tháng",
  yearly: "Hàng năm",
};

export const RECURRING_MESSAGES = {
  frequency: "Chọn cách lặp lại.",
  startPast: "Ngày bắt đầu không được trước hôm nay.",
  start: "Nhập ngày hợp lệ.",
  end: "Ngày kết thúc phải sau ngày bắt đầu.",
  equalOnly: "Khoản chưa có số tiền chỉ chia đều được.",
  resume: "Hãy sửa người trả và cách chia trước khi tiếp tục.",
  offline: "Cần kết nối mạng để sửa khoản định kỳ.",
} as const;

/** Dates are created at most this many per rule and run, so one rule cannot stall a run. */
export const MAX_DATES_PER_RUN = 400;

/** A rule's split: who has a part. Null on a private sheet (the owner alone). */
export type RuleSplit = { method: "equal"; participants: string[] } | { method: "exact"; shares: Share[] } | null;

/** The people with a part in a rule's split; null on a private sheet. */
export function ruleParticipants(split: RuleSplit): string[] | null {
  if (split === null) return null;
  return split.method === "equal" ? split.participants : split.shares.map((s) => s.participantId);
}

export type RecurringRule = {
  id: string;
  sheetId: string;
  item: string;
  category: Category;
  amount: number | null;
  note: string | null;
  paidBy: string | null;
  split: RuleSplit;
  frequency: Frequency;
  startOn: string;
  endOn: string | null;
  nextOn: string;
  paused: boolean;
  pauseReason: "manual" | "member_removed" | null;
  /** The end date is before the next date: nothing more will be created. */
  ended: boolean;
};

const ymd = (s: string) => [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))] as const;

/**
 * The `k`-th due date (0 = the start). Monthly keeps the start's day, or the month's last day when it
 * has fewer; yearly keeps the start's day and month, so 29/2 becomes 28/2 in other years.
 */
export function occurrence(frequency: Frequency, start: string, k: number): string {
  if (frequency === "daily") return addDays(start, k);
  const month = shiftMonth(monthOf(start), frequency === "monthly" ? k : 12 * k);
  const day = Math.min(ymd(start)[2], daysInMonth(month));
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** The first due date on or after `from`. */
export function dueFrom(frequency: Frequency, start: string, from: string): string {
  if (from <= start) return start;
  const [sy, sm] = ymd(start);
  const [fy, fm] = ymd(from);
  const approx =
    frequency === "daily"
      ? Math.round((Date.parse(`${from}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS)
      : frequency === "monthly"
        ? (fy - sy) * 12 + (fm - sm)
        : fy - sy;
  let k = Math.max(0, approx - 1);
  while (occurrence(frequency, start, k) < from) k++;
  return occurrence(frequency, start, k);
}

/** The dates to create on `today`, from `next` on, and the next date after them. */
export function datesDue(
  r: { frequency: Frequency; startOn: string; endOn: string | null; nextOn: string },
  today: string,
): { dates: string[]; next: string } {
  const dates: string[] = [];
  let d = r.nextOn;
  while (d <= today && (r.endOn === null || d <= r.endOn) && dates.length < MAX_DATES_PER_RUN) {
    dates.push(d);
    d = dueFrom(r.frequency, r.startOn, addDays(d, 1));
  }
  return { dates, next: d };
}

/** "Hàng ngày", "Hàng tháng · ngày 5", "Hàng năm · 15/3". */
export function scheduleLabel(frequency: Frequency, start: string): string {
  const [, m, d] = ymd(start);
  if (frequency === "monthly") return `${FREQUENCY_LABELS.monthly} · ngày ${d}`;
  if (frequency === "yearly") return `${FREQUENCY_LABELS.yearly} · ${d}/${m}`;
  return FREQUENCY_LABELS.daily;
}

/** The line under "Bắt đầu từ" when some months or years lack the start's day; null otherwise. */
export function shortMonthLine(frequency: Frequency, start: string): string | null {
  if (!isDate(start)) return null;
  const [, m, d] = ymd(start);
  if (frequency === "monthly" && d > 28) return `Tháng nào không có ngày ${d} sẽ dùng ngày cuối tháng.`;
  if (frequency === "yearly" && m === 2 && d === 29) return "Năm không nhuận sẽ dùng ngày 28/2.";
  return null;
}

/** "Lần tới: T6 · 5/12". */
export function nextLabel(next: string, today: string): string {
  return `Lần tới: ${weekdayShort(next)} · ${shortDate(next, today)}`;
}

export type RuleFields = {
  item: string;
  category: Category;
  amount: number | null;
  note: string | null;
  frequency: Frequency;
  startOn: string;
  endOn: string | null;
};

const length = (s: string) => [...s].length;

/**
 * The rule's own fields. `today` is the Vietnam day; `keptStart` is the stored start, which may stay in
 * the past when an edit does not change it.
 */
export function validateRuleBody(
  body: Record<string, unknown>,
  today: string,
  keptStart: string | null = null,
): { ok: true; value: RuleFields } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const item = typeof body.item === "string" ? body.item.trim() : "";
  if (item === "") errors.item = READY_MESSAGES.item;
  else if (length(item) > 80) errors.item = "Tối đa 80 ký tự.";
  if (!isCategory(body.category)) errors.category = READY_MESSAGES.category;
  let amount: number | null = null;
  if (body.amount !== undefined && body.amount !== null) {
    if (isAmount(body.amount)) amount = body.amount;
    else errors.amount = READY_MESSAGES.amount;
  }
  const note = parseNote(body.note);
  if (!note.ok) errors.note = NOTE_MESSAGE;
  const frequency = (FREQUENCIES as readonly unknown[]).includes(body.frequency) ? (body.frequency as Frequency) : null;
  if (!frequency) errors.frequency = RECURRING_MESSAGES.frequency;
  const startOn = isDate(body.startOn) ? body.startOn : null;
  if (!startOn) errors.startOn = RECURRING_MESSAGES.start;
  else if (startOn < today && startOn !== keptStart) errors.startOn = RECURRING_MESSAGES.startPast;
  let endOn: string | null = null;
  if (body.endOn !== undefined && body.endOn !== null) {
    if (!isDate(body.endOn)) errors.endOn = RECURRING_MESSAGES.start;
    else if (startOn && body.endOn <= startOn) errors.endOn = RECURRING_MESSAGES.end;
    else endOn = body.endOn;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { item, category: body.category as Category, amount, note: note.ok ? note.value : null, frequency: frequency!, startOn: startOn!, endOn },
  };
}
