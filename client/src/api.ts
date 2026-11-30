import { useCallback, useEffect, useRef, useState } from "react";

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

export type User = { id: string; username: string; displayName: string; email: string | null };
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
 * When the tab becomes visible or gets focus again, the path is fetched again in the background
 * (spec 007): the old data stays until the new data arrives, and a failed refresh keeps it.
 * Forms that copy the data into their fields pass `{ refreshOnReturn: false }`.
 */
export function useApi<T>(
  path: string | null,
  options: { refreshOnReturn?: boolean } = {},
): {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload(): void;
} {
  const refreshOnReturn = options.refreshOnReturn ?? true;
  const [state, setState] = useState<{ path: string | null; data: T | null; error: ApiError | null }>({
    path: null,
    data: null,
    error: null,
  });
  const [tick, setTick] = useState(0);
  // Set just before a background refresh, read once by the fetch it triggers.
  const quiet = useRef(false);

  useEffect(() => {
    if (path === null) return;
    let live = true;
    const background = quiet.current;
    quiet.current = false;
    api<T>(path)
      .then((data) => live && setState({ path, data, error: null }))
      .catch((err) => {
        if (!live) return;
        const error = err instanceof ApiError ? err : new ApiError(0, null);
        // A background refresh that fails leaves the page as it was.
        setState((prev) => (background && prev.path === path && prev.data !== null ? prev : { path, data: null, error }));
      });
    return () => {
      live = false;
    };
  }, [path, tick]);

  useEffect(() => {
    if (path === null || !refreshOnReturn) return;
    let last = Date.now();
    function onReturn() {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < REFRESH_GAP_MS) return;
      last = now;
      quiet.current = true;
      setTick((n) => n + 1);
    }
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [path, refreshOnReturn]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const current = state.path === path;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: path !== null && !(current && (state.data !== null || state.error !== null)),
    reload,
  };
}
