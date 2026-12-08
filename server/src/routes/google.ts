import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { isSecureOrigin, publicUser, type AppContext, type AppEnv, type UserRow } from "../env";
import { burnPasswordCheck, randomToken, sha256Base64Url, sha256Hex, verifyPassword } from "../lib/crypto";
import { readJson } from "../lib/json";
import { createSession, getSessionUser } from "../lib/session";
import { insertUser } from "../lib/users";
import { normalizeUsername, str } from "../lib/validate";
import { clearFailures, pauseLeft, readAttempt, recordFailure, usernameProblem } from "./auth";

// Google sign-in: authorization code flow with PKCE and a state check (spec 001), and linking
// Google to an account that has a password (spec 014).

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
const COOKIE_PATH = "/api/auth/google";
export const FLOW_COOKIE = "g_flow";
export const PENDING_COOKIE = "g_pending";
const FLOW_TTL_S = 10 * 60;
const PENDING_TTL_MS = 15 * 60 * 1000;

export const google = new Hono<AppEnv>();

function callbackUrl(c: AppContext): string {
  return `${new URL(c.req.url).origin}/api/auth/google/callback`;
}

function cookieOptions(c: AppContext, maxAge: number) {
  return { httpOnly: true, secure: isSecureOrigin(c), sameSite: "Lax" as const, path: COOKIE_PATH, maxAge };
}

