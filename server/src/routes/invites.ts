// Invite links, claiming a spot and leaving a sheet (spec 009).
import { Hono } from "hono";
import { noticeWrites, pushLater, sheetPeople } from "../lib/notify";
import { friendInSheet, friendInviteWrites, friendRefusal, invitableFriend, newToken } from "../lib/friend-invites";
import { joinedNotices } from "./notices";
import type { AppContext, AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { getSessionUser } from "../lib/session";
import { requireUser } from "../middleware/require-user";
import { INVITE_TTL_MS, isInviteRole, type InviteRole } from "../shared/invites";
import { isToken } from "../shared/share-links";
import type { Invite, InviteView } from "../shared/types";
import { sheetFor, sheetOrder } from "./access";
import { balanceOf, participantBalances } from "./balance-queries";
import { UNLINK } from "./participants";
import { touchSheet } from "./sheets";

type InviteRow = {
  token: string;
  sheet_id: string;
  participant_id: string;
  role: InviteRole;
  created_at: number;
  expires_at: number;
  used_at: number | null;
  cancelled_at: number | null;
  /** Spec 022: the friend the invite is addressed to; null for link invites. */
  to_user?: string | null;
};

const toInvite = (r: InviteRow): Invite => ({ token: r.token, role: r.role, expiresAt: r.expires_at });

/** An invite still works while it is not used, not cancelled and not past its expiry; bind `now`. */
const OPEN = "used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?";

/** Expenses paid by `p` or in which `p` has a part. */
const EXPENSES = `(SELECT COUNT(*) FROM expenses e
    WHERE e.sheet_id = p.sheet_id AND e.status <> 'draft'
      AND (e.paid_by = p.id OR EXISTS (SELECT 1 FROM expense_shares x WHERE x.expense_id = e.id AND x.participant_id = p.id)))`;

export const invites = new Hono<AppEnv>();

invites.use("/sheets/*", requireUser);
invites.use("/invites/:token/claim", requireUser);
invites.use("/invites/:token/decline", requireUser);

/**
 * The owner's view of an active name-only participant of their sheet, or the answer to send:
 * `409 claimed` once the spot is linked to an account (the owner's dialog may still be open).
 */
async function invitable(c: AppContext) {
  const sheet = await sheetFor(c, c.req.param("id")!, "owner");
  if (sheet instanceof Response) return sheet;
  const p = await c.env.DB.prepare(
    "SELECT id, user_id, role FROM participants WHERE id = ? AND sheet_id = ? AND removed_at IS NULL",
  )
    .bind(c.req.param("pid"), sheet.id)
    .first<{ id: string; user_id: string | null; role: string | null }>();
  if (!p || p.role === "owner") return notFound(c);
  if (p.user_id) return c.json({ error: "claimed" }, 409);
  return { sheet, participant: p.id };
}

async function openInvite(db: D1Database, participantId: string, now: number) {
  return db
    .prepare(`SELECT * FROM invites WHERE participant_id = ? AND ${OPEN} ORDER BY created_at DESC LIMIT 1`)
    .bind(participantId, now)
    .first<InviteRow>();
}

invites.get("/sheets/:id/participants/:pid/invite", async (c) => {
  const found = await invitable(c);
  if (found instanceof Response) return found;
  const invite = await openInvite(c.env.DB, found.participant, Date.now());
  return c.json({ invite: invite ? toInvite(invite) : null });
});

/**
 * Creates the participant's invite, or returns the open one with the role changed. With `userId`
 * (spec 022), addresses a new invite to that friend instead; a spot with an open invite of either
 * kind gets `409 invited`.
 */
invites.post("/sheets/:id/participants/:pid/invite", async (c) => {
  const found = await invitable(c);
  if (found instanceof Response) return found;
  const { role = "editor", userId } = await readJson(c);
  if (!isInviteRole(role)) return c.json({ error: "bad_request" }, 400);
  const db = c.env.DB;
  const now = Date.now();
  const existing = await openInvite(db, found.participant, now);
  if (userId !== undefined) {
    const friend = await invitableFriend(db, c.var.user.id, userId);
    if (!friend) return friendRefusal(c, "not_friend");
    const why = await friendInSheet(db, found.sheet.id, friend.id, now);
    if (why) return friendRefusal(c, why);
    if (existing) return friendRefusal(c, "invited");
    const writes = friendInviteWrites(db, {
      sheetId: found.sheet.id,
      sheetName: found.sheet.name,
      ownerName: c.var.user.display_name,
      participantId: found.participant,
      friendId: friend.id,
      role,
      now,
    });
    await db.batch([...writes.statements, touchSheet(db, found.sheet.id, now)]);
    pushLater(c, writes.notices);
    return c.body(null, 201);
  }
  if (existing?.to_user) return friendRefusal(c, "invited");
  if (existing) {
    if (existing.role !== role) await db.prepare("UPDATE invites SET role = ? WHERE token = ?").bind(role, existing.token).run();
    return c.json({ invite: toInvite({ ...existing, role }) });
  }
  const row: InviteRow = {
    token: newToken(),
    sheet_id: found.sheet.id,
    participant_id: found.participant,
    role,
    created_at: now,
    expires_at: now + INVITE_TTL_MS,
    used_at: null,
    cancelled_at: null,
  };
  await db
    .prepare("INSERT INTO invites (token, sheet_id, participant_id, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(row.token, row.sheet_id, row.participant_id, row.role, row.created_at, row.expires_at)
    .run();
  return c.json({ invite: toInvite(row) }, 201);
});

invites.delete("/sheets/:id/participants/:pid/invite", async (c) => {
  const found = await invitable(c);
  if (found instanceof Response) return found;
  const now = Date.now();
  await c.env.DB.prepare(`UPDATE invites SET cancelled_at = ?1 WHERE participant_id = ?2 AND ${OPEN.replace("?", "?1")}`)
    .bind(now, found.participant)
    .run();
  return c.body(null, 204);
});

type OpenRow = InviteRow & { sheet_name: string; owner_id: string; owner_name: string; participant_name: string };

/** The invite with its sheet while it still works, otherwise null. */
async function usableInvite(db: D1Database, token: string, now: number): Promise<OpenRow | null> {
  if (!isToken(token)) return null;
  return db
    .prepare(
      `SELECT i.*, s.name AS sheet_name, s.owner_id, u.display_name AS owner_name, p.name AS participant_name
         FROM invites i JOIN sheets s ON s.id = i.sheet_id JOIN users u ON u.id = s.owner_id
         JOIN participants p ON p.id = i.participant_id
        WHERE i.token = ? AND i.${OPEN.replaceAll(" AND ", " AND i.")}`,
    )
    .bind(token, now)
    .first<OpenRow>();
}

invites.use("/invites/*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
});

/** The claim page's data. Works signed out, showing only the sheet and who sent the invite. */
invites.get("/invites/:token", async (c) => {
  const db = c.env.DB;
  const invite = await usableInvite(db, c.req.param("token"), Date.now());
  if (!invite) return notFound(c);
  const user = await getSessionUser(c);
  if (!user) {
    const body: InviteView = { state: "signed_out", sheetName: invite.sheet_name, ownerName: invite.owner_name };
    return c.json(body);
  }
  if (user.id === invite.owner_id) {
    const body: InviteView = { state: "own", sheetId: invite.sheet_id, participantName: invite.participant_name };
    return c.json(body);
  }
  // Spec 022: a friend invite opens only for the friend it is addressed to.
  const friend = !!invite.to_user;
  if (friend && invite.to_user !== user.id) return notFound(c);
  const [inSheet, spots, rows] = await Promise.all([
    db.prepare("SELECT 1 AS x FROM participants WHERE sheet_id = ? AND user_id = ?").bind(invite.sheet_id, user.id).first(),
    db
      .prepare(
        `SELECT p.id, p.name, ${EXPENSES} AS expense_count FROM participants p
          WHERE p.sheet_id = ? AND p.user_id IS NULL AND p.removed_at IS NULL ORDER BY ${sheetOrder("p")}`,
      )
      .bind(invite.sheet_id)
      .all<{ id: string; name: string; expense_count: number }>(),
    participantBalances(db, "s.id = ?", [invite.sheet_id]),
  ]);
  if (inSheet) {
    const body: InviteView = { state: "member", sheetId: invite.sheet_id };
    return c.json(body);
  }
  const balance = new Map(rows.map((r) => [r.id, balanceOf(r)]));
  // The invited spot comes first.
  const ordered = friend
    ? spots.results.filter((s) => s.id === invite.participant_id)
    : [...spots.results].sort((a, b) => Number(b.id === invite.participant_id) - Number(a.id === invite.participant_id));
  const body: InviteView = {
    state: "open",
    kind: friend ? "friend" : "link",
    sheetName: invite.sheet_name,
    ownerName: invite.owner_name,
    role: invite.role,
    invited: invite.participant_id,
    spots: ordered.map((s) => ({ id: s.id, name: s.name, expenseCount: s.expense_count, balance: balance.get(s.id) ?? 0 })),
  };
  return c.json(body);
});

/** Links the picked name-only participant to the signed-in user with the invite's role. */
invites.post("/invites/:token/claim", async (c) => {
  const db = c.env.DB;
  const now = Date.now();
  const token = c.req.param("token");
  const invite = await usableInvite(db, token, now);
  if (!invite) return notFound(c);
  const { participantId } = await readJson(c);
  if (typeof participantId !== "string") return c.json({ error: "bad_request" }, 400);
  const userId = c.var.user.id;
  // Spec 022: only the friend it is addressed to claims a friend invite, and only its own spot.
  if (invite.to_user && invite.to_user !== userId) return notFound(c);
  if (invite.to_user && participantId !== invite.participant_id) return c.json({ error: "taken" }, 409);
  // Spec 010: the owner hears of it once the spot is really this user's.
  const told = joinedNotices(await sheetPeople(db, invite.sheet_id), invite.sheet_id, participantId, invite.role);
  // Every condition sits in the UPDATE, so two people claiming at once cannot both win.
  let results: D1Result[];
  try {
    results = await db.batch([
      db
        .prepare(
          `UPDATE participants SET user_id = ?1, role = ?2
            WHERE id = ?3 AND sheet_id = ?4 AND user_id IS NULL AND removed_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM participants o WHERE o.sheet_id = ?4 AND o.user_id = ?1)
              AND NOT EXISTS (SELECT 1 FROM sheets s WHERE s.id = ?4 AND s.owner_id = ?1)
              AND EXISTS (SELECT 1 FROM invites i WHERE i.token = ?5 AND i.used_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > ?6
                            AND (i.to_user IS NULL OR (i.to_user = ?1 AND i.participant_id = ?3)))`,
        )
        .bind(userId, invite.role, participantId, invite.sheet_id, token, now),
      // The invite is used up, and any other open invite for the claimed spot closes with it.
      db
        .prepare(
          `UPDATE invites SET used_at = ?1, used_by = ?2
            WHERE (token = ?3 OR participant_id = ?4) AND used_at IS NULL AND cancelled_at IS NULL
              AND EXISTS (SELECT 1 FROM participants p WHERE p.id = ?4 AND p.user_id = ?2)`,
        )
        .bind(now, userId, token, participantId),
      touchSheet(db, invite.sheet_id, now),
      ...noticeWrites(db, told, now, {
        sql: "EXISTS (SELECT 1 FROM participants WHERE id = ? AND user_id = ?)",
        binds: [participantId, userId],
      }),
    ]);
  } catch {
    return c.json({ error: "taken" }, 409);
  }
  if ((results[0]?.meta.changes ?? 0) === 0) return c.json({ error: "taken" }, 409);
  pushLater(c, told);
  return c.json({ sheetId: invite.sheet_id });
});

/** Spec 022: "Từ chối" closes a friend invite; nobody is told, and the spot stays name-only. */
invites.post("/invites/:token/decline", async (c) => {
  const token = c.req.param("token");
  if (!isToken(token)) return notFound(c);
  const now = Date.now();
  const res = await c.env.DB.prepare(
    `UPDATE invites SET declined_at = ?1, cancelled_at = ?1 WHERE token = ?2 AND to_user = ?3 AND ${OPEN.replace("?", "?1")}`,
  )
    .bind(now, token, c.var.user.id)
    .run();
  return res.meta.changes ? c.body(null, 204) : notFound(c);
});

/** "Rời sổ": a member who is not the owner unlinks their participant. */
invites.post("/sheets/:id/leave", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  if (sheet.role === "owner") return c.json({ error: "owner" }, 409);
  const db = c.env.DB;
  await db.batch([db.prepare(UNLINK).bind(sheet.me), touchSheet(db, sheet.id, Date.now())]);
  return c.body(null, 204);
});
