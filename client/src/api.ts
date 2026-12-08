import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Visibility } from "@shared/friends";
import { deviceDelete, deviceEntries, deviceKeys, deviceSet, setOffline } from "./device";

// JSON calls to the same-origin API. Non-2xx answers throw ApiError carrying the response body.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly data: Record<string, unknown> | null,
  ) {
    super(`API error ${status}`);
  }
}

export const OFFLINE = "Không kết nối được Spendship. Kiểm tra mạng rồi thử lại.";
export const FAILED = "Đã có lỗi. Hãy thử lại.";

/** True when a request got no answer (no connection); `api()` throws those as status 0. */
export function isNetworkFailure(err: unknown): boolean {
  return err instanceof ApiError && err.status === 0;
}

/** Offline text only for network failures (no response); other errors get the generic text. */
export function failureText(err: unknown): string {
  return err instanceof ApiError && err.status !== 0 ? FAILED : OFFLINE;
}

/** The sign-in pause message (spec 001), with the minutes left rounded up. */
export function lockedText(seconds: number): string {
  return `Tạm khóa đăng nhập vì sai quá nhiều lần. Thử lại sau ${Math.max(1, Math.ceil(seconds / 60))} phút.`;
}

/** Calls the API with a JSON body, or sends a Blob (a picture, spec 018) as it is. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const { body } = options;
  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? "GET",
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "content-type": body instanceof Blob ? body.type : "application/json" },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    setOffline(true);
    throw new ApiError(0, null);
  }
  setOffline(false);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401) clearApiCache();
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export type User = {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  /** The profile picture (spec 018), or null to show initials. */
  avatarUrl: string | null;
  /** Who can find the account (spec 019). */
  visibility: Visibility;
};
export type FieldErrors = Partial<Record<string, string>>;

export function fieldErrors(err: unknown): FieldErrors | null {
  return err instanceof ApiError && err.data && typeof err.data.errors === "object"
    ? (err.data.errors as FieldErrors)
    : null;
}

/** Background refreshes when the tab comes back happen at most this often. */
const REFRESH_GAP_MS = 5000;

// The last answer for each GET path, so a page opened again shows it at once (and slides in with its
// content, spec 015) while the fresh answer loads. Spec 004 also keeps it on the device for the
// signed-in user, so pages open from it offline.
const cache = new Map<string, unknown>();
let deviceUser: string | null = null;

const readKey = (userId: string, path: string) => `r|${userId}|${path}`;

/** Remembers a GET answer in memory and, for the signed-in user, on the device. */
export function remember(path: string, data: unknown) {
  cache.set(path, data);
  if (deviceUser) void deviceSet(readKey(deviceUser, path), data);
}

/** The remembered answer for a path, if any. */
export function remembered<T>(path: string): T | undefined {
  return cache.get(path) as T | undefined;
}

/** Starts keeping answers for `userId` and loads what the device already has for them. */
export async function openDeviceCopy(userId: string) {
  deviceUser = userId;
  const prefix = readKey(userId, "");
  for (const [key, value] of await deviceEntries(prefix)) {
    const path = key.slice(prefix.length);
    if (!cache.has(path)) cache.set(path, value);
  }
}

/** Device copies of `userId` whose path matches `drop` (a sheet the user no longer has). */
export async function forgetReads(userId: string, drop: (path: string) => boolean) {
  const prefix = readKey(userId, "");
  for (const key of await deviceKeys(prefix)) {
    const path = key.slice(prefix.length);
    if (drop(path)) {
      cache.delete(path);
      void deviceDelete(key);
    }
  }
}

/** Forget every cached answer in memory: on sign-out and when the session ends. */
export function clearApiCache() {
  cache.clear();
  deviceUser = null;
}

// Bumped when data changed behind the pages' back (pending expenses synced), so every page re-reads.
let version = 0;
const versionListeners = new Set<() => void>();
export function refreshAll() {
  version += 1;
  for (const f of versionListeners) f();
}
function useVersion(): number {
  return useSyncExternalStore(
    (f) => {
      versionListeners.add(f);
      return () => versionListeners.delete(f);
    },
    () => version,
  );
}

/**
 * GET a path and track its state. A path fetched before in this session starts from its last answer
 * and is refreshed in the background; `fresh` turns that off for forms, which seed their fields once
 * (offline they still open from the device copy). Responses for an older path, or after unmount, are ignored.
 * The path is fetched again on `reload()` and when the tab becomes visible or gets focus (spec 007).
 * A re-fetch keeps the data on screen until new data arrives, and a failed one keeps it: the error
 * shows only when there is nothing to show. Forms seed their fields once from the data (useState
 * initializers), so a re-fetch never changes what the user is typing.
 */
export function useApi<T>(path: string | null, { fresh = false }: { fresh?: boolean } = {}): {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload(): void;
} {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: ApiError | null }>({
    path: null,
    data: null,
    error: null,
  });
  const [tick, setTick] = useState(0);
  const changed = useVersion();
  useEffect(() => {
    if (path === null) return;
    let live = true;
    api<T>(path)
      .then((data) => {
        remember(path, data);
        if (live) setState({ path, data, error: null });
      })
      .catch((err) => {
        if (!live) return;
        const error = err instanceof ApiError ? err : new ApiError(0, null);
        setState((prev) => {
          if (prev.path === path && prev.data !== null) return prev;
          // A form (`fresh`) seeds from the device copy only when there is no connection (spec 011).
          const kept = fresh && !isNetworkFailure(error) ? undefined : (cache.get(path) as T | undefined);
          return kept === undefined ? { path, data: null, error } : { path, data: kept, error: null };
        });
      });
    return () => {
      live = false;
    };
  }, [path, tick, fresh, changed]);

  useEffect(() => {
    if (path === null) return;
    let last = Date.now();
    function onReturn() {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < REFRESH_GAP_MS) return;
      last = now;
      setTick((n) => n + 1);
    }
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [path]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const current = state.path === path;
  const cached = !current && path !== null && !fresh ? ((cache.get(path) as T | undefined) ?? null) : null;
  const data = current ? state.data : cached;
  const error = current ? state.error : null;
  return {
    data,
    error,
    loading: path !== null && data === null && error === null,
    reload,
  };
}
