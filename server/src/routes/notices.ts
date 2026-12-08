// Spec 010: who is told about what, the notification list, and Web Push subscriptions.
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { readJson } from "../lib/json";
import { notice, type NewNotice, type SheetPeople } from "../lib/notify";
import { requireUser } from "../middleware/require-user";
import { formatMoney } from "../shared/money";
import { NOTICE_KEEP_MS, NOTICE_LIMIT, type Notice, type NoticeKind } from "../shared/notifications";

const nameOf = (p: SheetPeople, userId: string) => p.people.find((x) => x.user_id === userId)?.name ?? "";
const person = (p: SheetPeople, id: string) => p.people.find((x) => x.id === id);
const itemOf = (item: string | null) => item || "Không tên";

/**
 * `expense`: a new Ready expense, or a Draft that became Ready. Every member with a share in it or
 * who paid it hears of it, apart from whoever saved it.
 */
export function expenseNotices(
  p: SheetPeople,
  actor: string,
  sheetId: string,
  e: { id: string; item: string | null; paidBy: string | null; shares: readonly { participantId: string; amount: number }[] },
): NewNotice[] {
  const title = `${nameOf(p, actor)} đã thêm ${itemOf(e.item)}`;
  return p.people.flatMap((x) => {
    if (x.user_id === null || x.user_id === actor) return [];
    const share = e.shares.find((s) => s.participantId === x.id)?.amount ?? 0;
    if (share === 0 && x.id !== e.paidBy) return [];
    const sub = share > 0 ? `Phần của bạn ${formatMoney(share)} · ${p.name}` : `Bạn đã trả · ${p.name}`;
    return [notice("expense", x.user_id, sheetId, e.id, title, sub)];
  });
}

/** `claim`: "Tôi đã trả" from a member or the read-only link, to its receiver. */
export function claimNotices(p: SheetPeople, sheetId: string, claim: { id: string; from: string; to: string; amount: number }): NewNotice[] {
  const from = person(p, claim.from);
  const to = person(p, claim.to);
  if (!from || !to?.user_id) return [];
  const title = `${from.name} báo đã trả bạn ${formatMoney(claim.amount)}`;
  return [notice("claim", to.user_id, sheetId, claim.id, title, `Xác nhận để tất toán số dư · ${p.name}`)];
}

/** `payment`: the payer and the receiver hear of a payment someone else recorded. */
export function paymentNotices(
  p: SheetPeople,
  actor: string,
  sheetId: string,
  pay: { id: string; from: string; to: string; amount: number },
): NewNotice[] {
  const from = person(p, pay.from);
  const to = person(p, pay.to);
  if (!from || !to) return [];
  const money = formatMoney(pay.amount);
  const told: [typeof from, string][] = [
    [from, `Bạn đã trả ${to.name} ${money}`],
    [to, `${from.name} đã trả bạn ${money}`],
  ];
  return told.flatMap(([x, title]) =>
    x.user_id && x.user_id !== actor ? [notice("payment", x.user_id, sheetId, pay.id, title, `Thanh toán · ${p.name}`)] : [],
  );
}

/** `joined`: the owner hears that someone accepted an invite. */
export function joinedNotices(p: SheetPeople, sheetId: string, participantId: string, role: string): NewNotice[] {
  const owner = p.people.find((x) => x.role === "owner");
  const who = person(p, participantId);
  if (!owner?.user_id || !who) return [];
  const sub = `Vai trò: ${role === "editor" ? "Người chỉnh sửa" : "Người xem"}`;
  return [notice("joined", owner.user_id, sheetId, participantId, `${who.name} đã tham gia ${p.name}`, sub)];
}

/** `kept`: the person whose version was replaced by "Giữ bản của bạn" (spec 011). */
export function keptNotices(
  p: SheetPeople,
  actor: string,
  replaced: string | null,
  sheetId: string,
  e: { id: string; item: string | null; amount: number | null },
): NewNotice[] {
  if (!replaced || replaced === actor || !p.people.some((x) => x.user_id === replaced)) return [];
  const title = `${nameOf(p, actor)} đã giữ bản của mình cho ${itemOf(e.item)}`;
  return [notice("kept", replaced, sheetId, e.id, title, e.amount === null ? p.name : `${formatMoney(e.amount)} · ${p.name}`)];
}

type NoticeRow = {
  id: string;
  kind: NoticeKind;
  sheet_id: string | null;
  target_id: string;
  title: string;
  sub: string;
  created_at: number;
  read_at: number | null;
};

export const notices = new Hono<AppEnv>();

notices.use("/notifications", requireUser);
notices.use("/notifications/*", requireUser);
notices.use("/push/*", requireUser);

notices.get("/notifications", async (c) => {
  const db = c.env.DB;
  const userId = c.var.user.id;
  const since = Date.now() - NOTICE_KEEP_MS;
  const [{ results }, unread] = await Promise.all([
    db
      .prepare(
        `SELECT id, kind, sheet_id, target_id, title, sub, created_at, read_at FROM notifications
          WHERE user_id = ? AND created_at >= ? ORDER BY created_at DESC, rowid DESC LIMIT ${NOTICE_LIMIT}`,
      )
      .bind(userId, since)
      .all<NoticeRow>(),
    db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL AND created_at >= ?")
      .bind(userId, since)
      .first<number>("n"),
  ]);
  const items: Notice[] = results.map((r) => ({
    id: r.id,
    kind: r.kind,
    sheetId: r.sheet_id,
    targetId: r.target_id,
    title: r.title,
    sub: r.sub,
    createdAt: r.created_at,
    read: r.read_at !== null,
  }));
  return c.json({ items, unread: unread ?? 0 });
});

notices.post("/notifications/read", async (c) => {
  const body = await readJson(c);
  const db = c.env.DB;
  const userId = c.var.user.id;
  const now = Date.now();
  if (body.all === true) {
    await db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(now, userId).run();
    return c.body(null, 204);
  }
  const ids = body.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > NOTICE_LIMIT || !ids.every((x) => typeof x === "string")) {
    return c.json({ error: "ids" }, 400);
  }
  await db
    .prepare(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (${ids.map(() => "?").join(", ")})`)
    .bind(now, userId, ...ids)
    .run();
  return c.body(null, 204);
});

notices.get("/push/key", (c) => {
  const key = c.env.VAPID_PUBLIC_KEY;
  return key ? c.json({ key }) : c.json({ error: "unavailable" }, 404);
});

const isText = (x: unknown, max: number): x is string => typeof x === "string" && x.length > 0 && x.length <= max;

/** Saves this device's subscription for the signed-in user (an endpoint moves to whoever saves it last). */
notices.put("/push/subscription", async (c) => {
  const body = await readJson(c);
  const keys = (body.keys ?? {}) as Record<string, unknown>;
  const endpoint = body.endpoint;
  if (!isText(endpoint, 2000) || !endpoint.startsWith("https://") || !isText(keys.p256dh, 200) || !isText(keys.auth, 100)) {
    return c.json({ error: "subscription" }, 400);
  }
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  )
    .bind(endpoint, c.var.user.id, keys.p256dh, keys.auth, Date.now())
    .run();
  return c.body(null, 204);
});

notices.delete("/push/subscription", async (c) => {
  const { endpoint } = await readJson(c);
  if (!isText(endpoint, 2000)) return c.json({ error: "subscription" }, 400);
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, c.var.user.id).run();
  return c.body(null, 204);
});
