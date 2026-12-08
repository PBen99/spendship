// Spec 019: friend requests, friends, blocks, search and suggestions.
import { Hono } from "hono";
import { AVATAR_VERSION_SQL, avatarUrl, type AppContext, type AppEnv } from "../env";
import { readJson } from "../lib/json";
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
} from "../shared/friends";

type PersonRow = { id: string; display_name: string; username: string; avatar_version: number | null; state: RelationState; at?: number };

// Every query below binds the signed-in user as ?1.
const PERSON_COLUMNS = `u.id, u.display_name, u.username, ${AVATAR_VERSION_SQL},
  CASE
    WHEN EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?1 AND f.user_b = u.id) OR (f.user_b = ?1 AND f.user_a = u.id)) THEN 'friends'
    WHEN EXISTS (SELECT 1 FROM friend_requests r WHERE r.from_user = ?1 AND r.to_user = u.id) THEN 'sent'
    WHEN EXISTS (SELECT 1 FROM friend_requests r WHERE r.from_user = u.id AND r.to_user = ?1) THEN 'received'
    ELSE 'none'
  END AS state`;

/** Not the user, and no block either way. */
const REACHABLE = `u.id <> ?1
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ?1 AND b.blocked = u.id) OR (b.blocker = u.id AND b.blocked = ?1))`;

/** Reachable, not a friend, no request either way, not hidden with "Ẩn". */
const SUGGESTIBLE = `${REACHABLE}
  AND NOT EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?1 AND f.user_b = u.id) OR (f.user_b = ?1 AND f.user_a = u.id))
  AND NOT EXISTS (SELECT 1 FROM friend_requests r WHERE (r.from_user = ?1 AND r.to_user = u.id) OR (r.from_user = u.id AND r.to_user = ?1))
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

const dated = (r: PersonRow, shared: Map<string, string[]>): DatedPerson => ({ ...toPerson(r, shared), at: r.at ?? 0 });

/** The names of the sheets each other user shares with `me`, both still active in it. */
async function sharedSheets(db: D1Database, me: string): Promise<Map<string, string[]>> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT p2.user_id AS uid, s.name FROM participants p1
         JOIN participants p2 ON p2.sheet_id = p1.sheet_id AND p2.user_id IS NOT NULL AND p2.user_id <> ?1 AND p2.removed_at IS NULL
         JOIN sheets s ON s.id = p1.sheet_id
        WHERE p1.user_id = ?1 AND p1.removed_at IS NULL
        ORDER BY s.activity_at DESC`,
    )
    .bind(me)
    .all<{ uid: string; name: string }>();
  const map = new Map<string, string[]>();
  for (const r of results) map.set(r.uid, [...(map.get(r.uid) ?? []), r.name]);
  return map;
}

/** The other user, or null when they do not exist, are the user, or a block stands either way. */
function reachable(db: D1Database, me: string, id: string) {
  return db.prepare(`SELECT ${PERSON_COLUMNS} FROM users u WHERE u.id = ?2 AND ${REACHABLE}`).bind(me, id).first<PersonRow>();
}

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const notFound = (c: AppContext) => c.json({ error: "not_found" }, 404);
const gone = (c: AppContext) => c.json({ error: "gone" }, 409);

/** The `userId` of a JSON body, or null when it is missing or the user themself. */
async function otherId(c: AppContext): Promise<string | null | "self"> {
  const { userId } = await readJson(c);
  if (typeof userId !== "string" || !userId || userId.length > 100) return null;
  return userId === c.var.user.id ? "self" : userId;
}

export const friends = new Hono<AppEnv>();

friends.use("/friends", requireUser);
friends.use("/friends/*", requireUser);
friends.use("/blocks", requireUser);
friends.use("/blocks/*", requireUser);
friends.use("/users/search", requireUser);

