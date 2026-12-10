// Spec 019: friend requests, friends, blocks, search and suggestions.
import { Hono } from "hono";
import { AVATAR_VERSION_SQL, avatarUrl, type AppContext, type AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { closeFriendInvites } from "../lib/friend-invites";
import { notice, noticeWrites, pushLater } from "../lib/notify";
import { requireUser } from "../middleware/require-user";
import { vietnamDayStart } from "../shared/dates";
import {
  FRIEND_REQUESTS_PER_DAY,
  SEARCH_LIMIT,
  SEARCH_MIN,
  SUGGESTION_LIMIT,
  searchKey,
  searchText,
  sharedLine,
  type DatedPerson,
  type FriendsList,
  type Person,
  type RelationState,
  type SheetInvite,
} from "../shared/friends";

type PersonRow = { id: string; display_name: string; username: string; avatar_version: number | null; state: RelationState };
type DatedRow = PersonRow & { at: number };

// Every query below binds the signed-in user as ?1.
const IS_FRIEND = "EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?1 AND f.user_b = u.id) OR (f.user_b = ?1 AND f.user_a = u.id))";
const SENT = "EXISTS (SELECT 1 FROM friend_requests r WHERE r.from_user = ?1 AND r.to_user = u.id)";
const RECEIVED = "EXISTS (SELECT 1 FROM friend_requests r WHERE r.from_user = u.id AND r.to_user = ?1)";

/** The person columns, with `state` given when the query already knows it, else worked out per row. */
const columns = (state?: RelationState) =>
  `u.id, u.display_name, u.username, ${AVATAR_VERSION_SQL}, ${
    state ? `'${state}'` : `CASE WHEN ${IS_FRIEND} THEN 'friends' WHEN ${SENT} THEN 'sent' WHEN ${RECEIVED} THEN 'received' ELSE 'none' END`
  } AS state`;

/** Not the user, and no block either way. */
const REACHABLE = `u.id <> ?1
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ?1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = ?1))`;

/** Reachable, not a friend, no request either way, not hidden with "Ẩn". */
const SUGGESTIBLE = `${REACHABLE} AND NOT ${IS_FRIEND} AND NOT ${SENT} AND NOT ${RECEIVED}
  AND NOT EXISTS (SELECT 1 FROM friend_hidden h WHERE h.user_id = ?1 AND h.hidden_user_id = u.id)`;

function toPerson(r: PersonRow, shared?: Map<string, string[]>): Person {
  const p: Person = {
    userId: r.id,
    displayName: r.display_name,
    username: r.username,
    avatarUrl: r.avatar_version ? avatarUrl(r.id, r.avatar_version) : null,
    state: r.state,
  };
  const line = sharedLine(shared?.get(r.id) ?? []);
  if (line) p.shared = line;
  return p;
}

/**
 * The names of the sheets each other user shares with `me`, both still active in it; with `only`,
 * just for those users (bound as one JSON array, so any number fits D1's parameter limit).
 */
async function sharedSheets(db: D1Database, me: string, only?: readonly string[]): Promise<Map<string, string[]>> {
  if (only?.length === 0) return new Map();
  const { results } = await db
    .prepare(
      `SELECT DISTINCT p2.user_id AS uid, s.name FROM participants p1
         JOIN participants p2 ON p2.sheet_id = p1.sheet_id AND p2.user_id IS NOT NULL AND p2.user_id <> ?1 AND p2.removed_at IS NULL
         JOIN sheets s ON s.id = p1.sheet_id
        WHERE p1.user_id = ?1 AND p1.removed_at IS NULL
          ${only ? "AND p2.user_id IN (SELECT value FROM json_each(?2))" : ""}
        ORDER BY s.activity_at DESC`,
    )
    .bind(me, ...(only ? [JSON.stringify(only)] : []))
    .all<{ uid: string; name: string }>();
  const map = new Map<string, string[]>();
  for (const r of results) map.set(r.uid, [...(map.get(r.uid) ?? []), r.name]);
  return map;
}

const withShared = async (db: D1Database, me: string, rows: PersonRow[]) => {
  const shared = await sharedSheets(db, me, rows.map((r) => r.id));
  return rows.map((r) => toPerson(r, shared));
};

/** The other user, or null when they do not exist, are the user, or a block stands either way. */
function reachable(db: D1Database, me: string, id: string) {
  return db.prepare(`SELECT ${columns()} FROM users u WHERE u.id = ?2 AND ${REACHABLE}`).bind(me, id).first<PersonRow>();
}

const userExists = async (db: D1Database, id: string) => !!(await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(id).first());

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const gone = (c: AppContext) => c.json({ error: "gone" }, 409);

/** The body's `userId`, or the 400 answer when it is missing or the user themself. */
async function otherId(c: AppContext): Promise<string | Response> {
  const { userId } = await readJson(c);
  if (typeof userId !== "string" || !userId || userId.length > 100) return c.json({ error: "user" }, 400);
  return userId === c.var.user.id ? c.json({ error: "self" }, 400) : userId;
}

export const friends = new Hono<AppEnv>();

for (const path of ["/friends", "/friends/*", "/blocks", "/blocks/*", "/users/search"]) friends.use(path, requireUser);

/** Requests to or from the user, newest first; their state is known from the direction. */
function requests(db: D1Database, me: string, direction: "received" | "sent") {
  const [mine, theirs] = direction === "received" ? ["to_user", "from_user"] : ["from_user", "to_user"];
  return db
    .prepare(`SELECT ${columns(direction)}, r.created_at AS at FROM friend_requests r JOIN users u ON u.id = r.${theirs} WHERE r.${mine} = ?1 ORDER BY r.created_at DESC`)
    .bind(me)
    .all<DatedRow>();
}

/** Spec 022: open friend invites to the user, newest first; bind the user and now. */
const SHEET_INVITES = `FROM invites i JOIN sheets s ON s.id = i.sheet_id
  WHERE i.to_user = ?1 AND i.used_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > ?2`;

friends.get("/friends", async (c) => {
  const db = c.env.DB;
  const me = c.var.user.id;
  const [list, received, sent, blocked, invited] = await Promise.all([
    db
      .prepare(
        `SELECT ${columns("friends")} FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END
          WHERE f.user_a = ?1 OR f.user_b = ?1 ORDER BY u.display_name COLLATE NOCASE, u.username`,
      )
      .bind(me)
      .all<PersonRow>(),
    requests(db, me, "received"),
    requests(db, me, "sent"),
    db.prepare("SELECT COUNT(*) AS n FROM blocks WHERE blocker = ?").bind(me).first<number>("n"),
    db
      .prepare(
        `SELECT i.token, i.participant_id, s.name AS sheet_name, u.display_name AS owner_name, i.role, i.created_at AS at
           ${SHEET_INVITES.replace("JOIN sheets s ON s.id = i.sheet_id", "JOIN sheets s ON s.id = i.sheet_id JOIN users u ON u.id = s.owner_id")}
          ORDER BY i.created_at DESC`,
      )
      .bind(me, Date.now())
      .all<{ token: string; participant_id: string; sheet_name: string; owner_name: string; role: SheetInvite["role"]; at: number }>(),
  ]);
  // Received requests and friends carry the shared-sheet line; friends also the count (spec 022).
  const shared = await sharedSheets(db, me, [...received.results, ...list.results].map((r) => r.id));
  const body: FriendsList = {
    friends: list.results.map((r) => ({ ...toPerson(r, shared), sharedCount: shared.get(r.id)?.length ?? 0 })),
    received: received.results.map((r): DatedPerson => ({ ...toPerson(r, shared), at: r.at })),
    sent: sent.results.map((r): DatedPerson => ({ ...toPerson(r), at: r.at })),
    blocked: blocked ?? 0,
    sheetInvites: invited.results.map((r) => ({ token: r.token, participantId: r.participant_id, sheetName: r.sheet_name, ownerName: r.owner_name, role: r.role, at: r.at })),
  };
  return c.json(body);
});

/**
 * The navigation's count of received requests and, since spec 022, open invites into sheets: indexed
 * counts, cheap enough for every tab page.
 */
friends.get("/friends/requests/count", async (c) => {
  const n = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM friend_requests WHERE to_user = ?1) + (SELECT COUNT(*) ${SHEET_INVITES}) AS n`,
  )
    .bind(c.var.user.id, Date.now())
    .first<number>("n");
  return c.json({ received: n ?? 0 });
});

/** "Kết bạn": sends a request, or accepts the one the other user already sent. */
friends.post("/friends/requests", async (c) => {
  const db = c.env.DB;
  const me = c.var.user;
  const id = await otherId(c);
  if (id instanceof Response) return id;
  const now = Date.now();
  const dayStart = vietnamDayStart(now);
  const [other, today] = await Promise.all([
    reachable(db, me.id, id),
    db.prepare("SELECT COUNT(*) AS n FROM friend_request_sends WHERE user_id = ? AND created_at >= ?").bind(me.id, dayStart).first<number>("n"),
  ]);
  if (!other) return notFound(c);
  if (other.state === "friends" || other.state === "sent") return c.json({ state: other.state });
  if (other.state === "received") {
    await befriend(c, other.id);
    return c.json({ state: "friends" });
  }
  if ((today ?? 0) >= FRIEND_REQUESTS_PER_DAY) return c.json({ error: "limit" }, 429);

  const told = [notice("friend_request", other.id, null, me.id, `${me.display_name} muốn kết bạn với bạn`, `@${me.username}`)];
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO friend_requests (from_user, to_user, created_at) VALUES (?, ?, ?)").bind(me.id, other.id, now),
    db.prepare("INSERT INTO friend_request_sends (user_id, created_at) VALUES (?, ?)").bind(me.id, now),
    // Only today's sends are counted; older ones go.
    db.prepare("DELETE FROM friend_request_sends WHERE user_id = ? AND created_at < ?").bind(me.id, dayStart),
    ...noticeWrites(db, told, now),
  ]);
  pushLater(c, told);
  return c.json({ state: "sent" });
});

/** Makes the user and `from` friends, from the request `from` sent; the sender hears of it. */
async function befriend(c: AppContext, from: string): Promise<void> {
  const db = c.env.DB;
  const me = c.var.user;
  const now = Date.now();
  const [a, b] = pair(me.id, from);
  const told = [notice("friend_accepted", from, null, me.id, `${me.display_name} đã chấp nhận lời mời kết bạn`, `@${me.username}`)];
  await db.batch([
    db.prepare("DELETE FROM friend_requests WHERE (from_user = ?1 AND to_user = ?2) OR (from_user = ?2 AND to_user = ?1)").bind(me.id, from),
    db.prepare("INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)").bind(a, b, now),
    ...noticeWrites(db, told, now),
  ]);
  pushLater(c, told);
}

friends.post("/friends/requests/:userId/accept", async (c) => {
  const from = c.req.param("userId");
  const request = await c.env.DB.prepare("SELECT 1 FROM friend_requests WHERE from_user = ? AND to_user = ?").bind(from, c.var.user.id).first();
  if (!request) return gone(c);
  await befriend(c, from);
  return c.json({ state: "friends" });
});

/** "Từ chối": the sender is not told; the request just leaves their "Đã gửi". */
friends.post("/friends/requests/:userId/decline", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM friend_requests WHERE from_user = ? AND to_user = ?")
    .bind(c.req.param("userId"), c.var.user.id)
    .run();
  return res.meta.changes ? c.body(null, 204) : gone(c);
});

/** "Thu hồi": nobody is told, and the receiver's notification about it is marked read. */
friends.delete("/friends/requests/:userId", async (c) => {
  const db = c.env.DB;
  const me = c.var.user.id;
  const to = c.req.param("userId");
  const res = await db.prepare("DELETE FROM friend_requests WHERE from_user = ? AND to_user = ?").bind(me, to).run();
  if (!res.meta.changes) return gone(c);
  await db
    .prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND kind = 'friend_request' AND target_id = ? AND read_at IS NULL")
    .bind(Date.now(), to, me)
    .run();
  return c.body(null, 204);
});

/** "Hủy kết bạn": nobody is told; open invites into sheets between the two close (spec 022). */
friends.delete("/friends/:userId", async (c) => {
  const db = c.env.DB;
  const other = c.req.param("userId");
  const [a, b] = pair(c.var.user.id, other);
  await db.batch([
    db.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b),
    closeFriendInvites(db, c.var.user.id, other, Date.now()),
  ]);
  return c.body(null, 204);
});

/** "Ẩn": the suggestion never comes back (the person can still be found by search). */
friends.post("/friends/hidden", async (c) => {
  const id = await otherId(c);
  if (id instanceof Response) return id;
  if (!(await userExists(c.env.DB, id))) return notFound(c);
  await c.env.DB.prepare("INSERT OR IGNORE INTO friend_hidden (user_id, hidden_user_id) VALUES (?, ?)").bind(c.var.user.id, id).run();
  return c.body(null, 204);
});

friends.get("/blocks", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${columns("none")} FROM blocks b JOIN users u ON u.id = b.blocked WHERE b.blocker = ?1 ORDER BY b.created_at DESC`,
  )
    .bind(c.var.user.id)
    .all<PersonRow>();
  return c.json({ people: results.map((r) => toPerson(r)) });
});

