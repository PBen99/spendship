import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClient, validSignup } from "./client";

afterEach(() => {
  vi.useRealTimers();
});

async function signedUp() {
  const client = makeClient();
  const res = await client.post("/api/auth/signup", validSignup);
  expect(res.status).toBe(201);
  return client;
}

describe("sign up", () => {
  it("creates the account, signs the user in and returns the user", async () => {
    const client = makeClient();
    const res = await client.post("/api/auth/signup", { ...validSignup, username: "Linh.Tran" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      user: { username: "linh.tran", displayName: "Linh Tran", email: "linh@example.com" },
    });
    const me = await client.get("/api/me");
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { username: "linh.tran" } });
  });

  it("stores only a password hash and a session token hash", async () => {
    const client = await signedUp();
    const user = client.sqlite.db.prepare("SELECT password_hash FROM users").get() as { password_hash: string };
    expect(user.password_hash).toMatch(/^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(user.password_hash).not.toContain(validSignup.password);
    const session = client.sqlite.db.prepare("SELECT token_hash FROM sessions").get() as { token_hash: string };
    expect(session.token_hash).not.toBe(client.jar.get("sid"));
    expect(session.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ["username", { username: "ab" }, "Use at least 3 characters."],
    ["username", { username: "linh tran!" }, "Only letters, numbers, dots and underscores."],
    ["email", { email: "not-an-email" }, "Enter a valid email."],
    ["password", { password: "short" }, "Too short: use at least 8 characters."],
    ["displayName", { displayName: "  " }, "Enter your name."],
  ])("rejects an invalid %s next to the field", async (field, change, message) => {
    const client = makeClient();
    const res = await client.post("/api/auth/signup", { ...validSignup, ...change });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ errors: { [field]: message } });
  });

  it("accepts a sign-up without email and stores none", async () => {
    const client = makeClient();
    const first = await client.post("/api/auth/signup", { ...validSignup, email: "" });
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ user: { username: "linh.tran", email: null } });

    const second = await client.post("/api/auth/signup", { ...validSignup, username: "an.ng", email: "   " });
    expect(second.status).toBe(201);
    const third = await client.post("/api/auth/signup", { displayName: "Huy", username: "huy.le", password: "long enough" });
    expect(third.status).toBe(201);

    const rows = client.sqlite.db.prepare("SELECT email FROM users").all();
    expect(rows).toEqual([{ email: null }, { email: null }, { email: null }]);
  });

  it("rejects a taken username and a taken email (any case)", async () => {
    const client = await signedUp();
    const res = await client.post("/api/auth/signup", {
      ...validSignup,
      username: "LINH.TRAN",
      email: "LINH@example.com",
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      errors: { username: "@linh.tran is already taken.", email: "An account already uses this email." },
    });
  });

  it("reports whether a username is available", async () => {
    const client = await signedUp();
    expect(await (await client.get("/api/auth/username-available?u=linh.tran")).json()).toEqual({
      available: false,
      reason: "@linh.tran is already taken.",
    });
    expect(await (await client.get("/api/auth/username-available?u=linh_2")).json()).toEqual({ available: true });
  });
});

describe("sign in", () => {
  it("accepts the right password with the username in any case", async () => {
    const client = await signedUp();
    await client.post("/api/auth/signout");
    const res = await client.post("/api/auth/signin", { username: " LINH.Tran ", password: validSignup.password });
    expect(res.status).toBe(200);
    expect((await client.get("/api/me")).status).toBe(200);
  });

  it("issues a new session token on every sign-in", async () => {
    const client = await signedUp();
    const first = client.jar.get("sid");
    await client.post("/api/auth/signin", { username: "linh.tran", password: validSignup.password });
    expect(client.jar.get("sid")).not.toBe(first);
  });

  it("counts down wrong passwords, then pauses the username for 5 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
    const client = await signedUp();
    const wrong = { username: "linh.tran", password: "wrong password" };

    for (const triesLeft of [4, 3, 2, 1]) {
      const res = await client.post("/api/auth/signin", wrong);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "invalid", triesLeft });
    }
    const fifth = await client.post("/api/auth/signin", wrong);
    expect(fifth.status).toBe(429);
    expect(await fifth.json()).toEqual({ error: "locked", retryAfterSeconds: 300 });

    vi.setSystemTime(new Date("2026-11-29T10:04:00Z"));
    const duringPause = await client.post("/api/auth/signin", { ...wrong, password: validSignup.password });
    expect(duringPause.status).toBe(429);
    expect(await duringPause.json()).toEqual({ error: "locked", retryAfterSeconds: 60 });

    vi.setSystemTime(new Date("2026-11-29T10:05:01Z"));
    const afterPause = await client.post("/api/auth/signin", { ...wrong, password: validSignup.password });
    expect(afterPause.status).toBe(200);
  });

  it("gives the same answer for an unknown username", async () => {
    const client = makeClient();
    const res = await client.post("/api/auth/signin", { username: "nobody", password: "whatever1" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid", triesLeft: 4 });
  });

  it("refuses password sign-in for a Google-only account", async () => {
    const client = makeClient();
    client.sqlite.db
      .prepare("INSERT INTO users (id, username, email, display_name, google_sub, created_at) VALUES (?,?,?,?,?,?)")
      .run("u1", "gg.user", "gg@example.com", "GG", "sub-1", 0);
    const res = await client.post("/api/auth/signin", { username: "gg.user", password: "anything1" });
    expect(res.status).toBe(401);
  });
});

describe("sessions", () => {
  it("returns 401 from /api/me when signed out", async () => {
    expect((await makeClient().get("/api/me")).status).toBe(401);
  });

  it("sign out ends the session and the old cookie stops working", async () => {
    const client = await signedUp();
    const oldCookie = client.jar.get("sid")!;
    const res = await client.post("/api/auth/signout");
    expect(res.status).toBe(204);
    expect(client.jar.has("sid")).toBe(false);
    const replay = await client.request("/api/me", { headers: { cookie: `sid=${oldCookie}` } });
    expect(replay.status).toBe(401);
  });

  it("sets an HttpOnly, Secure, SameSite=Lax cookie on https", async () => {
    const client = makeClient({}, "https://spendship.test");
    const res = await client.post("/api/auth/signup", validSignup);
    const cookie = res.headers.getSetCookie().find((h) => h.startsWith("sid="))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=2592000/);
    expect(cookie).toMatch(/Path=\//);
  });

  it("expires a session after 30 days without use and extends it when used", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const client = await signedUp();
    vi.setSystemTime(new Date("2026-01-20T00:00:00Z"));
    expect((await client.get("/api/me")).status).toBe(200); // refreshes the 30 days
    vi.setSystemTime(new Date("2026-02-15T00:00:00Z"));
    expect((await client.get("/api/me")).status).toBe(200);
    vi.setSystemTime(new Date("2026-03-20T00:00:00Z"));
    expect((await client.get("/api/me")).status).toBe(401);
  });
});

describe("origin check", () => {
  it("refuses a state-changing request from another origin", async () => {
    const client = makeClient();
    const res = await client.post("/api/auth/signup", validSignup, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 0 });
  });

  it("refuses a state-changing request without an Origin header", async () => {
    const client = makeClient();
    const res = await client.request("/api/auth/signout", { method: "POST", headers: { origin: "" } });
    expect(res.status).toBe(403);
  });
});
