import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { isSecureOrigin, publicUser, type AppContext, type AppEnv, type UserRow } from "../env";
import { randomToken, sha256Base64Url, sha256Hex } from "../lib/crypto";
import { createSession } from "../lib/session";
import { normalizeUsername, str } from "../lib/validate";
import { usernameProblem } from "./auth";

// Google sign-in: authorization code flow with PKCE and a state check (spec 001).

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

function fail(c: AppContext, reason: "google_failed" | "google_email_in_use") {
  return c.redirect(`/signin?error=${reason}`, 302);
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
  const clientId = c.env.GOOGLE_CLIENT_ID;
  if (!clientId || !c.env.GOOGLE_CLIENT_SECRET) return fail(c, "google_failed");
  const state = randomToken();
  const verifier = randomToken();
  setCookie(c, FLOW_COOKIE, `${state}.${verifier}`, cookieOptions(c, FLOW_TTL_S));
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
  const [state, verifier] = (flow ?? "").split(".");
  const code = c.req.query("code");
  if (!state || !verifier || !code || c.req.query("state") !== state) return fail(c, "google_failed");

  const clientId = c.env.GOOGLE_CLIENT_ID;
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return fail(c, "google_failed");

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
  if (!res.ok) return fail(c, "google_failed");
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
    return fail(c, "google_failed");
  }

  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE google_sub = ?")
    .bind(claims.sub)
    .first<{ id: string }>();
  if (existing) {
    await createSession(c, existing.id);
    return c.redirect("/", 302);
  }

  // Never merge with a password account by email: that email was never verified (spec 014).
  const emailOwner = await c.env.DB.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE")
    .bind(claims.email)
    .first();
  if (emailOwner) return fail(c, "google_email_in_use");

  const token = randomToken();
  await c.env.DB.prepare(
    "INSERT INTO google_pending (token_hash, google_sub, email, name, expires_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(await sha256Hex(token), claims.sub, claims.email, claims.name || claims.email, Date.now() + PENDING_TTL_MS)
    .run();
  setCookie(c, PENDING_COOKIE, token, cookieOptions(c, PENDING_TTL_MS / 1000));
  return c.redirect("/signup/google", 302);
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
  return pending
    ? c.json({ name: pending.name, email: pending.email })
    : c.json({ error: "no_pending_signup" }, 404);
});

google.post("/complete", async (c) => {
  const pending = await readPending(c);
  if (!pending) return c.json({ error: "no_pending_signup" }, 404);

  let body: Record<string, unknown> = {};
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    // treated as an empty username below
  }
  const username = normalizeUsername(str(body.username));
  const problem = await usernameProblem(c, username);
  if (problem) return c.json({ errors: { username: problem } }, problem.includes("đã có người dùng") ? 409 : 400);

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
  };
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO users (id, username, email, display_name, password_hash, google_sub, created_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    ).bind(user.id, user.username, user.email, user.display_name, user.google_sub, Date.now()),
    c.env.DB.prepare("DELETE FROM google_pending WHERE token_hash = ?").bind(pending.token_hash),
  ]);
  deleteCookie(c, PENDING_COOKIE, { path: COOKIE_PATH, secure: isSecureOrigin(c) });
  await createSession(c, user.id);
  return c.json({ user: publicUser(user) }, 201);
});
