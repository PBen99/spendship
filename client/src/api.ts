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

export const OFFLINE = "Can't reach Spendship. Check your connection and try again.";
export const FAILED = "Something went wrong. Try again.";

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

/** GET a path and track its state. Responses for an older path, or after unmount, are ignored. */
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
      .catch((err) => live && setState({ path, data: null, error: err instanceof ApiError ? err : new ApiError(0, null) }));
    return () => {
      live = false;
    };
  }, [path, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const current = state.path === path;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: path !== null && !(current && (state.data !== null || state.error !== null)),
    reload,
  };
}
