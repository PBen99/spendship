import { useSyncExternalStore } from "react";
import { localToday, monthOf } from "@shared/dates";
import type { Category, ExpenseFields } from "@shared/expense";
import type { SplitInput } from "@shared/splits";
import type { Sheet } from "@shared/types";
import { ApiError, FAILED, api, forgetReads, isNetworkFailure, refreshAll, remember } from "./api";
import { deviceDelete, deviceDeletePrefix, deviceGet, deviceSet, onBackOnline } from "./device";

// Spec 004: expenses saved on this device and not yet on the server ("chờ đồng bộ"), the sync that
// sends them, and the refresh that keeps every sheet readable offline.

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
};

const REFUSED_GONE = "Sổ này không còn hoặc bạn không còn trong sổ.";
const REFUSED_ROLE = "Bạn không còn quyền thêm khoản chi vào sổ này.";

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

/** The message shown on a refused expense. */
function refusal(err: ApiError): string {
  const errors = err.data?.errors;
  if (errors && typeof errors === "object") {
    const first = Object.values(errors as Record<string, unknown>).find((m) => typeof m === "string");
    if (typeof first === "string") return first;
  }
  if (err.status === 404) return REFUSED_GONE;
  if (err.status === 403) return REFUSED_ROLE;
  return FAILED;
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
  const queue = [...pending].filter((p) => p.error === null).sort((a, b) => a.savedAt - b.savedAt);
  for (const p of queue) {
    try {
      await api(`/api/sheets/${encodeURIComponent(p.sheetId)}/expenses`, { method: "POST", body: { ...p.body, id: p.id } });
      if (userId !== me) return;
      dropPending(p.id);
      sent = true;
    } catch (err) {
      // No connection, a server failure or an ended session: try again later.
      if (!(err instanceof ApiError) || isNetworkFailure(err) || err.status === 401 || err.status >= 500) {
        if (sent) refreshAll();
        return;
      }
      if (userId !== me) return;
      const still = pending.find((x) => x.id === p.id);
      if (still) putPending({ ...still, error: refusal(err), gone: err.status === 404 });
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
  for (const r of results) if (r.status === "fulfilled") remember(r.value[0], r.value[1]);
  // A sheet the user no longer has leaves the device.
  const kept = new Set(sheets.map((s) => encodeURIComponent(s.id)));
  await forgetReads(me, (path) => {
    const m = /^\/api\/sheets\/([^/?]+)/.exec(path) ?? /[?&]sheet=([^&]+)/.exec(path);
    return m !== null && m[1] !== "new" && !kept.has(m[1]!);
  });
  if (results.every((r) => r.status === "fulfilled")) markSynced();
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
