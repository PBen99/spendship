import { useCallback, useEffect, useState } from "react";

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

/** Offline text only for network failures (no response); other errors get the generic text. */
export function failureText(err: unknown): string {
  return err instanceof ApiError && err.status !== 0 ? FAILED : OFFLINE;
}

/** The sign-in pause message (spec 001), with the minutes left rounded up. */
export function lockedText(seconds: number): string {
  return `Tạm khóa đăng nhập vì sai quá nhiều lần. Thử lại sau ${Math.max(1, Math.ceil(seconds / 60))} phút.`;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export type User = { id: string; username: string; displayName: string; email: string | null; hasPassword: boolean; hasGoogle: boolean };
export type FieldErrors = Partial<Record<string, string>>;

export function fieldErrors(err: unknown): FieldErrors | null {
  return err instanceof ApiError && err.data && typeof err.data.errors === "object"
    ? (err.data.errors as FieldErrors)
    : null;
}

/** Background refreshes when the tab comes back happen at most this often. */
const REFRESH_GAP_MS = 5000;

/**
 * GET a path and track its state. Responses for an older path, or after unmount, are ignored.
 * The path is fetched again on `reload()` and when the tab becomes visible or gets focus (spec 007).
 * A re-fetch keeps the data on screen until new data arrives, and a failed one keeps it: the error
 * shows only when there is nothing to show. Forms seed their fields once from the data (useState
 * initializers), so a re-fetch never changes what the user is typing.
 */
export function useApi<T>(path: string | null): {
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
  useEffect(() => {
    if (path === null) return;
    let live = true;
    api<T>(path)
      .then((data) => live && setState({ path, data, error: null }))
      .catch((err) => {
        if (!live) return;
        const error = err instanceof ApiError ? err : new ApiError(0, null);
        setState((prev) => (prev.path === path && prev.data !== null ? prev : { path, data: null, error }));
      });
    return () => {
      live = false;
    };
  }, [path, tick]);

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
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: path !== null && !(current && (state.data !== null || state.error !== null)),
    reload,
  };
}
