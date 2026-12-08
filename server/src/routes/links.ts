// Read-only links and "Tôi đã trả" claims, the owner's side (spec 008).
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { base64Url } from "../lib/crypto";
import { notFound, readJson } from "../lib/json";
import { noticeWrites, pushLater, sheetPeople } from "../lib/notify";
import { requireUser } from "../middleware/require-user";
import { PAYMENT_MESSAGES, paymentLimit } from "../shared/balances";
import { vietnamDayStart } from "../shared/dates";
import { CLAIM_LIMIT_PER_DAY, CLAIM_MESSAGES, DEFAULT_EXPIRY, expiresAt, isExpiry, linkActive, type Expiry } from "../shared/share-links";
import type { Claim, ShareLink } from "../shared/types";
import { sheetFor } from "./access";
import { balanceOf, isSettled, participantBalances } from "./balance-queries";
import { claimNotices } from "./notices";

export type LinkRow = {
  token: string;
  sheet_id: string;
  created_at: number;
  expiry: Expiry;
  expires_at: number | null;
  show_payment: number;
  revoked_at: number | null;
};

type ClaimRow = { id: string; participant_id: string; to_participant: string; amount: number; created_at: number };

const toLink = (r: LinkRow): ShareLink => ({
  token: r.token,
  expiry: r.expiry,
  expiresAt: r.expires_at,
  showPayment: r.show_payment === 1,
});

const toClaim = (r: ClaimRow): Claim => ({
  id: r.id,
  participantId: r.participant_id,
  to: r.to_participant,
  amount: r.amount,
  createdAt: r.created_at,
});

/** Closes claims; bind `closed_at` first, then the WHERE values. */
export const closeClaims = (how: "confirmed" | "dismissed" | "settled" | "replaced", where: string) =>
  `UPDATE payment_claims SET closed_at = ?, closed_how = '${how}' WHERE ${where} AND closed_at IS NULL`;

/**
 * Whether `link` still works. `settled` is only asked for when the link ends with the sheet's debts.
 * A "settled" link found settled is revoked here, so it stays dead if the sheet gets a new debt later.
 */
export async function checkLink(db: D1Database, link: LinkRow, settled: () => Promise<boolean>, now: number): Promise<boolean> {
  const isSettledNow = link.expiry === "settled" && link.revoked_at === null ? await settled() : false;
  if (linkActive(link, now, isSettledNow)) return true;
  if (isSettledNow) await db.prepare("UPDATE share_links SET revoked_at = ? WHERE token = ?").bind(now, link.token).run();
  return false;
}

const sheetSettled = (db: D1Database, sheetId: string) => async () =>
  isSettled(await participantBalances(db, "s.id = ?", [sheetId]));

/** The sheet's working link, or null. */
async function activeLink(db: D1Database, sheetId: string, now: number): Promise<LinkRow | null> {
  const row = await db
    .prepare("SELECT * FROM share_links WHERE sheet_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1")
    .bind(sheetId)
    .first<LinkRow>();
  return row && (await checkLink(db, row, sheetSettled(db, sheetId), now)) ? row : null;
}

/** `expiry` and `showPayment` from a request body; undefined when absent, null when invalid. */
function linkChanges(body: Record<string, unknown>): { expiry?: Expiry; showPayment?: boolean } | null {
  const { expiry, showPayment } = body;
  if (expiry !== undefined && !isExpiry(expiry)) return null;
  if (showPayment !== undefined && typeof showPayment !== "boolean") return null;
  return { expiry, showPayment };
}

export const links = new Hono<AppEnv>();

links.use("/sheets/*", requireUser);

links.get("/sheets/:id/link", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "owner");
  if (sheet instanceof Response) return sheet;
  const link = await activeLink(c.env.DB, sheet.id, Date.now());
  return c.json({ link: link ? toLink(link) : null });
});

