// Spec 010: writing notifications next to the action that causes them, and pushing them afterwards.
import { buildPushHTTPRequest } from "@pushforge/builder";
import type { AppContext, Bindings } from "../env";
import { NOTICE_KEEP_MS, noticeHref, type NoticeKind, type PushPayload } from "../shared/notifications";

export type NewNotice = {
  /** Made with the notice, so the push names the stored row. */
  id: string;
  userId: string;
  kind: NoticeKind;
  /** Null for notifications about friends (spec 019). */
  sheetId: string | null;
  /** The expense, payment or claim, or the participant who joined; pushes about it replace each other. */
  targetId: string;
  title: string;
  sub: string;
};

export function notice(kind: NoticeKind, userId: string, sheetId: string | null, targetId: string, title: string, sub: string): NewNotice {
  return { id: crypto.randomUUID(), userId, kind, sheetId, targetId, title, sub };
}

/** A sheet's name and its active participants, for naming people in notifications. */
export type SheetPeople = {
  name: string;
  people: { id: string; name: string; user_id: string | null; role: string | null }[];
};

export async function sheetPeople(db: D1Database, sheetId: string): Promise<SheetPeople> {
  const [sheet, { results }] = await Promise.all([
    db.prepare("SELECT name FROM sheets WHERE id = ?").bind(sheetId).first<string>("name"),
    db
      .prepare("SELECT id, name, user_id, role FROM participants WHERE sheet_id = ? AND removed_at IS NULL")
      .bind(sheetId)
      .all<SheetPeople["people"][number]>(),
  ]);
  return { name: sheet ?? "", people: results };
}

/**
 * The statements that store `notices`, for the batch of the action that causes them. With `guard`
 * (a SQL condition using plain `?` and its values), they are stored only when it holds after the
 * statements before them, i.e. when the action went through. Each receiver's notifications older
 * than 90 days go at the same time.
 */
export function noticeWrites(
  db: D1Database,
  notices: readonly NewNotice[],
  now: number,
  guard?: { sql: string; binds: (string | number)[] },
): D1PreparedStatement[] {
  const where = guard ? ` WHERE ${guard.sql}` : "";
  const inserts = notices.map((n) =>
    db
      .prepare(
        `INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?${where}`,
      )
      .bind(n.id, n.userId, n.kind, n.sheetId, n.targetId, n.title, n.sub, now, ...(guard?.binds ?? [])),
  );
  const users = [...new Set(notices.map((n) => n.userId))];
  const cleanup = users.map((u) =>
    db.prepare("DELETE FROM notifications WHERE user_id = ? AND created_at < ?").bind(u, now - NOTICE_KEEP_MS),
  );
  return [...inserts, ...cleanup];
}

/**
 * Pushes `notices` to their receivers' devices after the response has gone. Callers push only once
 * their batch went through, so every notice here is stored. Failures are ignored: the notification is
 * in the list anyway; a subscription the push service no longer knows is deleted.
 */
export function pushLater(c: AppContext, notices: readonly NewNotice[]): void {
  pushAfter(c.executionCtx, c.env, new URL(c.req.url).origin, notices);
}

/**
 * The same for work without a request (the daily run of spec 020): `origin` is the app's address,
 * the contact the push services see; without it nothing is pushed.
 */
export function pushAfter(
  ctx: Pick<ExecutionContext, "waitUntil">,
  env: Bindings,
  origin: string | undefined,
  notices: readonly NewNotice[],
): void {
  if (notices.length === 0 || !env.VAPID_PRIVATE_KEY || !origin) return;
  ctx.waitUntil(sendPushes(env.DB, env.VAPID_PRIVATE_KEY, origin, notices).catch(() => {}));
}

async function sendPushes(db: D1Database, privateJWK: string, origin: string, notices: readonly NewNotice[]): Promise<void> {
  const users = [...new Set(notices.map((n) => n.userId))];
  const { results: subs } = await db
    .prepare(`SELECT endpoint, user_id, p256dh, auth FROM push_subscriptions WHERE user_id IN (${users.map(() => "?").join(", ")})`)
    .bind(...users)
    .all<{ endpoint: string; user_id: string; p256dh: string; auth: string }>();
  const sends = notices.flatMap((n) => subs.filter((s) => s.user_id === n.userId).map((s) => ({ n, s })));
  await Promise.all(
    sends.map(async ({ n, s }) => {
      const payload: PushPayload = { id: n.id, title: n.title, body: n.sub, tag: n.targetId, url: noticeHref(n) };
      try {
        const req = await buildPushHTTPRequest({
          privateJWK,
          subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          message: { payload, adminContact: origin, options: { ttl: 24 * 60 * 60, topic: topicOf(n.targetId) } },
        });
        const res = await fetch(req.endpoint, { method: "POST", headers: req.headers, body: req.body });
        if (res.status === 404 || res.status === 410) {
          await db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(s.endpoint).run();
        }
      } catch {
        // A push that fails is dropped; the notification is in the list.
      }
    }),
  );
}

/** Push topics are at most 32 URL-safe characters; a waiting push with the same topic is replaced. */
function topicOf(id: string): string {
  return id.replace(/[^A-Za-z0-9]/g, "").slice(-32);
}