/** "Chặn": ends the friendship and pending requests both ways; shared sheets are not touched. */
friends.post("/blocks", async (c) => {
  const db = c.env.DB;
  const me = c.var.user.id;
  const id = await otherId(c);
  if (id instanceof Response) return id;
  if (!(await userExists(db, id))) return notFound(c);
  const [a, b] = pair(me, id);
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO blocks (blocker, blocked, created_at) VALUES (?, ?, ?)").bind(me, id, Date.now()),
    db.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b),
    db.prepare("DELETE FROM friend_requests WHERE (from_user = ?1 AND to_user = ?2) OR (from_user = ?2 AND to_user = ?1)").bind(me, id),
    closeFriendInvites(db, me, id, Date.now()),
  ]);
  return c.body(null, 204);
});

/** "Bỏ chặn": lifts the block only; no friendship comes back. */
friends.delete("/blocks/:userId", async (c) => {
  await c.env.DB.prepare("DELETE FROM blocks WHERE blocker = ? AND blocked = ?").bind(c.var.user.id, c.req.param("userId")).run();
  return c.body(null, 204);
});

/** Public accounts by part of their name or username, and any findable account by its exact username. */
friends.get("/users/search", async (c) => {
  const text = searchText(c.req.query("q") ?? "");
  if ([...text].length < SEARCH_MIN) return c.json({ people: [] });
  const db = c.env.DB;
  const me = c.var.user.id;
  // The key holds only letters, digits and spaces, so it needs no LIKE escaping; text that folds to
  // nothing (punctuation only) matches no name.
  const key = searchKey(text);
  const { results } = await db
    .prepare(
      `SELECT ${columns()} FROM users u
        WHERE ${REACHABLE}
          AND ((u.visibility = 'public' AND ?2 <> '' AND COALESCE(u.search_key, u.username) LIKE '%' || ?2 || '%')
            OR (u.visibility IN ('public', 'unlisted') AND u.username = ?3))
        ORDER BY u.username = ?3 DESC, u.display_name COLLATE NOCASE, u.username
        LIMIT ${SEARCH_LIMIT}`,
    )
    .bind(me, key, text.toLowerCase())
    .all<PersonRow>();
  return c.json({ people: await withShared(db, me, results) });
});

