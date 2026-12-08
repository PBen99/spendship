import { useSyncExternalStore } from "react";
import { localToday, monthOf } from "@shared/dates";
import type { Category, ExpenseFields } from "@shared/expense";
import type { SplitInput } from "@shared/splits";
import type { Expense, ExpenseDetail, Sheet } from "@shared/types";
import { ApiError, FAILED, api, forgetReads, isNetworkFailure, refreshAll, remember, remembered } from "./api";
import { deviceDelete, deviceDeletePrefix, deviceGet, deviceSet, onBackOnline } from "./device";

// Spec 004: expenses saved on this device and not yet on the server ("chờ đồng bộ"), the sync that
// sends them, and the refresh that keeps every sheet readable offline. Spec 011: changes to saved
// expenses wait the same way, and one that meets a newer version on the server is a conflict.

/** What a new expense sends to `POST /api/sheets/:id/expenses`, without its id. */
export type PendingBody = Pick<ExpenseFields, "amount" | "item" | "spentOn" | "note"> & {
  category: Category | null;
  status: "draft" | "ready";
  paidBy?: string;
  split?: SplitInput;
};

export type PendingExpense = {
  id: string;
  sheetId: string;
  body: PendingBody;
  /** When it was first saved; the sync sends the oldest first. */
  savedAt: number;
  /** The server refused it ("Không đồng bộ được"): its message. Not sent again until saved again. */
  error: string | null;
  /** Refused because the sheet is gone or no longer the user's: it can only be removed. */
  gone: boolean;
  /** Spec 011: a change to a saved expense, made on this version of it. Absent for a new expense. */
  base?: ExpenseDetail;
  /** The change was kept because there was no connection (not because of a conflict met online). */
  offline?: boolean;
  /** The newer version on the server the change met: not sent again until the user chooses. */
  conflict?: ExpenseDetail | null;
  /** Spec 010: sent after "Giữ bản của bạn", so whoever made the replaced version is told. */
  kept?: boolean;
};

/** A change to a saved expense waiting on the device (spec 011). */
export type PendingChange = PendingExpense & { base: ExpenseDetail };
export const isChange = (p: PendingExpense): p is PendingChange => p.base !== undefined;

const REFUSED_GONE = "Sổ này không còn hoặc bạn không còn trong sổ.";
const REFUSED_ROLE = "Bạn không còn quyền thêm khoản chi vào sổ này.";
const REFUSED_CHANGE_GONE = "Khoản chi hoặc sổ này không còn.";
const REFUSED_CHANGE_ROLE = "Bạn không còn quyền sửa khoản chi trong sổ này.";

let userId: string | null = null;
let pending: PendingExpense[] = [];
let lastSync: number | null = null;
const listeners = new Set<() => void>();

