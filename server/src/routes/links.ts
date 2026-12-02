// Read-only links and "Tôi đã trả" claims, the owner's side (spec 008).
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { notFound, readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import { paymentLimit } from "../shared/balances";
import { DEFAULT_EXPIRY, expiresAt, isExpiry, linkActive, newToken, type Expiry } from "../shared/share-links";
import type { Claim, ShareLink } from "../shared/types";
import { balanceOf, participantBalances, type BalanceRow } from "./balance-queries";
import { loadOwnedSheet } from "./sheets";

export type LinkRow = {
  token: string;
  sheet_id: string;
  created_at: number;
  expires_at: number | null;
  expires_settled: number;
  show_payment: number;
  revoked_at: number | null;
};

type ClaimRow = { id: string; participant_id: string; amount: number; created_at: number };

const toLink = (r: LinkRow): ShareLink => ({
  token: r.token,
  expiresAt: r.expires_at,
  expiresSettled: r.expires_settled === 1,
  showPayment: r.show_payment === 1,
});

const toClaim = (r: ClaimRow): Claim => ({ id: r.id, participantId: r.participant_id, amount: r.amount, createdAt: r.created_at });

export const isSettled = (rows: readonly BalanceRow[]) => rows.every((r) => balanceOf(r) === 0);

/**
 * Whether `link` still works. A "khi sổ đã thanh toán xong" link found settled is revoked here, so it
 * stays dead if the sheet gets a new debt later.
 */
export async function checkLink(db: D1Database, link: LinkRow, settled: boolean, now: number): Promise<boolean> {
  if (linkActive(link, now, settled)) return true;
  if (link.revoked_at === null && link.expires_settled === 1 && settled) {
    await db.prepare("UPDATE share_links SET revoked_at = ? WHERE token = ?").bind(now, link.token).run();
  }
  return false;
}

/** The sheet's working link, or null. */
async function activeLink(db: D1Database, sheetId: string, settled: boolean, now: number): Promise<LinkRow | null> {
  const row = await db
    .prepare("SELECT * FROM share_links WHERE sheet_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1")
    .bind(sheetId)
    .first<LinkRow>();
  return row && (await checkLink(db, row, settled, now)) ? row : null;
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
  const rows = await participantBalances(c.env.DB, "s.id = ?", [sheet.id]);
  const link = await activeLink(c.env.DB, sheet.id, isSettled(rows), Date.now());
  return c.json({ link: link ? toLink(link) : null });
});

links.post("/sheets/:id/link", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet || sheet.members < 2) return notFound(c);
  const changes = linkChanges(await readJson(c));
  if (!changes) return c.json({ error: "bad_request" }, 400);
  const db = c.env.DB;
  const now = Date.now();
  const settled = isSettled(await participantBalances(db, "s.id = ?", [sheet.id]));
  const existing = await activeLink(db, sheet.id, settled, now);
  if (existing) return c.json({ link: toLink(existing) });

  const expiry = changes.expiry ?? DEFAULT_EXPIRY;
  if (expiry === "settled" && settled) return c.json({ error: "bad_request" }, 400);
  const row: LinkRow = {
    token: newToken(),
    sheet_id: sheet.id,
    created_at: now,
    expires_at: expiresAt(expiry, now),
    expires_settled: expiry === "settled" ? 1 : 0,
    show_payment: changes.showPayment === false ? 0 : 1,
    revoked_at: null,
  };
  await db
    .prepare(
      `INSERT INTO share_links (token, sheet_id, created_at, expires_at, expires_settled, show_payment)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(row.token, row.sheet_id, now, row.expires_at, row.expires_settled, row.show_payment)
    .run();
  return c.json({ link: toLink(row) }, 201);
});

links.patch("/sheets/:id/link", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const changes = linkChanges(await readJson(c));
  if (!changes) return c.json({ error: "bad_request" }, 400);
  const db = c.env.DB;
  const now = Date.now();
  const settled = isSettled(await participantBalances(db, "s.id = ?", [sheet.id]));
  const link = await activeLink(db, sheet.id, settled, now);
  if (!link) return notFound(c);
  if (changes.expiry === "settled" && settled) return c.json({ error: "bad_request" }, 400);

  if (changes.expiry !== undefined) {
    link.expires_at = expiresAt(changes.expiry, now);
    link.expires_settled = changes.expiry === "settled" ? 1 : 0;
  }
  if (changes.showPayment !== undefined) link.show_payment = changes.showPayment ? 1 : 0;
  await db
    .prepare("UPDATE share_links SET expires_at = ?, expires_settled = ?, show_payment = ? WHERE token = ?")
    .bind(link.expires_at, link.expires_settled, link.show_payment, link.token)
    .run();
  return c.json({ link: toLink(link) });
});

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
  const owner = rows.find((r) => r.user_id !== null);
  const balance = new Map(rows.map((r) => [r.id, balanceOf(r)]));
  const ownerBalance = owner ? balanceOf(owner) : 0;
  const canPay = (cl: ClaimRow) => paymentLimit(balance.get(cl.participant_id) ?? 0, ownerBalance) > 0;
  const open = claims.results.filter(canPay);
  const done = claims.results.filter((cl) => !canPay(cl));
  if (done.length > 0) {
    const now = Date.now();
    await db.batch(
      done.map((cl) =>
        db.prepare("UPDATE payment_claims SET closed_at = ?, closed_how = 'settled' WHERE id = ?").bind(now, cl.id),
      ),
    );
  }
  return c.json({ claims: open.map(toClaim) });
});

links.post("/sheets/:id/claims/:claimId/dismiss", async (c) => {
  const sheet = await loadOwnedSheet(c, c.req.param("id"));
  if (!sheet) return notFound(c);
  const { meta } = await c.env.DB.prepare(
    `UPDATE payment_claims SET closed_at = ?, closed_how = 'dismissed'
      WHERE id = ? AND sheet_id = ? AND closed_at IS NULL`,
  )
    .bind(Date.now(), c.req.param("claimId"), sheet.id)
    .run();
  return meta.changes === 0 ? notFound(c) : c.body(null, 204);
});
