// Field rules from spec 001. Each check returns an error message, or null when the value is fine.

export type FieldErrors = Record<string, string>;

export const USERNAME_PATTERN = /^[a-z0-9._]{3,30}$/;

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function checkUsername(username: string): string | null {
  if (username.length < 3) return "Use at least 3 characters.";
  if (username.length > 30) return "Use at most 30 characters.";
  if (!USERNAME_PATTERN.test(username)) return "Only letters, numbers, dots and underscores.";
  return null;
}

/** Email is optional: an empty value is fine, anything else must look like an address. */
export function checkEmail(email: string): string | null {
  if (!email) return null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email.";
  return null;
}

export function checkPassword(password: string): string | null {
  if (password.length < 8) return "Too short: use at least 8 characters.";
  if (password.length > 200) return "Use at most 200 characters.";
  return null;
}

export function checkDisplayName(name: string): string | null {
  if (!name) return "Enter your name.";
  if ([...name].length > 50) return "Use at most 50 characters.";
  return null;
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