function changed() {
  for (const f of listeners) f();
}
function subscribe(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

export const usePending = () => useSyncExternalStore(subscribe, () => pending);
export const useLastSync = () => useSyncExternalStore(subscribe, () => lastSync);

function persist() {
  if (userId) void deviceSet(`p|${userId}`, pending);
  changed();
}

/** Loads the pending expenses and last sync time kept for `id`. */
export async function openPending(id: string) {
  userId = id;
  const [list, at] = await Promise.all([deviceGet<PendingExpense[]>(`p|${id}`), deviceGet<number>(`s|${id}`)]);
  if (userId !== id) return;
  // Kept in memory before loading finished (a save right after start) comes first.
  const known = new Set(pending.map((p) => p.id));
  pending = [...pending, ...(list ?? []).filter((p) => !known.has(p.id))];
  lastSync = at ?? null;
  changed();
}

/** Signing out: everything kept for the user goes. */
export async function forgetUser(id: string) {
  if (userId === id) {
    userId = null;
    pending = [];
    lastSync = null;
    changed();
  }
  await Promise.all([deviceDeletePrefix(`r|${id}|`), deviceDelete(`p|${id}`), deviceDelete(`s|${id}`)]);
}

/** Saves (or replaces) a pending expense; saving again clears an earlier refusal. */
export function putPending(p: PendingExpense) {
  const i = pending.findIndex((x) => x.id === p.id);
  pending = i < 0 ? [...pending, p] : pending.map((x) => (x.id === p.id ? p : x));
  persist();
}

export function dropPending(id: string) {
  pending = pending.filter((p) => p.id !== id);
  persist();
}

function markSynced() {
  lastSync = Date.now();
  if (userId) void deviceSet(`s|${userId}`, lastSync);
  changed();
}

/** The message shown on a refused expense or change. */
function refusal(err: ApiError, change: boolean): string {
  const errors = err.data?.errors;
  if (errors && typeof errors === "object") {
    const first = Object.values(errors as Record<string, unknown>).find((m) => typeof m === "string");
    if (typeof first === "string") return first;
  }
  if (err.status === 404) return change ? REFUSED_CHANGE_GONE : REFUSED_GONE;
  if (err.status === 403) return change ? REFUSED_CHANGE_ROLE : REFUSED_ROLE;
  return FAILED;
}

/** The server answered that the expense changed since the version a change was made on. */
export const isConflict = (err: unknown) => err instanceof ApiError && err.status === 409 && err.data?.error === "conflict";

/** What `PATCH /api/expenses/:id` gets for a change made on `base`. */
export function changeBody(body: PendingBody, base: Expense) {
  const { status, ...fields } = body;
  return { ...fields, ...(status === "ready" && base.status !== "ready" ? { status } : {}), baseUpdatedAt: base.updatedAt };
}

/** No connection, a server failure or an ended session: worth trying again later. */
const retryLater = (err: unknown) =>
  !(err instanceof ApiError) || isNetworkFailure(err) || err.status === 401 || err.status >= 500;

/**
 * A change that met a newer version (spec 011), with that version kept on it so the user can choose,
 * or refused when the expense is gone. Without an answer it comes back unchanged, to try again later.
 */
export async function withConflict(p: PendingChange): Promise<PendingExpense> {
  try {
    const res = await api<{ expense: ExpenseDetail }>(`/api/expenses/${encodeURIComponent(p.id)}`);
    return { ...p, conflict: res.expense, error: null, gone: false };
  } catch (err) {
    if (retryLater(err)) return p;
    const refused = err as ApiError;
    return { ...p, error: refusal(refused, true), gone: refused.status === 404 };
  }
}

/** What the user chose in "Xử lý xung đột". */
export type Choice = "mine" | "theirs" | "both";

/** Applies a choice; what it sends waits like any pending item. */
export function resolveConflict(p: PendingChange, choice: Choice) {
  const theirs = p.conflict;
  if (!theirs) return;
  if (choice === "mine") {
    // Made again on the newest version.
    putPending({ ...p, base: theirs, conflict: null, error: null, gone: false, kept: true });
  } else {
    dropPending(p.id);
    if (choice === "both") {
      const { paidBy, ...rest } = p.body;
      putPending({
        id: crypto.randomUUID(),
        sheetId: p.sheetId,
        body: { ...rest, paidBy: paidBy ?? p.base.paidBy ?? undefined, status: "draft" },
        savedAt: Date.now(),
        error: null,
        gone: false,
      });
    }
  }
  void syncNow();
}

let syncing: Promise<void> | null = null;

/** Sends pending expenses, oldest first, then refreshes the device copy. Stops at the first missing connection. */
export function syncNow(): Promise<void> {
  syncing ??= run().finally(() => {
    syncing = null;
  });
  return syncing;
}

async function run() {
  const me = userId;
  if (!me) return;
  let sent = false;
  const queue = [...pending].filter((p) => p.error === null && !p.conflict).sort((a, b) => a.savedAt - b.savedAt);
  for (const p of queue) {
    try {
      if (isChange(p)) {
        const body = changeBody(p.body, p.base);
        await api(`/api/expenses/${encodeURIComponent(p.id)}`, { method: "PATCH", body: p.kept ? { ...body, kept: true } : body });
      } else {
        await api(`/api/sheets/${encodeURIComponent(p.sheetId)}/expenses`, { method: "POST", body: { ...p.body, id: p.id } });
      }
      if (userId !== me) return;
      // Saved again while it was on its way: the newer save waits for the next round.
      if (pending.find((x) => x.id === p.id) === p) dropPending(p.id);
      sent = true;
    } catch (err) {
      if (retryLater(err)) {
        if (sent) refreshAll();
        return;
      }
      if (userId !== me) return;
      const still = pending.find((x) => x.id === p.id);
      if (!still) continue;
      if (isChange(still) && isConflict(err)) {
        const kept = await withConflict(still);
        if (userId !== me) return;
        if (kept === still) {
          if (sent) refreshAll();
          return;
        }
        if (pending.some((x) => x.id === p.id)) putPending(kept);
      } else putPending({ ...still, error: refusal(err as ApiError, isChange(still)), gone: (err as ApiError).status === 404 });
    }
  }
  if (sent) refreshAll();
  await refreshDevice(me);
}

/** Keeps Home, the sheets list and every sheet's current month on the device. */
async function refreshDevice(me: string) {
  const month = monthOf(localToday());
  let sheets: Sheet[];
  try {
    const list = `/api/sheets?month=${month}`;
    const summary = `/api/summary?month=${month}`;
    const stats = `/api/stats?month=${month}`;
    const [res, sum, st] = await Promise.all([api<{ sheets: Sheet[] }>(list), api(summary), api(stats)]);
    if (userId !== me) return;
    remember(list, res);
    remember(summary, sum);
    remember(stats, st);
    sheets = res.sheets;
  } catch {
    return;
  }
  const paths = sheets.flatMap((s) => {
    const base = `/api/sheets/${encodeURIComponent(s.id)}`;
    return [
      `${base}?month=${month}`,
      `${base}/expenses?month=${month}`,
      ...(s.members > 1 ? [`${base}/participants`, `${base}/balances`] : []),
    ];
  });
  const results = await Promise.allSettled(paths.map((p) => api(p).then((data) => [p, data] as const)));
  if (userId !== me) return;
  // Spec 011: the details of this month's expenses, so they can be edited offline; only the ones the
  // device has no copy of, or an older one. Fetched after the sync is marked, so it never waits on them.
  const stale: string[] = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const [path, data] = r.value;
    remember(path, data);
    if (!path.includes("/expenses?")) continue;
    for (const e of (data as { expenses: Expense[] }).expenses) {
      const detail = `/api/expenses/${encodeURIComponent(e.id)}`;
      if (e.status !== "void" && remembered<{ expense: Expense }>(detail)?.expense.updatedAt !== e.updatedAt) stale.push(detail);
    }
  }
  // A sheet the user no longer has leaves the device.
  const kept = new Set(sheets.map((s) => encodeURIComponent(s.id)));
  await forgetReads(me, (path) => {
    const m = /^\/api\/sheets\/([^/?]+)/.exec(path) ?? /[?&]sheet=([^&]+)/.exec(path);
    return m !== null && m[1] !== "new" && !kept.has(m[1]!);
  });
  if (results.every((r) => r.status === "fulfilled")) markSynced();
  void keepDetails(me, stale);
}

/** Fetches and keeps `paths`, a few at a time. */
async function keepDetails(me: string, paths: string[]) {
  const next = paths.values();
  async function worker() {
    for (const path of next) {
      try {
        const data = await api(path);
        if (userId !== me) return;
        remember(path, data);
      } catch (err) {
        if (isNetworkFailure(err)) return;
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
}

// When to sync: on start (called by auth), when the connection comes back, when the app comes back
// to the foreground (at most every 30 seconds).
const FOREGROUND_GAP_MS = 30_000;
let lastForeground = 0;
if (typeof window !== "undefined") {
  window.addEventListener("online", () => void syncNow());
  // A request answered after a failed one: the connection is back even if the browser never said so.
  onBackOnline(() => void syncNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - lastForeground < FOREGROUND_GAP_MS) return;
    lastForeground = now;
    void syncNow();
  });
}
