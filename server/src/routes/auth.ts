import { Hono } from "hono";
import { publicUser, type AppContext, type AppEnv, type UserRow } from "../env";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../lib/crypto";
import { createSession, destroySession, getSessionUser } from "../lib/session";
import {
  checkDisplayName,
  checkEmail,
  checkPassword,
  checkUsername,
  normalizeUsername,
  str,
  type FieldErrors,
} from "../lib/validate";

export const MAX_FAILURES = 5;
export const LOCK_MS = 5 * 60 * 1000;

export const auth = new Hono<AppEnv>();

async function readJson(c: AppContext): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Errors for a username that is invalid or already taken, or null when it can be used. */
export async function usernameProblem(c: AppContext, username: string): Promise<string | null> {
  const invalid = checkUsername(username);
  if (invalid) return invalid;
  const taken = await c.env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
  return taken ? `@${username} is already taken.` : null;
}

auth.get("/me", async (c) => {
  const user = await getSessionUser(c);
  return user ? c.json({ user: publicUser(user) }) : c.json({ error: "unauthenticated" }, 401);
});

auth.get("/auth/username-available", async (c) => {
  const problem = await usernameProblem(c, normalizeUsername(c.req.query("u")));
  return c.json(problem ? { available: false, reason: problem } : { available: true });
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
    if (row.username === username) errors.username = `@${username} is already taken.`;
    if (email && row.email && row.email.toLowerCase() === email.toLowerCase()) {
      errors.email = "An account already uses this email.";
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
  };
  await c.env.DB.prepare(
    `INSERT INTO users (id, username, email, display_name, password_hash, google_sub, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`,
  )
    .bind(user.id, user.username, user.email, user.display_name, user.password_hash, Date.now())
    .run();
  await createSession(c, user.id);
  return c.json({ user: publicUser(user) }, 201);
});

auth.post("/auth/signin", async (c) => {
  const body = await readJson(c);
  const username = normalizeUsername(body.username);
  const password = str(body.password);
  const now = Date.now();

  const attempt = await c.env.DB.prepare(
    "SELECT failures, locked_until FROM login_attempts WHERE username = ?",
  )
    .bind(username)
    .first<{ failures: number; locked_until: number | null }>();
  if (attempt?.locked_until && attempt.locked_until > now) {
    return c.json(
      { error: "locked", retryAfterSeconds: Math.ceil((attempt.locked_until - now) / 1000) },
      429,
    );
  }

  const user = await c.env.DB.prepare("SELECT * FROM users WHERE username = ?")
    .bind(username)
    .first<UserRow>();
  const ok = user?.password_hash
    ? await verifyPassword(password, user.password_hash)
    : (await burnPasswordCheck(password), false);

  if (ok && user) {
    await c.env.DB.prepare("DELETE FROM login_attempts WHERE username = ?").bind(username).run();
    await createSession(c, user.id);
    return c.json({ user: publicUser(user) });
  }

  // A pause that has run out starts a fresh count.
  const failures = (attempt && !attempt.locked_until ? attempt.failures : 0) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? now + LOCK_MS : null;
  await c.env.DB.prepare(
    `INSERT INTO login_attempts (username, failures, locked_until) VALUES (?, ?, ?)
     ON CONFLICT(username) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until`,
  )
    .bind(username, lockedUntil ? 0 : failures, lockedUntil)
    .run();
  if (lockedUntil) return c.json({ error: "locked", retryAfterSeconds: LOCK_MS / 1000 }, 429);
  return c.json({ error: "invalid", triesLeft: MAX_FAILURES - failures }, 401);
});

auth.post("/auth/signout", async (c) => {
  await destroySession(c);
  return c.body(null, 204);
});