/** People who share a sheet with the user (any mode) first, then random public accounts. */
friends.get("/friends/suggestions", async (c) => {
  const db = c.env.DB;
  const me = c.var.user.id;
  const shared = await sharedSheets(db, me);
  const mates = JSON.stringify([...shared.keys()]);
  const [{ results: known }, { results: random }] = await Promise.all([
    db
      .prepare(`SELECT ${columns()} FROM users u WHERE u.id IN (SELECT value FROM json_each(?2)) AND ${SUGGESTIBLE}`)
      .bind(me, mates)
      .all<PersonRow>(),
    db
      .prepare(
        `SELECT ${columns()} FROM users u
          WHERE u.visibility = 'public' AND ${SUGGESTIBLE} AND u.id NOT IN (SELECT value FROM json_each(?2))
          ORDER BY random() LIMIT ${SUGGESTION_LIMIT}`,
      )
      .bind(me, mates)
      .all<PersonRow>(),
  ]);
  // Most shared sheets first, then by name.
  known.sort((x, y) => (shared.get(y.id)?.length ?? 0) - (shared.get(x.id)?.length ?? 0) || x.display_name.localeCompare(y.display_name, "vi"));
  return c.json({ people: [...known, ...random].slice(0, SUGGESTION_LIMIT).map((r) => toPerson(r, shared)) });
});
