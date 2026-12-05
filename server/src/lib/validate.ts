// Server-only helpers for reading request fields.

export type FieldErrors = Record<string, string>;

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A UUID in its usual text form, such as a client-made id (spec 004). */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
