// JSON calls to the same-origin API. Non-2xx answers throw ApiError carrying the response body.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly data: Record<string, unknown> | null,
  ) {
    super(`API error ${status}`);
  }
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
