// Read-only links and "Tôi đã trả" claims, the owner's side (spec 008).
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { base64Url } from "../lib/crypto";
import { notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { paymentLimit } from "../shared/balances";
import { DEFAULT_EXPIRY, expiresAt, isExpiry, linkActive, type Expiry } from "../shared/share-links";
import type { Claim, ShareLink } from "../shared/types";
import { balanceOf, isSettled, ownerOf, participantBalances } from "./balance-queries";
import { loadOwnedSheet } from "./sheets";

export type LinkRow = {
  token: string;
  sheet_id: string;
  created_at: number;
  expiry: Expiry;
  expires_at: number | null;
  show_payment: number;
  revoked_at: number | null;
};

type ClaimRow = { id: string; participant_id: string; amount: number; created_at: number };

const toLink = (r: LinkRow): ShareLink => ({
  token: r.token,
  expiry: r.expiry,
  expiresAt: r.expires_at,
  showPayment: r.show_payment === 1,
});

const toClaim = (r: ClaimRow): Claim => ({ id: r.id, participantId: r.participant_id, amount: r.amount, createdAt: r.created_at });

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
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const link = await activeLink(c.env.DB, sheet.id, Date.now());
  return c.json({ link: link ? toLink(link) : null });
});

/** POST creates the link (or returns the working one); PATCH changes the working one. */
for (const method of ["post", "patch"] as const) {
  links[method]("/sheets/:id/link", async (c) => {
    const sheet = await loadOwnedSheet(c, c.req.param("id"));
    if (!sheet || (method === "post" && sheet.members < 2)) return notFound(c);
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
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  await c.env.DB.prepare("UPDATE share_links SET revoked_at = ? WHERE sheet_id = ? AND revoked_at IS NULL")
    .bind(Date.now(), sheet.id)
    .run();
  return c.body(null, 204);
});

links.get("/sheets/:id/claims", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const db = c.env.DB;
  const [rows, claims] = await Promise.all([
    participantBalances(db, "s.id = ?", [sheet.id]),
    db
      .prepare(
        `SELECT id, participant_id, amount, created_at FROM payment_claims
          WHERE sheet_id = ? AND closed_at IS NULL ORDER BY created_at DESC`,
      )
      .bind(sheet.id)
      .all<ClaimRow>(),
  ]);
  // A claim whose person can no longer pay the owner anything closes by itself.
  const owner = ownerOf(rows);
  const balance = new Map(rows.map((r) => [r.id, balanceOf(r)]));
  const open: ClaimRow[] = [];
  const done: ClaimRow[] = [];
  for (const cl of claims.results) {
    const canPay = owner !== undefined && paymentLimit(balance.get(cl.participant_id) ?? 0, balanceOf(owner)) > 0;
    (canPay ? open : done).push(cl);
  }
  if (done.length > 0) {
    const now = Date.now();
    await db.batch(done.map((cl) => db.prepare(closeClaims("settled", "id = ?")).bind(now, cl.id)));
  }
  return c.json({ claims: open.map(toClaim) });
});

links.post("/sheets/:id/claims/:claimId/dismiss", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const { meta } = await c.env.DB.prepare(closeClaims("dismissed", "id = ? AND sheet_id = ?"))
    .bind(Date.now(), c.req.param("claimId"), sheet.id)
    .run();
  return meta.changes === 0 ? notFound(c) : c.body(null, 204);
});
