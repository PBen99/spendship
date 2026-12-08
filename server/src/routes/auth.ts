import { Hono } from "hono";
import { AVATAR_VERSION_SQL, publicUser, type AppContext, type AppEnv, type UserRow } from "../env";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../lib/crypto";
import { readJson } from "../lib/json";
import { createSession, destroySession, getSessionUser } from "../lib/session";
import { insertUser } from "../lib/users";
import { requireUser } from "../middleware/require-user";
import { normalizeUsername, str, type FieldErrors } from "../lib/validate";
import { checkDisplayName, checkEmail, checkPassword, checkUsername } from "../shared/account";

const MAX_FAILURES = 5;
const LOCK_MS = 5 * 60 * 1000;

export const auth = new Hono<AppEnv>();

/** Errors for a username that is invalid or already taken, or null when it can be used. */
export type UsernameProblem = { code: "invalid" | "taken"; message: string };

export async function usernameProblem(c: AppContext, username: string): Promise<UsernameProblem | null> {
  const invalid = checkUsername(username);
  if (invalid) return { code: "invalid", message: invalid };
  const taken = await c.env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
  return taken ? { code: "taken", message: `@${username} đã có người dùng.` } : null;
}

auth.get("/me", async (c) => {
  const user = await getSessionUser(c);
  return user ? c.json({ user: publicUser(user) }) : c.json({ error: "unauthenticated" }, 401);
});

auth.get("/auth/username-available", async (c) => {
  const problem = await usernameProblem(c, normalizeUsername(c.req.query("u")));
  return c.json(problem ? { available: false, reason: problem.message } : { available: true });
});

auth.post("/auth/signup", async (c) => {
  const body = await readJson(c);
  const displayName = str(body.displayName).trim();
  const username = normalizeUsername(body.username);
  const email = str(body.email).trim(); // optional; stored as NULL when empty
  const password = str(body.password);

  const errors: FieldErrors = {};
  const nameError = checkDisplayName(displayName);
  if (nameError) errors.displayName = nameError;
  const usernameError = checkUsername(username);
  if (usernameError) errors.username = usernameError;
  const emailError = checkEmail(email);
  if (emailError) errors.email = emailError;
  const passwordError = checkPassword(password);
  if (passwordError) errors.password = passwordError;
  if (Object.keys(errors).length) return c.json({ errors }, 400);

  const clash = await c.env.DB.prepare(
    "SELECT username, email FROM users WHERE username = ? OR (? <> '' AND email = ? COLLATE NOCASE)",
  )
    .bind(username, email, email)
    .all<{ username: string; email: string | null }>();
  for (const row of clash.results) {
    if (row.username === username) errors.username = `@${username} đã có người dùng.`;
    if (email && row.email && row.email.toLowerCase() === email.toLowerCase()) {
      errors.email = "Email này đã được dùng cho tài khoản khác.";
    }
  }
  if (Object.keys(errors).length) return c.json({ errors }, 409);

  const user: UserRow = {
    id: crypto.randomUUID(),
    username,
    email: email || null,
    display_name: displayName,
    password_hash: await hashPassword(password),
    google_sub: null,
    visibility: "unlisted",
  };
  await insertUser(c.env.DB, user).run();
  await createSession(c, user.id);
  return c.json({ user: publicUser(user) }, 201);
});

export type Attempt = { failures: number; locked_until: number | null };

export async function readAttempt(db: D1Database, username: string): Promise<Attempt | null> {
  return db.prepare("SELECT failures, locked_until FROM login_attempts WHERE username = ?").bind(username).first<Attempt>();
}

/** Seconds left of a running sign-in pause, or 0. */
export function pauseLeft(attempt: Attempt | null, now: number): number {
  return attempt?.locked_until && attempt.locked_until > now ? Math.ceil((attempt.locked_until - now) / 1000) : 0;
}

