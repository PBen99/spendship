import { Hono } from "hono";
import type { AppEnv } from "../env";
import { badMonth, readJson } from "../lib/json";
import { str, type FieldErrors } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { isMonth, monthRange, prevMonth } from "../shared/dates";
import { checkCurrency, checkSheetName } from "../shared/expense";
import { MAX_PARTICIPANTS, MAX_PARTICIPANTS_MESSAGE, checkParticipantName, sameName } from "../shared/participants";
import { friendSpotName } from "../shared/invites";
import { friendInviteWrites, invitableFriend, type FriendRow } from "../lib/friend-invites";
import { pushLater, type NewNotice } from "../lib/notify";
import { AVATAR_MAX_BYTES, imageType } from "./profile";
import type { Counts, Currency, Totals } from "../shared/money";
import type { MonthSummary, Sheet, Summary } from "../shared/types";
import { IN_SHEET, MEMBERS_SQL, PICTURE_VERSION_SQL, sheetFor, type SheetAccess } from "./access";
export { ownerParticipant } from "./access";
import { EVEN, participantBalances, sheetBalanceSummary, type SheetBalance } from "./balance-queries";

type SheetRow = Omit<SheetAccess, "me">;

export const sheets = new Hono<AppEnv>();

sheets.use("/sheets", requireUser);
sheets.use("/sheets/*", requireUser);
sheets.use("/summary", requireUser);

/** Marks the sheet as changed now; for use inside batches with the expense writes. */
export function touchSheet(db: D1Database, sheetId: string, now: number): D1PreparedStatement {
  return db.prepare("UPDATE sheets SET activity_at = ? WHERE id = ?").bind(now, sheetId);
}

/** Ready totals per sheet for one month, for the sheets selected by `sheetWhere` (on table `s`). */
async function readyTotals(
  db: D1Database,
  sheetWhere: string,
  binds: string[],
  month: string,
): Promise<Map<string, Totals>> {
  const { results } = await db
    .prepare(
      `SELECT e.sheet_id AS sheet_id, e.currency AS currency, SUM(e.amount) AS total
         FROM expenses e JOIN sheets s ON s.id = e.sheet_id
        WHERE ${sheetWhere} AND e.status = 'ready' AND e.spent_on >= ? AND e.spent_on < ?
        GROUP BY e.sheet_id, e.currency`,
    )
    .bind(...binds, ...monthRange(month))
    .all<{ sheet_id: string; currency: Currency; total: number }>();
  const map = new Map<string, Totals>();
  for (const r of results) map.set(r.sheet_id, { ...map.get(r.sheet_id), [r.currency]: r.total });
  return map;
}

/**
 * The user's own part of Ready totals and counts per currency across every sheet they are in, for one
 * month. Their participant is the one linked to their account, so this also scopes to their sheets.
 */
async function monthSummary(db: D1Database, userId: string, month: string): Promise<MonthSummary> {
  const { results } = await db
    .prepare(
      `SELECT e.currency AS currency, SUM(my.amount) AS total, COUNT(*) AS n
         FROM expenses e
         JOIN expense_shares my ON my.expense_id = e.id
         JOIN participants mp ON mp.id = my.participant_id AND mp.user_id = ?
        WHERE e.status = 'ready' AND my.amount > 0 AND e.spent_on >= ? AND e.spent_on < ?
        GROUP BY e.currency`,
    )
    .bind(userId, ...monthRange(month))
    .all<{ currency: Currency; total: number; n: number }>();
  const totals: Totals = {};
  const counts: Counts = {};
  for (const r of results) {
    totals[r.currency] = r.total;
    counts[r.currency] = r.n;
  }
  return { totals, counts };
}

function toSheet(row: SheetRow, totals: Totals = {}, balance: SheetBalance = EVEN): Sheet {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    activityAt: row.activity_at,
    members: row.members,
    totals,
    myBalance: balance.myBalance,
    settled: balance.settled,
    role: row.role,
    ownerName: row.owner_name,
    pictureUrl: row.picture_version === null ? null : pictureUrl(row.id, row.picture_version),
  };
}

/** Where a sheet's picture is served (spec 025); the version changes with every upload. */
export function pictureUrl(sheetId: string, version: number): string {
  return `/api/sheets/${encodeURIComponent(sheetId)}/picture/${version}`;
}

/** The user's balance and whether the sheet is settled, for one sheet. */
async function oneSheetBalance(db: D1Database, sheetId: string, userId: string): Promise<SheetBalance> {
  return sheetBalanceSummary(await participantBalances(db, "s.id = ?", [sheetId]), userId).get(sheetId) ?? EVEN;
}