function googleCreds(c: AppContext): { clientId: string; clientSecret: string } | null {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = c.env;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function fail(c: AppContext, reason: "google_failed" | "google_email_in_use") {
  return c.redirect(`/signin?error=${reason}`, 302);
}

/** Where a link started from Settings (spec 014) ends up. */
function settingsResult(c: AppContext, result: "linked=google" | "error=google_in_use" | "error=google_failed") {
  return c.redirect(`/settings?${result}`, 302);
}

/** The password account that a Google sign-in with this email may be linked to (spec 014). */
async function linkableAccount(db: D1Database, email: string): Promise<UserRow | null> {
  return db
    .prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE AND password_hash IS NOT NULL AND google_sub IS NULL")
    .bind(email)
    .first<UserRow>();
}

type IdTokenClaims = {
  iss?: string;
  aud?: string;
  exp?: number;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
};

function decodeJwtPayload(jwt: string): IdTokenClaims | null {
  const part = jwt.split(".")[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(json, (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as IdTokenClaims;
  } catch {
    return null;
  }
}

google.get("/start", async (c) => {
  // `?link=1` links Google to the signed-in user (spec 014); the flow cookie remembers who.
  const linking = c.req.query("link") === "1";
  const linkUser = linking ? await getSessionUser(c) : null;
  const creds = googleCreds(c);
  if (!creds || (linking && !linkUser)) return linking ? settingsResult(c, "error=google_failed") : fail(c, "google_failed");
  const { clientId } = creds;
  const state = randomToken();
  const verifier = randomToken();
  setCookie(c, FLOW_COOKIE, `${state}.${verifier}.${linkUser?.id ?? ""}`, cookieOptions(c, FLOW_TTL_S));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl(c),
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: await sha256Base64Url(verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return c.redirect(`${AUTH_URL}?${params}`, 302);
});

google.get("/callback", async (c) => {
  const flow = getCookie(c, FLOW_COOKIE);
  deleteCookie(c, FLOW_COOKIE, { path: COOKIE_PATH, secure: isSecureOrigin(c) });
  const [state, verifier, linkUserId] = (flow ?? "").split(".");
  const failed = () => (linkUserId ? settingsResult(c, "error=google_failed") : fail(c, "google_failed"));
  const code = c.req.query("code");
  if (!state || !verifier || !code || c.req.query("state") !== state) return failed();

  const creds = googleCreds(c);
  if (!creds) return failed();
  const { clientId, clientSecret } = creds;

  // The id_token comes straight from Google over TLS, so checking its claims is enough;
  // there is no need to verify its signature against Google's keys.
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: callbackUrl(c),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (!res.ok) return failed();
  const tokens = (await res.json()) as { id_token?: string };
  const claims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
  const verified = claims?.email_verified === true || claims?.email_verified === "true";
  if (
    !claims?.sub ||
    !claims.email ||
    !verified ||
    claims.aud !== clientId ||
    !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss ?? "") ||
    (claims.exp ?? 0) * 1000 <= Date.now()
  ) {
    return failed();
  }

  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE google_sub = ?")
    .bind(claims.sub)
    .first<{ id: string }>();

  if (linkUserId) {
    // Linking from Settings: the session of the user who started the flow is the proof.
    const user = await getSessionUser(c);
    if (!user || user.id !== linkUserId) return settingsResult(c, "error=google_failed");
    if (existing) return settingsResult(c, existing.id === user.id ? "linked=google" : "error=google_in_use");
    if (user.google_sub) return settingsResult(c, "error=google_failed");
    // An account without email takes the Google one, unless another account already uses it.
    const res = await c.env.DB.prepare(
      `UPDATE users SET google_sub = ?,
         email = CASE WHEN email IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE email = ? COLLATE NOCASE)
                      THEN ? ELSE email END
       WHERE id = ? AND google_sub IS NULL`,
    )
      .bind(claims.sub, claims.email, claims.email, user.id)
      .run()
      .catch(() => null); // a parallel link of the same Google account hits the UNIQUE constraint
    return settingsResult(c, res?.meta.changes ? "linked=google" : "error=google_in_use");
  }

  if (existing) {
    await createSession(c, existing.id);
    return c.redirect("/", 302);
  }

  // Never merge with a password account by email: that email was never verified. The user can
  // link the two by typing that account's password (spec 014).
  const emailOwner = await c.env.DB.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE")
    .bind(claims.email)
    .first();
  const linkTo = emailOwner ? await linkableAccount(c.env.DB, claims.email) : null;
  if (emailOwner && !linkTo) return fail(c, "google_email_in_use");

  const token = randomToken();
  await c.env.DB.prepare(
    "INSERT INTO google_pending (token_hash, google_sub, email, name, expires_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(await sha256Hex(token), claims.sub, claims.email, claims.name || claims.email, Date.now() + PENDING_TTL_MS)
    .run();
  setCookie(c, PENDING_COOKIE, token, cookieOptions(c, PENDING_TTL_MS / 1000));
  return c.redirect(linkTo ? "/signin/link-google" : "/signup/google", 302);
});

type PendingRow = { token_hash: string; google_sub: string; email: string; name: string; expires_at: number };

async function readPending(c: AppContext): Promise<PendingRow | null> {
  const token = getCookie(c, PENDING_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare("SELECT * FROM google_pending WHERE token_hash = ?")
    .bind(await sha256Hex(token))
    .first<PendingRow>();
  return row && row.expires_at > Date.now() ? row : null;
}

google.get("/pending", async (c) => {
  const pending = await readPending(c);
  if (!pending) return c.json({ error: "no_pending_signup" }, 404);
  const linkTo = await linkableAccount(c.env.DB, pending.email);
  return c.json({
    name: pending.name,
    email: pending.email,
    ...(linkTo ? { link: { username: linkTo.username } } : {}),
  });
});

// Spec 014: link the pending Google sign-in to the password account that uses its email. The
// pending cookie proves the Google side, the password proves the account; wrong passwords count
// towards that username's sign-in pause.
google.post("/link", async (c) => {
  const pending = await readPending(c);
  if (!pending) return c.json({ error: "no_pending_signup" }, 404);
  const db = c.env.DB;
  const user = await linkableAccount(db, pending.email);
  const password = str((await readJson(c)).password);
  if (!user) {
    await burnPasswordCheck(password);
    return c.json({ error: "no_link" }, 404);
  }

  const now = Date.now();
  const attempt = await readAttempt(db, user.username);
  const left = pauseLeft(attempt, now);
  if (left) return c.json({ error: "locked", retryAfterSeconds: left }, 429);

  if (!(await verifyPassword(password, user.password_hash!))) {
    const failure = await recordFailure(db, user.username, attempt, now);
    if ("lockedSeconds" in failure) return c.json({ error: "locked", retryAfterSeconds: failure.lockedSeconds }, 429);
    return c.json({ error: "invalid", triesLeft: failure.triesLeft }, 401);
  }

  const linked = await db
    .prepare("UPDATE users SET google_sub = ? WHERE id = ? AND google_sub IS NULL")
    .bind(pending.google_sub, user.id)
    .run()
    .catch(() => null); // the Google account was linked elsewhere in the meantime (UNIQUE)
  if (!linked?.meta.changes) return c.json({ error: "google_in_use" }, 409);
  await db.prepare("DELETE FROM google_pending WHERE token_hash = ?").bind(pending.token_hash).run();
  await clearFailures(db, user.username);
  deleteCookie(c, PENDING_COOKIE, { path: COOKIE_PATH, secure: isSecureOrigin(c) });
  await createSession(c, user.id);
  return c.json({ user: publicUser({ ...user, google_sub: pending.google_sub }) });
});

google.post("/complete", async (c) => {
  const pending = await readPending(c);
  if (!pending) return c.json({ error: "no_pending_signup" }, 404);

  const body = await readJson(c);
  const username = normalizeUsername(str(body.username));
  const problem = await usernameProblem(c, username);
  if (problem) return c.json({ errors: { username: problem.message } }, problem.code === "taken" ? 409 : 400);

  // Someone may have claimed this Google account or email since the callback.
  const clash = await c.env.DB.prepare(
    "SELECT 1 FROM users WHERE google_sub = ? OR email = ? COLLATE NOCASE",
  )
    .bind(pending.google_sub, pending.email)
    .first();
  if (clash) return c.json({ error: "google_email_in_use" }, 409);

  const user: UserRow = {
    id: crypto.randomUUID(),
    username,
    email: pending.email,
    display_name: pending.name.slice(0, 50),
    password_hash: null,
    google_sub: pending.google_sub,
    visibility: "unlisted",
  };
  await c.env.DB.batch([
    insertUser(c.env.DB, user),
    c.env.DB.prepare("DELETE FROM google_pending WHERE token_hash = ?").bind(pending.token_hash),
  ]);
  deleteCookie(c, PENDING_COOKIE, { path: COOKIE_PATH, secure: isSecureOrigin(c) });
  await createSession(c, user.id);
  return c.json({ user: publicUser(user) }, 201);
});