/** Counts a wrong password; returns the pause that starts with it in seconds, or the tries left. */
export async function recordFailure(
  db: D1Database,
  username: string,
  attempt: Attempt | null,
  now: number,
): Promise<{ lockedSeconds: number } | { triesLeft: number }> {
  // A pause that has run out starts a fresh count.
  const failures = (attempt && !attempt.locked_until ? attempt.failures : 0) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? now + LOCK_MS : null;
  await db
    .prepare(
      `INSERT INTO login_attempts (username, failures, locked_until) VALUES (?, ?, ?)
       ON CONFLICT(username) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until`,
    )
    .bind(username, lockedUntil ? 0 : failures, lockedUntil)
    .run();
  return lockedUntil ? { lockedSeconds: LOCK_MS / 1000 } : { triesLeft: MAX_FAILURES - failures };
}

export async function clearFailures(db: D1Database, username: string): Promise<void> {
  await db.prepare("DELETE FROM login_attempts WHERE username = ?").bind(username).run();
}

auth.post("/auth/signin", async (c) => {
  const body = await readJson(c);
  const username = normalizeUsername(body.username);
  const password = str(body.password);
  const now = Date.now();
  const db = c.env.DB;

  const attempt = await readAttempt(db, username);
  const left = pauseLeft(attempt, now);
  if (left) return c.json({ error: "locked", retryAfterSeconds: left }, 429);

  const user = await db.prepare(`SELECT u.*, ${AVATAR_VERSION_SQL} FROM users u WHERE u.username = ?`).bind(username).first<UserRow>();
  const ok = user?.password_hash
    ? await verifyPassword(password, user.password_hash)
    : (await burnPasswordCheck(password), false);

  if (ok && user) {
    await clearFailures(db, username);
    await createSession(c, user.id);
    return c.json({ user: publicUser(user) });
  }

  const failure = await recordFailure(db, username, attempt, now);
  if ("lockedSeconds" in failure) return c.json({ error: "locked", retryAfterSeconds: failure.lockedSeconds }, 429);
  return c.json({ error: "invalid", triesLeft: failure.triesLeft }, 401);
});

// Spec 012: change the password while signed in. A wrong current password counts towards the
// sign-in pause of that username, so this form cannot be used to guess passwords.
auth.post("/auth/password", requireUser, async (c) => {
  const user = c.var.user;
  if (!user.password_hash) return c.json({ error: "no_password" }, 400);
  const body = await readJson(c);
  const current = str(body.currentPassword);
  const next = str(body.newPassword);
  const now = Date.now();
  const db = c.env.DB;

  const attempt = await readAttempt(db, user.username);
  const left = pauseLeft(attempt, now);
  if (left) return c.json({ error: "locked", retryAfterSeconds: left }, 429);

  const passwordError = checkPassword(next);
  if (passwordError) return c.json({ errors: { newPassword: passwordError } }, 400);

  if (!(await verifyPassword(current, user.password_hash))) {
    const failure = await recordFailure(db, user.username, attempt, now);
    if ("lockedSeconds" in failure) return c.json({ error: "locked", retryAfterSeconds: failure.lockedSeconds }, 429);
    // 400, not 401: the session is fine, only the typed password is wrong.
    return c.json({ errors: { currentPassword: "Mật khẩu hiện tại không đúng." }, triesLeft: failure.triesLeft }, 400);
  }

  // Every session of the user ends, then this device gets a fresh one.
  await db.batch([
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(next), user.id),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    db.prepare("DELETE FROM login_attempts WHERE username = ?").bind(user.username),
  ]);
  await createSession(c, user.id);
  return c.body(null, 204);
});

// Spec 014: a Google-only user adds a password. Users who already have one must use the
// change-password route above, which checks the current password.
auth.post("/auth/password/set", requireUser, async (c) => {
  const user = c.var.user;
  if (user.password_hash) return c.json({ error: "has_password" }, 400);
  const body = await readJson(c);
  const next = str(body.newPassword);
  const passwordError = checkPassword(next);
  if (passwordError) return c.json({ errors: { newPassword: passwordError } }, 400);
  // The condition keeps a parallel request from overwriting a password set a moment earlier.
  const res = await c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ? AND password_hash IS NULL")
    .bind(await hashPassword(next), user.id)
    .run();
  if (!res.meta.changes) return c.json({ error: "has_password" }, 400);
  return c.body(null, 204);
});

auth.post("/auth/signout", async (c) => {
  await destroySession(c);
  return c.body(null, 204);
});
