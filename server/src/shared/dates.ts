// Date helpers on YYYY-MM-DD / YYYY-MM strings. Pure arithmetic, independent of the machine
// time zone; only localToday and eventTime read local time.

const WEEKDAYS_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;
const WEEKDAYS_LONG = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"] as const;

const pad = (n: number) => String(n).padStart(2, "0");

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Vietnam is UTC+7 all year (no daylight saving). */
export const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/** The date in Vietnam of an instant, as YYYY-MM-DD. */
export function vietnamDay(ms: number): string {
  return new Date(ms + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

/** The time of day in Vietnam of an instant, as HH:MM. */
export function vietnamTime(ms: number): string {
  return new Date(ms + VIETNAM_OFFSET_MS).toISOString().slice(11, 16);
}

/** Epoch ms of 00:00 in Vietnam on the day of `ms`. */
export function vietnamDayStart(ms: number): number {
  return Math.floor((ms + VIETNAM_OFFSET_MS) / DAY_MS) * DAY_MS - VIETNAM_OFFSET_MS;
}

export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  if (s < "2000-01-01" || s > "2100-12-31") return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isMonth(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export const monthStart = (m: string): string => `${m}-01`;
export const monthOf = (date: string): string => date.slice(0, 7);

export function shiftMonth(m: string, delta: number): string {
  const index = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}
export const nextMonth = (m: string): string => shiftMonth(m, 1);
export const prevMonth = (m: string): string => shiftMonth(m, -1);

/** First day of the month and first day of the next one: the `spent_on >= from AND < to` window. */
export const monthRange = (m: string): [string, string] => [monthStart(m), monthStart(nextMonth(m))];

export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "tháng 11", for use inside a sentence. */
export const monthName = (m: string): string => `tháng ${Number(m.slice(5, 7))}`;

/** "Tháng 11", for the start of a label. */
export const monthTitle = (m: string): string => `Tháng ${Number(m.slice(5, 7))}`;

function parts(date: string) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return {
    short: WEEKDAYS_SHORT[dow],
    long: WEEKDAYS_LONG[dow],
    day: Number(date.slice(8, 10)),
    month: Number(date.slice(5, 7)),
    year: date.slice(0, 4),
  };
}

export function dayLabel(date: string, today: string): string {
  const p = parts(date);
  if (date === today) return `Hôm nay · ${p.day}/${p.month}`;
  return `${p.short} · ${shortDate(date, today)}`;
}

/** "1/11" for a date in this year, "1/11/2025" otherwise. */
export function shortDate(date: string, today: string): string {
  const p = parts(date);
  return `${p.day}/${p.month}${p.year === today.slice(0, 4) ? "" : `/${p.year}`}`;
}

/** "Thứ Ba", the day of the week of a date. */
export const weekdayName = (date: string): string => parts(date).long;

/** "T3", the short day of the week of a date. */
export const weekdayShort = (date: string): string => parts(date).short;

/** The date `n` days after `date` (before it for a negative `n`). */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Days in a month, `m` as YYYY-MM. */
export const daysInMonth = (m: string): number => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();

export function longDate(date: string): string {
  const p = parts(date);
  return `${p.long}, ${p.day}/${p.month}/${p.year}`;
}

/** "hôm nay 9:12", "hôm qua 18:20", "3/11 18:20": when something last changed, in local time. */
export function updatedTime(ms: number, now: Date = new Date()): string {
  const d = new Date(ms);
  const time = `${d.getHours()}:${pad(d.getMinutes())}`;
  if (localToday(d) === localToday(now)) return `hôm nay ${time}`;
  if (localToday(d) === localToday(dayBefore(now))) return `hôm qua ${time}`;
  return `${d.getDate()}/${d.getMonth() + 1} ${time}`;
}

export function eventTime(ms: number, now: Date = new Date()): string {
  const d = new Date(ms);
  const time = `${d.getHours()}:${pad(d.getMinutes())}`;
  if (localToday(d) === localToday(now)) return `Hôm nay · ${time}`;
  return `${d.getDate()}/${d.getMonth() + 1} · ${time}`;
}

/** "3/11, 21:05": when a version of an expense was saved, in local time (spec 011). */
export function savedTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()}/${d.getMonth() + 1}, ${d.getHours()}:${pad(d.getMinutes())}`;
}

/** The day before `now`, in local time. */
function dayBefore(now: Date): Date {
  const d = new Date(now);
  d.setDate(now.getDate() - 1);
  return d;
}

/** The day group of a notification (spec 010), in local time. */
export function noticeGroup(ms: number, now: Date = new Date()): "Hôm nay" | "Hôm qua" | "Trước đó" {
  const day = localToday(new Date(ms));
  if (day === localToday(now)) return "Hôm nay";
  return day === localToday(dayBefore(now)) ? "Hôm qua" : "Trước đó";
}

/** "9:12" today, "T5" within the last 7 days, otherwise "1/11": when a notification happened (spec 010). */
export function noticeTime(ms: number, now: Date = new Date()): string {
  const d = new Date(ms);
  if (localToday(d) === localToday(now)) return `${d.getHours()}:${pad(d.getMinutes())}`;
  const weekAgo = new Date(now);
  weekAgo.setDate(now.getDate() - 6);
  weekAgo.setHours(0, 0, 0, 0);
  return d >= weekAgo ? WEEKDAYS_SHORT[d.getDay()]! : `${d.getDate()}/${d.getMonth() + 1}`;
}

/** The `n` months ending at `current`, oldest first. */
export function recentMonths(current: string, n = 12): string[] {
  return Array.from({ length: n }, (_, i) => shiftMonth(current, i - (n - 1)));
}

/** "Th11", the label on a month chip. */
export const chipLabel = (m: string): string => `Th${Number(m.slice(5, 7))}`;

/** The month a statistics request asks for, or `current` when it is missing or out of range. */
export function statsMonth(asked: string | null, current: string): string {
  return asked !== null && recentMonths(current).includes(asked) ? asked : current;
}
