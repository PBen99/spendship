import { Hono } from "hono";
import type { AppContext, AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { str } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { MAX_PARTICIPANTS, PAYER_MESSAGE, checkParticipantName } from "../shared/participants";
import { friendSpotName } from "../shared/invites";
import { friendInSheet, friendInviteWrites, friendRefusal, invitableFriend } from "../lib/friend-invites";
import type { Participant, Role } from "../shared/types";
import { sheetFor, sheetOrder } from "./access";
import { POSITION, balanceOf, participantBalances } from "./balance-queries";
import { touchSheet } from "./sheets";
import { pauseForRemoved } from "../lib/recurring";
import { pushLater } from "../lib/notify";

type ParticipantRow = {
  id: string;
  name: string;
  user_id: string | null;
  role: Role | null;
  username: string | null;
  invited: number;
  invited_user: string | null;
  invited_name: string | null;
  invited_username: string | null;
  removed_at: number | null;
  created_at: number;
  expense_count: number;
  payment_count: number;
  position: number;
};

export const participants = new Hono<AppEnv>();

participants.use("/participants/*", requireUser);

function toParticipant(r: ParticipantRow, balance: number, me: string): Participant {
  return {
    id: r.id,
    name: r.name,
    isOwner: r.role === "owner",
    isMe: r.user_id === me,
    role: r.role,
    username: r.username,
    userId: r.user_id,
    invited: r.invited === 1,
    invitedUser:
      r.invited_user && r.invited_name !== null && r.invited_username !== null
        ? { userId: r.invited_user, displayName: r.invited_name, username: r.invited_username }
        : null,
    removed: r.removed_at !== null,
    expenseCount: r.expense_count,
    paymentCount: r.payment_count,
    position: r.position,
    balance,
  };
}

/** Expenses paid by `p` or in which `p` has a part. */
const EXPENSES = `(SELECT COUNT(*) FROM expenses e
    WHERE e.sheet_id = p.sheet_id
      AND (e.paid_by = p.id
       OR EXISTS (SELECT 1 FROM expense_shares x WHERE x.expense_id = e.id AND x.participant_id = p.id)))`;

/** Payments from or to `p`. */
const PAYMENTS = "(SELECT COUNT(*) FROM payments m WHERE m.from_participant = p.id OR m.to_participant = p.id)";

participants.get("/sheets/:id/participants", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const [{ results }, rows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT p.id, p.name, p.user_id, p.role, u.username, p.removed_at, p.created_at, ${POSITION} AS position,
              ${EXPENSES} AS expense_count, ${PAYMENTS} AS payment_count,
              EXISTS (SELECT 1 FROM invites i WHERE i.participant_id = p.id AND i.used_at IS NULL
                         AND i.cancelled_at IS NULL AND i.expires_at > ?1) AS invited,
              iu.id AS invited_user, iu.display_name AS invited_name, iu.username AS invited_username
         FROM participants p LEFT JOIN users u ON u.id = p.user_id
         LEFT JOIN users iu ON iu.id = (SELECT i.to_user FROM invites i WHERE i.participant_id = p.id AND i.used_at IS NULL
                                          AND i.cancelled_at IS NULL AND i.expires_at > ?1 ORDER BY i.created_at DESC LIMIT 1)
        WHERE p.sheet_id = ?2
        ORDER BY p.removed_at IS NOT NULL, ${sheetOrder("p")}`,
    )
      .bind(Date.now(), sheet.id)
      .all<ParticipantRow>(),
    participantBalances(c.env.DB, "s.id = ?", [sheet.id]),
  ]);
  const balances = new Map(rows.map((r) => [r.id, balanceOf(r)]));
  return c.json({ participants: results.map((r) => toParticipant(r, balances.get(r.id) ?? 0, c.var.user.id)) });
});

/**
 * Adds a name-only participant; with `userId` instead of `name` (spec 022), a spot named after that
 * friend, with an invite addressed to them as "Người chỉnh sửa".
 */
participants.post("/sheets/:id/participants", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "owner");
  if (sheet instanceof Response) return sheet;
  const db = c.env.DB;
  const body = await readJson(c);
  const { results } = await db.prepare("SELECT name FROM participants WHERE sheet_id = ? AND removed_at IS NULL")
    .bind(sheet.id)
    .all<{ name: string }>();
  const taken = results.map((r) => r.name);
  const now = Date.now();

  let name: string;
  let invitedUser: Participant["invitedUser"] = null;
  if (body.userId !== undefined) {
    const friend = await invitableFriend(db, c.var.user.id, body.userId);
    if (!friend) return friendRefusal(c, "not_friend");
    const why = await friendInSheet(db, sheet.id, friend.id, now);
    if (why) return friendRefusal(c, why);
    if (results.length >= MAX_PARTICIPANTS) return c.json({ errors: { name: "Một sổ có tối đa 20 thành viên." } }, 400);
    const spot = friendSpotName(friend.display_name, friend.username, taken);
    if (!spot) return c.json({ errors: { name: `${friend.display_name} đã có trong sổ.` } }, 400);
    name = spot;
    invitedUser = { userId: friend.id, displayName: friend.display_name, username: friend.username };
  } else {
    name = str(body.name).trim();
    const problem = checkParticipantName(name, taken, results.length);
    if (problem) return c.json({ errors: { name: problem } }, 400);
  }

  const id = crypto.randomUUID();
  const position = (await db.prepare("SELECT COUNT(*) AS n FROM participants WHERE sheet_id = ?").bind(sheet.id).first<number>("n")) ?? 0;
  const invite = invitedUser
    ? friendInviteWrites(db, {
        sheetId: sheet.id,
        sheetName: sheet.name,
        ownerName: c.var.user.display_name,
        participantId: id,
        friendId: invitedUser.userId,
        role: "editor",
        now,
      })
    : { statements: [], notices: [] };
  await db.batch([
    db.prepare("INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES (?, ?, ?, NULL, ?)").bind(id, sheet.id, name, now),
    ...invite.statements,
    touchSheet(db, sheet.id, now),
  ]);
  pushLater(c, invite.notices);
  const participant: Participant = {
    id,
    name,
    isOwner: false,
    isMe: false,
    role: null,
    username: null,
    userId: null,
    invited: invitedUser !== null,
    invitedUser,
    removed: false,
    expenseCount: 0,
    paymentCount: 0,
    position,
    balance: 0,
  };
  return c.json({ participant }, 201);
});

/**
 * A participant of a sheet the signed-in user owns; `use_count` counts the expenses and payments they
 * are in. A member of the sheet who is not the owner gets 403, anyone else 404.
 */
async function ownedParticipant(c: AppContext, id: string) {
  const p = await c.env.DB.prepare(
    `SELECT p.id, p.sheet_id, p.name, p.user_id, p.role, p.removed_at, ${EXPENSES} + ${PAYMENTS} AS use_count
       FROM participants p WHERE p.id = ?`,
  )
    .bind(id)
    .first<{ id: string; sheet_id: string; name: string; user_id: string | null; role: Role | null; removed_at: number | null; use_count: number }>();
  if (!p) return notFound(c);
  const sheet = await sheetFor(c, p.sheet_id, "owner");
  return sheet instanceof Response ? sheet : p;
}

/** Ends a member's access: the participant becomes name-only again (spec 009). */
export const UNLINK = "UPDATE participants SET user_id = NULL, role = NULL WHERE id = ?";

participants.patch("/participants/:id", async (c) => {
  const p = await ownedParticipant(c, c.req.param("id"));
  if (p instanceof Response) return p;
  const { role } = await readJson(c);
  if (role !== "editor" && role !== "viewer") return c.json({ error: "bad_request" }, 400);
  if (p.role !== "editor" && p.role !== "viewer") return c.json({ error: "not_member" }, 409);
  await c.env.DB.prepare("UPDATE participants SET role = ? WHERE id = ?").bind(role, p.id).run();
  return c.body(null, 204);
});

participants.delete("/participants/:id", async (c) => {
  const p = await ownedParticipant(c, c.req.param("id"));
  if (p instanceof Response) return p;
  if (p.role === "owner") return c.json({ error: "owner" }, 409);
  const db = c.env.DB;
  const now = Date.now();
  const moveTo = c.req.query("moveTo");

  // "Chỉ thu hồi quyền truy cập": the person stays, without an account.
  if (c.req.query("access") === "only") {
    if (p.user_id === null) return c.json({ error: "not_member" }, 409);
    await db.batch([db.prepare(UNLINK).bind(p.id), touchSheet(db, p.sheet_id, now)]);
    return c.body(null, 204);
  }

  // Spec 020: rules that name the person pause, and the owner is told.
  const paused = await pauseForRemoved(db, p.sheet_id, { id: p.id, name: p.name }, now);

  if (moveTo === undefined) {
    await db.batch([
      ...paused.statements,
      p.use_count === 0
        ? db.prepare("DELETE FROM participants WHERE id = ?").bind(p.id)
        : db.prepare("UPDATE participants SET removed_at = ?, user_id = NULL, role = NULL WHERE id = ?").bind(now, p.id),
      // A removed person can no longer be invited.
      db.prepare("UPDATE invites SET cancelled_at = ? WHERE participant_id = ? AND used_at IS NULL AND cancelled_at IS NULL").bind(now, p.id),
      touchSheet(db, p.sheet_id, now),
    ]);
    pushLater(c, paused.notices);
    return c.body(null, 204);
  }

  const target = await db
    .prepare("SELECT id FROM participants WHERE id = ? AND sheet_id = ? AND removed_at IS NULL")
    .bind(moveTo, p.sheet_id)
    .first<{ id: string }>();
  if (!target || target.id === p.id) return c.json({ errors: { moveTo: PAYER_MESSAGE } }, 400);

  const hasShare = (who: string) =>
    `EXISTS (SELECT 1 FROM expense_shares x WHERE x.expense_id = e.id AND x.participant_id = ${who})`;
  const involved = `(e.paid_by = ?1 OR ${hasShare("?1")})`;
  await db.batch([
    ...paused.statements,
    // History first: once moved, these expenses can no longer be told apart from the target's own.
    db
      .prepare(
        `INSERT INTO expense_events (expense_id, user_id, kind, detail, at)
         SELECT e.id, ?2, 'edited',
                CASE WHEN e.paid_by = ?1 THEN CASE WHEN ${hasShare("?1")} THEN 'payer,split' ELSE 'payer' END ELSE 'split' END,
                ?3
           FROM expenses e WHERE ${involved}`,
      )
      .bind(p.id, c.var.user.id, now),
    db.prepare(`UPDATE expenses AS e SET updated_at = ?2 WHERE ${involved}`).bind(p.id, now),
    // Merging adds amounts and never re-divides, so the parts still add up; the split is no longer equal.
    db
      .prepare(`UPDATE expenses AS e SET split_method = 'exact' WHERE ${hasShare("?1")} AND ${hasShare("?2")}`)
      .bind(p.id, target.id),
    db
      .prepare(
        `UPDATE expense_shares SET amount = amount + (
           SELECT r.amount FROM expense_shares r
            WHERE r.expense_id = expense_shares.expense_id AND r.participant_id = ?1)
          WHERE participant_id = ?2
            AND EXISTS (SELECT 1 FROM expense_shares r WHERE r.expense_id = expense_shares.expense_id AND r.participant_id = ?1)`,
      )
      .bind(p.id, target.id),
    db
      .prepare(
        `DELETE FROM expense_shares WHERE participant_id = ?1
            AND EXISTS (SELECT 1 FROM expense_shares t WHERE t.expense_id = expense_shares.expense_id AND t.participant_id = ?2)`,
      )
      .bind(p.id, target.id),
    db.prepare("UPDATE expense_shares SET participant_id = ? WHERE participant_id = ?").bind(target.id, p.id),
    db.prepare("UPDATE expenses SET paid_by = ? WHERE paid_by = ?").bind(target.id, p.id),
    // Payments between the two would become a payment to oneself (refused by the table), so they go first.
    db
      .prepare(
        `DELETE FROM payments WHERE (from_participant = ?1 AND to_participant = ?2)
                                 OR (from_participant = ?2 AND to_participant = ?1)`,
      )
      .bind(p.id, target.id),
    db.prepare("UPDATE payments SET from_participant = ? WHERE from_participant = ?").bind(target.id, p.id),
    db.prepare("UPDATE payments SET to_participant = ? WHERE to_participant = ?").bind(target.id, p.id),
    db.prepare("DELETE FROM participants WHERE id = ?").bind(p.id),
    touchSheet(db, p.sheet_id, now),
  ]);
  pushLater(c, paused.notices);
  return c.body(null, 204);
});