/** POST creates the link (or returns the working one); PATCH changes the working one. */
for (const method of ["post", "patch"] as const) {
  links[method]("/sheets/:id/link", async (c) => {
    const sheet = await sheetFor(c, c.req.param("id"), "owner");
    if (sheet instanceof Response) return sheet;
    if (method === "post" && sheet.members < 2) return notFound(c);
    const changes = linkChanges(await readJson(c));
    if (!changes) return c.json({ error: "bad_request" }, 400);
    const db = c.env.DB;
    const now = Date.now();
    const existing = await activeLink(db, sheet.id, now);
    if (method === "post" && existing) return c.json({ link: toLink(existing) });
    if (method === "patch" && !existing) return notFound(c);
    // A link that ends once the sheet is settled makes no sense on a settled sheet.
    if (changes.expiry === "settled" && (await sheetSettled(db, sheet.id)())) return c.json({ error: "bad_request" }, 400);

    const expiry = changes.expiry ?? existing?.expiry ?? DEFAULT_EXPIRY;
    const link: LinkRow = {
      token: existing?.token ?? base64Url(crypto.getRandomValues(new Uint8Array(16))),
      sheet_id: sheet.id,
      created_at: existing?.created_at ?? now,
      expiry,
      expires_at: changes.expiry === undefined && existing ? existing.expires_at : expiresAt(expiry, now),
      show_payment: changes.showPayment === undefined ? (existing?.show_payment ?? 1) : changes.showPayment ? 1 : 0,
      revoked_at: null,
    };
    await (existing
      ? db
          .prepare("UPDATE share_links SET expiry = ?, expires_at = ?, show_payment = ? WHERE token = ?")
          .bind(link.expiry, link.expires_at, link.show_payment, link.token)
      : db
          .prepare(
            `INSERT INTO share_links (token, sheet_id, created_at, expiry, expires_at, show_payment)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(link.token, link.sheet_id, now, link.expiry, link.expires_at, link.show_payment)
    ).run();
    return c.json({ link: toLink(link) }, existing ? 200 : 201);
  });
}

links.delete("/sheets/:id/link", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "owner");
  if (sheet instanceof Response) return sheet;
  await c.env.DB.prepare("UPDATE share_links SET revoked_at = ? WHERE sheet_id = ? AND revoked_at IS NULL")
    .bind(Date.now(), sheet.id)
    .run();
  return c.body(null, 204);
});

/**
 * Open claims of the sheet that involve the signed-in user: `claims` sent to them, to confirm or dismiss,
 * and `sent` by them, waiting for the receiver (specs 008, 009). A claim whose payer can no longer pay
 * its receiver anything closes by itself.
 */
links.get("/sheets/:id/claims", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const db = c.env.DB;
  const [rows, claims] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id]),
    db
      .prepare(
        `SELECT id, participant_id, to_participant, amount, created_at FROM payment_claims
          WHERE sheet_id = ? AND closed_at IS NULL AND (to_participant = ?2 OR participant_id = ?2) ORDER BY created_at DESC`,
      )
      .bind(sheet.id, sheet.me)
      .all<ClaimRow>(),
  ]);
  const balance = new Map(rows.map((r) => [r.id, balanceOf(r)]));
  const open: ClaimRow[] = [];
  const done: ClaimRow[] = [];
  for (const cl of claims.results) {
    const canPay = paymentLimit(balance.get(cl.participant_id) ?? 0, balance.get(cl.to_participant) ?? 0) > 0;
    (canPay ? open : done).push(cl);
  }
  if (done.length > 0) {
    const now = Date.now();
    await db.batch(done.map((cl) => db.prepare(closeClaims("settled", "id = ?")).bind(now, cl.id)));
  }
  return c.json({
    claims: open.filter((cl) => cl.to_participant === sheet.me).map(toClaim),
    sent: open.filter((cl) => cl.participant_id === sheet.me).map(toClaim),
  });
});

/** "Tôi đã trả ‹tên›" from a member to another member (spec 009). */
links.post("/sheets/:id/claims", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const db = c.env.DB;
  const now = Date.now();
  const userId = c.var.user.id;
  const [rows, today] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id]),
    db
      .prepare("SELECT COUNT(*) AS n FROM payment_claims WHERE sheet_id = ? AND created_by = ? AND created_at >= ?")
      .bind(sheet.id, userId, vietnamDayStart(now))
      .first<number>("n"),
  ]);
  const { toParticipantId, amount } = await readJson(c);
  const from = rows.find((r) => r.id === sheet.me);
  const to = rows.find((r) => r.id === toParticipantId && r.user_id !== null && r.id !== sheet.me);
  if (!from || !to) return notFound(c);
  const limit = paymentLimit(balanceOf(from), balanceOf(to));
  if (limit === 0) return c.json({ errors: { amount: CLAIM_MESSAGES.nothing(to.name) } }, 409);
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
    return c.json({ errors: { amount: PAYMENT_MESSAGES.amount } }, 400);
  }
  if (amount > limit) return c.json({ errors: { amount: PAYMENT_MESSAGES.over(limit) } }, 400);
  if ((today ?? 0) >= CLAIM_LIMIT_PER_DAY) return c.json({ errors: { amount: CLAIM_MESSAGES.tooMany } }, 429);

  const claim: Claim = { id: crypto.randomUUID(), participantId: from.id, to: to.id, amount, createdAt: now };
  const told = claimNotices(await sheetPeople(db, sheet.id), sheet.id, { id: claim.id, from: from.id, to: to.id, amount });
  await db.batch([
    db.prepare(closeClaims("replaced", "participant_id = ? AND to_participant = ?")).bind(now, from.id, to.id),
    db
      .prepare(
        `INSERT INTO payment_claims (id, sheet_id, participant_id, to_participant, amount, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(claim.id, sheet.id, from.id, to.id, amount, userId, now),
    ...noticeWrites(db, told, now),
  ]);
  pushLater(c, told);
  return c.json({ claim }, 201);
});

links.post("/sheets/:id/claims/:claimId/dismiss", async (c) => {
  const sheet = await sheetFor(c, c.req.param("id"), "read");
  if (sheet instanceof Response) return sheet;
  const { meta } = await c.env.DB.prepare(closeClaims("dismissed", "id = ? AND sheet_id = ? AND to_participant = ?"))
    .bind(Date.now(), c.req.param("claimId"), sheet.id, sheet.me)
    .run();
  return meta.changes === 0 ? notFound(c) : c.body(null, 204);
});
