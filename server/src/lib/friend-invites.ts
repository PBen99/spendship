// Spec 022: invites addressed to a friend of the sheet's owner instead of carried by a link.
import type { AppContext } from "../env";
import { INVITE_TTL_MS, ROLE_LABELS, type InviteRole } from "../shared/invites";
import { IS_FRIEND, REACHABLE } from "./friend-sql";
import { notice, noticeWrites, type NewNotice } from "./notify";
import { shortToken } from "./crypto";

/**
 * An invite (columns prefixed by `alias`, e.g. "i.") still works: not used, not cancelled, not past
 * its expiry; `now` is the placeholder that binds the time.
 */
export const openInvite = (alias: string, now: string) =>
  `${alias}used_at IS NULL AND ${alias}cancelled_at IS NULL AND ${alias}expires_at > ${now}`;

export type FriendRow = { id: string; display_name: string; username: string };

/** Spec 022: `userId` when they are a friend of `owner` and no block stands either way, else null. */
export async function invitableFriend(db: D1Database, owner: string, userId: unknown): Promise<FriendRow | null> {
  if (typeof userId !== "string" || !userId || userId.length > 100) return null;
  return db
    .prepare(
      `SELECT u.id, u.display_name, u.username FROM users u
        WHERE u.id = ?2 AND ${REACHABLE} AND ${IS_FRIEND}`,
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
              EXISTS (SELECT 1 FROM invites WHERE sheet_id = ?1 AND to_user = ?2 AND ${openInvite("", "?3")}) AS invited`,
    )
    .bind(sheetId, userId, now)
    .first<{ member: number; invited: number }>();
  return row?.member ? "member" : row?.invited ? "invited" : null;
}

/**
 * The friend `userId` when the owner may invite them into the sheet, else the answer to send:
 * `404 not_friend`, or `409 member` / `409 invited`.
 */
export async function friendToInvite(c: AppContext, sheetId: string, userId: unknown, now: number): Promise<FriendRow | Response> {
  const friend = await invitableFriend(c.env.DB, c.var.user.id, userId);
  if (!friend) return friendRefusal(c, "not_friend");
  const why = await friendInSheet(c.env.DB, sheetId, friend.id, now);
  return why ? friendRefusal(c, why) : friend;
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
  const token = shortToken();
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