sheets.get("/sheets", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);
  const me = c.var.user.id;
  const [{ results }, totals, rows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT s.*, ${MEMBERS_SQL}, ${PICTURE_VERSION_SQL}, u.display_name AS owner_name,
              CASE WHEN s.owner_id = ?1 THEN 'owner'
                   ELSE (SELECT rp.role FROM participants rp WHERE rp.sheet_id = s.id AND rp.user_id = ?1) END AS role
         FROM sheets s JOIN users u ON u.id = s.owner_id
        WHERE ${IN_SHEET.replaceAll("?", "?1")} ORDER BY s.activity_at DESC, s.created_at DESC`,
    )
      .bind(me)
      .all<SheetRow>(),
    readyTotals(c.env.DB, IN_SHEET, [me, me], month),
    participantBalances(c.env.DB, IN_SHEET, [me, me]),
  ]);
  const balances = sheetBalanceSummary(rows, me);
  return c.json({ sheets: results.map((r) => toSheet(r, totals.get(r.id), balances.get(r.id))) });
});

sheets.get("/summary", async (c) => {
  const month = c.req.query("month");
  if (!isMonth(month)) return badMonth(c);
  const owner = c.var.user.id;
  const [current, previous] = await Promise.all([
    monthSummary(c.env.DB, owner, month),
    monthSummary(c.env.DB, owner, prevMonth(month)),
  ]);
  const body: Summary = { month: current, previous };
  return c.json(body);
});

sheets.post("/sheets", async (c) => {
  const body = await readJson(c);
  const name = str(body.name).trim();
  const errors: FieldErrors = {};
  const nameError = checkSheetName(name);
  if (nameError) errors.name = nameError;
  const currencyError = checkCurrency(body.currency);
  if (currencyError) errors.currency = currencyError;

  const owner = c.var.user;
  const names = Array.isArray(body.participants) ? body.participants.map((n) => str(n).trim()) : [];
  const accepted: string[] = [];
  for (const n of names) {
    const problem = checkParticipantName(n, [owner.display_name, ...accepted], 1 + accepted.length);
    if (problem) {
      errors.participants = problem;
      break;
    }
    accepted.push(n);
  }

  // Spec 022: friends to invite, each into one of the names above or into a new spot of their own.
  const invites: { friend: FriendRow; spot: string }[] = [];
  const wanted = (Array.isArray(body.invite) ? body.invite : []).map((item) => (item ?? {}) as { userId?: unknown; participant?: unknown });
  if (!errors.participants) {
    const friends = await Promise.all(wanted.map((ask) => invitableFriend(c.env.DB, owner.id, ask.userId)));
    for (const [i, ask] of wanted.entries()) {
      const friend = friends[i];
      if (!friend) {
        errors.invite = "Người này không còn là bạn bè của bạn.";
        break;
      }
      if (invites.some((x) => x.friend.id === friend.id)) continue;
      let spot: string | null;
      if (typeof ask.participant === "string") {
        spot = accepted.find((n) => sameName(n, ask.participant as string)) ?? null;
        if (!spot || invites.some((x) => x.spot === spot)) {
          errors.invite = `${friend.display_name} đã có trong sổ.`;
          break;
        }
      } else {
        if (1 + accepted.length >= MAX_PARTICIPANTS) {
          errors.invite = MAX_PARTICIPANTS_MESSAGE;
          break;
        }
        spot = friendSpotName(friend.display_name, friend.username, [owner.display_name, ...accepted]);
        if (!spot) {
          errors.invite = `${friend.display_name} đã có trong sổ.`;
          break;
        }
        accepted.push(spot);
      }
      invites.push({ friend, spot });
    }
  }
  if (Object.keys(errors).length > 0) return c.json({ errors }, 400);

  const now = Date.now();
  const row: SheetRow = {
    id: crypto.randomUUID(),
    owner_id: c.var.user.id,
    owner_name: owner.display_name,
    name,
    currency: "VND",
    created_at: now,
    activity_at: now,
    members: 1 + accepted.length,
    picture_version: null,
    role: "owner",
  };
  const addParticipant = c.env.DB.prepare(
    "INSERT INTO participants (id, sheet_id, name, user_id, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const ids = new Map(accepted.map((n) => [n, crypto.randomUUID()]));
  const told: NewNotice[] = [];
  const inviteWrites = invites.flatMap(({ friend, spot }) => {
    const writes = friendInviteWrites(c.env.DB, {
      sheetId: row.id,
      sheetName: name,
      ownerName: owner.display_name,
      participantId: ids.get(spot)!,
      friendId: friend.id,
      role: "editor",
      now,
    });
    told.push(...writes.notices);
    return writes.statements;
  });
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(row.id, row.owner_id, row.name, row.currency, row.created_at, row.activity_at),
    addParticipant.bind(crypto.randomUUID(), row.id, owner.display_name, owner.id, "owner", now),
    ...accepted.map((n) => addParticipant.bind(ids.get(n)!, row.id, n, null, null, now)),
    ...inviteWrites,
  ]);
  pushLater(c, told);
  return c.json({ sheet: toSheet(row) }, 201);
});

sheets.get("/sheets/:id", async (c) => {
  const month = c.req.query("month");
  if (month !== undefined && !isMonth(month)) return badMonth(c);
  const row = await sheetFor(c, c.req.param("id"), "read");
  if (row instanceof Response) return row;
  const [totals, balance] = await Promise.all([
    month ? readyTotals(c.env.DB, "s.id = ?", [row.id], month) : undefined,
    oneSheetBalance(c.env.DB, row.id, c.var.user.id),
  ]);
  return c.json({ sheet: toSheet(row, totals?.get(row.id), balance) });
});

sheets.patch("/sheets/:id", async (c) => {
  const monthParam = c.req.query("month");
  if (monthParam !== undefined && !isMonth(monthParam)) return badMonth(c);
  const row = await sheetFor(c, c.req.param("id"), "owner");
  if (row instanceof Response) return row;

  const body = await readJson(c);
  const errors: FieldErrors = {};
  let name = row.name;
  if ("name" in body) {
    name = str(body.name).trim();
    const nameError = checkSheetName(name);
    if (nameError) errors.name = nameError;
  }
  const currencyError = checkCurrency(body.currency);
  if (currencyError) errors.currency = currencyError;
  if (Object.keys(errors).length > 0) return c.json({ errors }, 400);

  const now = Date.now();
  await c.env.DB.prepare("UPDATE sheets SET name = ?, currency = ?, activity_at = ? WHERE id = ?")
    .bind(name, row.currency, now, row.id)
    .run();
  const updated: SheetRow = { ...row, name, activity_at: now };
  const [totals, balance] = await Promise.all([
    monthParam ? readyTotals(c.env.DB, "s.id = ?", [row.id], monthParam) : undefined,
    oneSheetBalance(c.env.DB, row.id, c.var.user.id),
  ]);
  return c.json({ sheet: toSheet(updated, totals?.get(row.id), balance) });
});

/** Spec 015: the owner deletes a sheet; expenses, history, shares, participants and payments go by cascade. */
sheets.delete("/sheets/:id", async (c) => {
  const row = await sheetFor(c, c.req.param("id"), "owner");
  if (row instanceof Response) return row;
  await c.env.DB.prepare("DELETE FROM sheets WHERE id = ? AND owner_id = ?").bind(row.id, c.var.user.id).run();
  return c.body(null, 204);
});

/** Spec 025: the owner sets the sheet's picture; checked like a profile picture (spec 018). */
sheets.put("/sheets/:id/picture", async (c) => {
  const row = await sheetFor(c, c.req.param("id"), "owner");
  if (row instanceof Response) return row;
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > AVATAR_MAX_BYTES) return c.json({ error: "too_large" }, 413);
  const body = await c.req.arrayBuffer();
  if (body.byteLength > AVATAR_MAX_BYTES) return c.json({ error: "too_large" }, 413);
  const type = imageType(new Uint8Array(body));
  if (!type) return c.json({ error: "not_an_image" }, 415);
  // A new version on every upload, so the old picture's cached URL is never reused.
  const version = Math.max(Date.now(), (row.picture_version ?? 0) + 1);
  await c.env.DB.prepare(
    `INSERT INTO sheet_pictures (sheet_id, type, version, data) VALUES (?, ?, ?, ?)
     ON CONFLICT (sheet_id) DO UPDATE SET type = excluded.type, version = excluded.version, data = excluded.data`,
  )
    .bind(row.id, type, version, body)
    .run();
  return c.json({ pictureUrl: pictureUrl(row.id, version) });
});

sheets.delete("/sheets/:id/picture", async (c) => {
  const row = await sheetFor(c, c.req.param("id"), "owner");
  if (row instanceof Response) return row;
  await c.env.DB.prepare("DELETE FROM sheet_pictures WHERE sheet_id = ?").bind(row.id).run();
  return c.body(null, 204);
});

/** Any member sees the picture; the versioned URL is cached for good. */
sheets.get("/sheets/:id/picture/:version", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const row = await c.env.DB.prepare("SELECT type, data FROM sheet_pictures WHERE sheet_id = ? AND version = ?")
    .bind(sheet.id, Number(c.req.param("version")))
    .first<{ type: string; data: ArrayBuffer | ArrayLike<number> }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  // D1 returns a BLOB as an array of bytes; the test database as a typed array.
  return c.body(new Uint8Array(row.data as ArrayLike<number>), 200, {
    "content-type": row.type,
    "cache-control": "private, max-age=31536000, immutable",
  });
});