friends.get("/friends", async (c) => {
  const db = c.env.DB;
  const me = c.var.user.id;
  const [shared, list, received, sent, blocked] = await Promise.all([
    sharedSheets(db, me),
    db
      .prepare(
        `SELECT ${PERSON_COLUMNS} FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END
          WHERE f.user_a = ?1 OR f.user_b = ?1 ORDER BY u.display_name COLLATE NOCASE, u.username`,
      )
      .bind(me)
      .all<PersonRow>(),
    db
      .prepare(`SELECT ${PERSON_COLUMNS}, r.created_at AS at FROM friend_requests r JOIN users u ON u.id = r.from_user WHERE r.to_user = ?1 ORDER BY r.created_at DESC`)
      .bind(me)
      .all<PersonRow>(),
    db
      .prepare(`SELECT ${PERSON_COLUMNS}, r.created_at AS at FROM friend_requests r JOIN users u ON u.id = r.to_user WHERE r.from_user = ?1 ORDER BY r.created_at DESC`)
      .bind(me)
      .all<PersonRow>(),
    db.prepare("SELECT COUNT(*) AS n FROM blocks WHERE blocker = ?").bind(me).first<number>("n"),
  ]);
  const body: FriendsList = {
    friends: list.results.map((r) => toPerson(r)),
    received: received.results.map((r) => dated(r, shared)),
    sent: sent.results.map((r) => dated(r, new Map())),
    blocked: blocked ?? 0,
  };
  return c.json(body);
});

/** "Kết bạn": sends a request, or accepts the one the other user already sent. */
friends.post("/friends/requests", async (c) => {
  const db = c.env.DB;
  const me = c.var.user;
  const id = await otherId(c);
  if (id === "self") return c.json({ error: "self" }, 400);
  if (!id) return c.json({ error: "user" }, 400);
  const other = await reachable(db, me.id, id);
  if (!other) return notFound(c);
  if (other.state === "friends" || other.state === "sent") return c.json({ state: other.state });
  if (other.state === "received") {
    await befriend(c, other.id);
    return c.json({ state: "friends" });
  }

  const now = Date.now();
  const today = await db
    .prepare("SELECT COUNT(*) AS n FROM friend_request_sends WHERE user_id = ? AND created_at >= ?")
    .bind(me.id, vietnamDayStart(now))
    .first<number>("n");
  if ((today ?? 0) >= FRIEND_REQUESTS_PER_DAY) return c.json({ error: "limit" }, 429);

  const told = [notice("friend_request", other.id, null, me.id, `${me.display_name} muốn kết bạn với bạn`, `@${me.username}`)];
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO friend_requests (from_user, to_user, created_at) VALUES (?, ?, ?)").bind(me.id, other.id, now),
    db.prepare("INSERT INTO friend_request_sends (user_id, created_at) VALUES (?, ?)").bind(me.id, now),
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
  const exists = await db.prepare("SELECT 1 FROM friend_requests WHERE from_user = ? AND to_user = ?").bind(me, to).first();
  if (!exists) return gone(c);
  await db.batch([
    db.prepare("DELETE FROM friend_requests WHERE from_user = ? AND to_user = ?").bind(me, to),
    db
      .prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND kind = 'friend_request' AND target_id = ? AND read_at IS NULL")
      .bind(Date.now(), to, me),
  ]);
  return c.body(null, 204);
});

/** "Hủy kết bạn": nobody is told. */
friends.delete("/friends/:userId", async (c) => {
  const [a, b] = pair(c.var.user.id, c.req.param("userId"));
  await c.env.DB.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b).run();
  return c.body(null, 204);
});

/** "Ẩn": the suggestion never comes back (the person can still be found by search). */
friends.post("/friends/hidden", async (c) => {
  const id = await otherId(c);
  if (id === "self") return c.json({ error: "self" }, 400);
  if (!id) return c.json({ error: "user" }, 400);
  const exists = await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ?").bind(id).first();
  if (!exists) return notFound(c);
  await c.env.DB.prepare("INSERT OR IGNORE INTO friend_hidden (user_id, hidden_user_id) VALUES (?, ?)").bind(c.var.user.id, id).run();
  return c.body(null, 204);
});

