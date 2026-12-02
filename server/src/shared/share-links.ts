// Read-only links (spec 008): expiry choices, when a link is active, and the claim rules. Shared by
// server and client.

export const EXPIRY_CHOICES = ["7d", "30d", "settled"] as const;
export type Expiry = (typeof EXPIRY_CHOICES)[number];
export const DEFAULT_EXPIRY: Expiry = "30d";

export const EXPIRY_LABELS: Record<Expiry, string> = {
  "7d": "sau 7 ngày",
  "30d": "sau 30 ngày",
  settled: "khi sổ đã thanh toán xong",
};

export function isExpiry(v: unknown): v is Expiry {
  return typeof v === "string" && (EXPIRY_CHOICES as readonly string[]).includes(v);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a link with this choice stops, counted from `now`; null for "khi sổ đã thanh toán xong". */
export function expiresAt(choice: Expiry, now: number): number | null {
  if (choice === "settled") return null;
  return now + (choice === "7d" ? 7 : 30) * DAY_MS;
}

export type LinkTimes = { expires_at: number | null; expires_settled: number; revoked_at: number | null };

/** A link works while it is not revoked, not past its time, and (for the settled choice) the sheet still has debts. */
export function linkActive(link: LinkTimes, now: number, settled: boolean): boolean {
  if (link.revoked_at !== null) return false;
  if (link.expires_at !== null && now >= link.expires_at) return false;
  return !(link.expires_settled === 1 && settled);
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Epoch ms of 00:00 in Vietnam (UTC+7) on the day of `now`. */
export function vietnamDayStart(now: number): number {
  return Math.floor((now + VIETNAM_OFFSET_MS) / DAY_MS) * DAY_MS - VIETNAM_OFFSET_MS;
}

/** "Tôi đã trả" claims per sheet per Vietnam day. */
export const CLAIM_LIMIT_PER_DAY = 20;

export const CLAIM_MESSAGES = {
  tooMany: "Đã báo trả quá nhiều lần hôm nay. Hãy thử lại vào ngày mai.",
  nothing: (owner: string) => `Bạn không có khoản nào cần trả cho ${owner}.`,
};

/** 128 random bits, base64url (22 characters). */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const isToken = (v: string): boolean => /^[A-Za-z0-9_-]{22}$/.test(v);
