import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AVATAR_VERSION_SQL, isSecureOrigin, type AppContext, type UserRow } from "../env";
import { randomToken, sha256Hex } from "./crypto";

export const SESSION_COOKIE = "sid";
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * DAY_MS;
// Sliding expiry is written at most once a day per session.
const REFRESH_AFTER_MS = DAY_MS;

function writeCookie(c: AppContext, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureOrigin(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

/** Starts a new session for the user and sets its cookie. */
export async function createSession(c: AppContext, userId: string): Promise<void> {
  const token = randomToken();
  const now = Date.now();
  await c.env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, refreshed_at) VALUES (?, ?, ?, ?)",
  )
    .bind(await sha256Hex(token), userId, now + SESSION_TTL_MS, now)
    .run();
  writeCookie(c, token);
}

/** The signed-in user, or null. Extends the session when it was last refreshed over a day ago. */
export async function getSessionUser(c: AppContext): Promise<UserRow | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT u.*, ${AVATAR_VERSION_SQL}, s.expires_at AS s_expires_at, s.refreshed_at AS s_refreshed_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<UserRow & { s_expires_at: number; s_refreshed_at: number }>();
  const now = Date.now();
  if (!row) return null;
  if (row.s_expires_at <= now) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  if (now - row.s_refreshed_at > REFRESH_AFTER_MS) {
    await c.env.DB.prepare(
      "UPDATE sessions SET expires_at = ?, refreshed_at = ? WHERE token_hash = ?",
    )
      .bind(now + SESSION_TTL_MS, now, tokenHash)
      .run();
    writeCookie(c, token);
  }
  const { s_expires_at: _e, s_refreshed_at: _r, ...user } = row;
  return user;
}

/** Ends the current session (if any) and clears its cookie. */
export async function destroySession(c: AppContext): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await sha256Hex(token))
      .run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: isSecureOrigin(c) });
}