friends.get("/blocks", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.display_name, u.username, ${AVATAR_VERSION_SQL}, 'none' AS state
       FROM blocks b JOIN users u ON u.id = b.blocked WHERE b.blocker = ? ORDER BY b.created_at DESC`,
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
  if (id === "self") return c.json({ error: "self" }, 400);
  if (!id) return c.json({ error: "user" }, 400);
  const exists = await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(id).first();
  if (!exists) return notFound(c);
  const [a, b] = pair(me, id);
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO blocks (blocker, blocked, created_at) VALUES (?, ?, ?)").bind(me, id, Date.now()),
    db.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b),
    db.prepare("DELETE FROM friend_requests WHERE (from_user = ?1 AND to_user = ?2) OR (from_user = ?2 AND to_user = ?1)").bind(me, id),
  ]);
  return c.body(null, 204);
});

/** "Bỏ chặn": lifts the block only; no friendship comes back. */
friends.delete("/blocks/:userId", async (c) => {
  await c.env.DB.prepare("DELETE FROM blocks WHERE blocker = ? AND blocked = ?").bind(c.var.user.id, c.req.param("userId")).run();
  return c.body(null, 204);
});

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** Public accounts by part of their name or username, and any findable account by its exact username. */
friends.get("/users/search", async (c) => {
  const text = searchText(c.req.query("q") ?? "");
  if ([...text].length < SEARCH_MIN) return c.json({ people: [] });
  const me = c.var.user.id;
  const username = text.toLowerCase();
  const like = `%${escapeLike(searchKey(text))}%`;
  const [shared, { results }] = await Promise.all([
    sharedSheets(c.env.DB, me),
    c.env.DB.prepare(
      `SELECT ${PERSON_COLUMNS} FROM users u
        WHERE ${REACHABLE}
          AND ((u.visibility = 'public' AND COALESCE(u.search_key, u.username) LIKE ?2 ESCAPE '\\')
            OR (u.visibility IN ('public', 'unlisted') AND u.username = ?3))
        ORDER BY u.username = ?3 DESC, u.display_name COLLATE NOCASE, u.username
        LIMIT ${SEARCH_LIMIT}`,
    )
      .bind(me, like, username)
      .all<PersonRow>(),
  ]);
  return c.json({ people: results.map((r) => toPerson(r, shared)) });
});

/** People who share a sheet with the user (any mode) first, then random public accounts. */
friends.get("/friends/suggestions", async (c) => {
  const db = c.env.DB;
  const me = c.var.user.id;
  const shared = await sharedSheets(db, me);
  const mates = [...shared.keys()];
  const marks = mates.map(() => "?").join(", ");
  const known = mates.length
    ? (
        await db
          .prepare(`SELECT ${PERSON_COLUMNS} FROM users u WHERE u.id IN (${marks}) AND ${SUGGESTIBLE}`)
          .bind(me, ...mates)
          .all<PersonRow>()
      ).results
    : [];
  // Most shared sheets first, then by name.
  known.sort((x, y) => (shared.get(y.id)?.length ?? 0) - (shared.get(x.id)?.length ?? 0) || x.display_name.localeCompare(y.display_name, "vi"));
  const first = known.slice(0, SUGGESTION_LIMIT);
  const room = SUGGESTION_LIMIT - first.length;
  const random = room
    ? (
        await db
          .prepare(
            `SELECT ${PERSON_COLUMNS} FROM users u
              WHERE u.visibility = 'public' AND ${SUGGESTIBLE} ${mates.length ? `AND u.id NOT IN (${marks})` : ""}
              ORDER BY random() LIMIT ${room}`,
          )
          .bind(me, ...mates)
          .all<PersonRow>()
      ).results
    : [];
  return c.json({ people: [...first, ...random].map((r) => toPerson(r, shared)) });
});
