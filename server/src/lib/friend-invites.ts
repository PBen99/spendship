// Spec 022: invites addressed to a friend of the sheet's owner instead of carried by a link.
import type { AppContext } from "../env";
import { INVITE_TTL_MS, ROLE_LABELS, type InviteRole } from "../shared/invites";
import { base64Url } from "./crypto";
import { notice, noticeWrites, type NewNotice } from "./notify";

/** An invite still works while it is not used, not cancelled and not past its expiry; bind `now`. */
const OPEN = "used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?";

/** 128 random bits, base64url: an invite's token. */
export const newToken = () => base64Url(crypto.getRandomValues(new Uint8Array(16)));

export type FriendRow = { id: string; display_name: string; username: string };

/** Spec 022: `userId` when they are a friend of `owner` and no block stands either way, else null. */
export async function invitableFriend(db: D1Database, owner: string, userId: unknown): Promise<FriendRow | null> {
  if (typeof userId !== "string" || !userId || userId.length > 100) return null;
  return db
    .prepare(
      `SELECT u.id, u.display_name, u.username FROM users u
        WHERE u.id = ?2 AND u.id <> ?1
          AND EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?1 AND f.user_b = u.id) OR (f.user_b = ?1 AND f.user_a = u.id))
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ?1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = ?1))`,
    )
    .bind(owner, userId)
    .first<FriendRow>();
}

/** Why a friend cannot be invited into the sheet: they are in it, or already have an open invite. */
export async function friendInSheet(db: D1Database, sheetId: string, userId: string, now: number): Promise<"member" | "invited" | null> {
  const row = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM participants WHERE sheet_id = ?1 AND user_id = ?2)
              OR EXISTS (SELECT 1 FROM sheets WHERE id = ?1 AND owner_id = ?2) AS member,
              EXISTS (SELECT 1 FROM invites WHERE sheet_id = ?1 AND to_user = ?2 AND ${OPEN.replace("?", "?3")}) AS invited`,
    )
    .bind(sheetId, userId, now)
    .first<{ member: number; invited: number }>();
  return row?.member ? "member" : row?.invited ? "invited" : null;
}

/** The answer for a friend who cannot be invited (spec 022). */
export function friendRefusal(c: AppContext, why: "not_friend" | "member" | "invited") {
  return why === "not_friend" ? c.json({ error: why }, 404) : c.json({ error: why }, 409);
}

/**
 * The statements that address a new invite for `participantId` to a friend, and the `sheet_invite`
 * notification they get (stored in the same batch; push it once the batch went through).
 */
export function friendInviteWrites(
  db: D1Database,
  x: { sheetId: string; sheetName: string; ownerName: string; participantId: string; friendId: string; role: InviteRole; now: number },
): { statements: D1PreparedStatement[]; notices: NewNotice[] } {
  const token = newToken();
  const told = [notice("sheet_invite", x.friendId, x.sheetId, token, `${x.ownerName} mời bạn vào ${x.sheetName}`, `Vai trò: ${ROLE_LABELS[x.role]}`)];
  return {
    statements: [
      db
        .prepare("INSERT INTO invites (token, sheet_id, participant_id, role, created_at, expires_at, to_user) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(token, x.sheetId, x.participantId, x.role, x.now, x.now + INVITE_TTL_MS, x.friendId),
      ...noticeWrites(db, told, x.now),
    ],
    notices: told,
  };
}

/** Closes the open friend invites between two users, either way (unfriending and blocking, spec 022). */
export function closeFriendInvites(db: D1Database, a: string, b: string, now: number): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE invites SET cancelled_at = ?3
        WHERE used_at IS NULL AND cancelled_at IS NULL
          AND ((to_user = ?2 AND sheet_id IN (SELECT id FROM sheets WHERE owner_id = ?1))
            OR (to_user = ?1 AND sheet_id IN (SELECT id FROM sheets WHERE owner_id = ?2)))`,
    )
    .bind(a, b, now);
}

