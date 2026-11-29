// Server-only helpers for reading request fields.

export type FieldErrors = Record<string, string>;

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
