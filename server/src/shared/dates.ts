// Date helpers on YYYY-MM-DD / YYYY-MM strings. Pure arithmetic, independent of the machine
// time zone; only localToday and eventTime read local time.

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const pad = (n: number) => String(n).padStart(2, "0");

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

function shiftMonth(m: string, delta: number): string {
  const index = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}
export const nextMonth = (m: string): string => shiftMonth(m, 1);
export const prevMonth = (m: string): string => shiftMonth(m, -1);

export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const monthName = (m: string): string => MONTHS_LONG[Number(m.slice(5, 7)) - 1];

function parts(date: string) {
  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return {
    weekday,
    day: Number(date.slice(8, 10)),
    month: MONTHS_SHORT[Number(date.slice(5, 7)) - 1],
    year: date.slice(0, 4),
  };
}

export function dayLabel(date: string, today: string): string {
  const p = parts(date);
  if (date === today) return `Today · ${p.day} ${p.month}`;
  const year = p.year === today.slice(0, 4) ? "" : ` ${p.year}`;
  return `${p.weekday} · ${p.day} ${p.month}${year}`;
}

export function longDate(date: string): string {
  const p = parts(date);
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}`;
}

export function eventTime(ms: number, now: Date = new Date()): string {
  const d = new Date(ms);
  const time = `${d.getHours()}:${pad(d.getMinutes())}`;
  if (localToday(d) === localToday(now)) return `Today · ${time}`;
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} · ${time}`;
}
