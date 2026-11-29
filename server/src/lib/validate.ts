// Field rules from spec 001. Each check returns an error message, or null when the value is fine.

export type FieldErrors = Record<string, string>;

export const USERNAME_PATTERN = /^[a-z0-9._]{3,30}$/;

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function checkUsername(username: string): string | null {
  if (username.length < 3) return "Tối thiểu 3 ký tự.";
  if (username.length > 30) return "Tối đa 30 ký tự.";
  if (!USERNAME_PATTERN.test(username)) return "Chỉ dùng chữ thường, số, dấu chấm và gạch dưới.";
  return null;
}

/** Email is optional: an empty value is fine, anything else must look like an address. */
export function checkEmail(email: string): string | null {
  if (!email) return null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Nhập email hợp lệ.";
  return null;
}

export function checkPassword(password: string): string | null {
  if (password.length < 8) return "Quá ngắn: tối thiểu 8 ký tự.";
  if (password.length > 200) return "Tối đa 200 ký tự.";
  return null;
}

export function checkDisplayName(name: string): string | null {
  if (!name) return "Nhập tên của bạn.";
  if ([...name].length > 50) return "Tối đa 50 ký tự.";
  return null;
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}
