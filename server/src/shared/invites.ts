// Shared by server and client: invite links and roles (spec 009).
import type { Role } from "./types";

/** Roles the owner can give; the owner role itself is never given. */
export type InviteRole = Exclude<Role, "owner">;

export const INVITE_ROLES: readonly InviteRole[] = ["editor", "viewer"];

export const isInviteRole = (v: unknown): v is InviteRole => v === "editor" || v === "viewer";

/** An invite works for 14 days. */
export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export const ROLE_LABELS: Record<Role, string> = { owner: "Chủ sổ", editor: "Người chỉnh sửa", viewer: "Người xem" };

/** What each role may do, as the invite dialog explains it. */
export const ROLE_HINTS: Record<InviteRole, string> = {
  editor: "Thêm, sửa và hủy khoản chi.",
  viewer: "Chỉ xem sổ và báo đã trả.",
};

/** The claim page's line about the role. */
export const ROLE_CAN: Record<InviteRole, string> = {
  editor: "Bạn có thể thêm khoản chi.",
  viewer: "Bạn có thể xem sổ và báo đã trả.",
};

const MAX_NAME = 30;
const cut = (s: string) => [...s].slice(0, MAX_NAME).join("").trim();

/**
 * Spec 022: the name of a new spot for an invited friend: their display name, or "‹tên› (@username)"
 * when that is taken, both cut to 30 characters; null when both are taken.
 */
export function friendSpotName(displayName: string, username: string, taken: readonly string[]): string | null {
  const free = (n: string) => !taken.some((t) => t.trim().toLowerCase() === n.toLowerCase());
  const plain = cut(displayName);
  if (free(plain)) return plain;
  const longer = cut(`${displayName} (@${username})`);
  return free(longer) ? longer : null;
}
