import { afterEach, describe, expect, it, vi } from "vitest";
import { TOKEN_URL } from "../src/routes/google";
import { ORIGIN, makeClient, signedIn, validSignup } from "./client";
import { freshDb } from "./d1-sqlite";

const env = { GOOGLE_CLIENT_ID: "client-123", GOOGLE_CLIENT_SECRET: "secret-456" };

function idToken(claims: Record<string, unknown>) {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "RS256" })}.${enc(claims)}.signature`;
}

function googleReturns(claims: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    expect(String(url)).toBe(TOKEN_URL);
    const body = new URLSearchParams(String(init?.body));
    expect(body.get("client_secret")).toBe("secret-456");
    expect(body.get("code_verifier")).toBeTruthy();
    return Response.json({
      id_token: idToken({
        iss: "https://accounts.google.com",
        aud: "client-123",
        exp: Math.floor(Date.now() / 1000) + 3600,
        sub: "google-sub-1",
        email: "linh.g@example.com",
        email_verified: true,
        name: "Linh Google",
        ...claims,
      }),
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Runs /start and /callback the way a browser would, returning the callback response. */
async function signInWithGoogle(client: ReturnType<typeof makeClient>, stateOverride?: string) {
  const start = await client.get("/api/auth/google/start");
  expect(start.status).toBe(302);
  const location = new URL(start.headers.get("location")!);
  expect(location.origin + location.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(location.searchParams.get("code_challenge_method")).toBe("S256");
  expect(location.searchParams.get("redirect_uri")).toBe("http://localhost/api/auth/google/callback");
  const state = stateOverride ?? location.searchParams.get("state")!;
  return client.get(`/api/auth/google/callback?code=auth-code&state=${state}`);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Google sign-in", () => {
  it("asks a first-time user for a username, then signs them in", async () => {
    googleReturns({});
    const client = makeClient(env);
    const callback = await signInWithGoogle(client);
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/signup/google");
    expect((await client.get("/api/me")).status).toBe(401);

    expect(await (await client.get("/api/auth/google/pending")).json()).toEqual({
      name: "Linh Google",
      email: "linh.g@example.com",
    });

    const taken = await client.post("/api/auth/google/complete", { username: "x" });
    expect(taken.status).toBe(400);

    const done = await client.post("/api/auth/google/complete", { username: "Linh.G" });
    expect(done.status).toBe(201);
    expect(await done.json()).toMatchObject({
      user: { username: "linh.g", displayName: "Linh Google", email: "linh.g@example.com" },
    });
    expect((await client.get("/api/me")).status).toBe(200);
    expect((await client.get("/api/auth/google/pending")).status).toBe(404);
  });

  it("signs a returning Google user straight in", async () => {
    googleReturns({});
    const client = makeClient(env);
    await signInWithGoogle(client);
    await client.post("/api/auth/google/complete", { username: "linh.g" });
    await client.post("/api/auth/signout");

    const again = await signInWithGoogle(client);
    expect(again.headers.get("location")).toBe("/");
    expect(await (await client.get("/api/me")).json()).toMatchObject({ user: { username: "linh.g" } });
  });

  it("fails when the state does not match", async () => {
    const fetchMock = googleReturns({});
    const client = makeClient(env);
    const callback = await signInWithGoogle(client, "forged-state");
    expect(callback.headers.get("location")).toBe("/signin?error=google_failed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong audience", { aud: "someone-else" }],
    ["unverified email", { email_verified: false }],
    ["expired token", { exp: 1 }],
    ["wrong issuer", { iss: "https://evil.example" }],
  ])("fails on a %s", async (_label, claims) => {
    googleReturns(claims);
    const client = makeClient(env);
    const callback = await signInWithGoogle(client);
    expect(callback.headers.get("location")).toBe("/signin?error=google_failed");
  });

  it("fails cleanly when Google is not configured", async () => {
    const client = makeClient();
    const start = await client.get("/api/auth/google/start");
    expect(start.headers.get("location")).toBe("/signin?error=google_failed");
  });

  it("refuses a username that is already taken with 409", async () => {
    const db = freshDb();
    await signedIn("linh.tran", db);
    googleReturns({});
    const client = makeClient(env, ORIGIN, db);
    await signInWithGoogle(client);
    const res = await client.post("/api/auth/google/complete", { username: "linh.tran" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ errors: { username: "@linh.tran đã có người dùng." } });
  });

  it("refuses to complete without a pending Google sign-in", async () => {
    const client = makeClient(env);
    const res = await client.post("/api/auth/google/complete", { username: "someone" });
    expect(res.status).toBe(404);
  });
});

describe("linking Google to a password account (spec 014)", () => {
  /** A password account with the given email, signed out, plus a Google sign-in for that email. */
  async function promptToLink(email = "linh@example.com") {
    const client = makeClient(env);
    await client.post("/api/auth/signup", { ...validSignup, email });
    await client.post("/api/auth/signout");
    googleReturns({ email: "LINH@example.com" });
    const callback = await signInWithGoogle(client);
    return { client, callback };
  }

  it("asks for the account's password instead of refusing", async () => {
    const { client, callback } = await promptToLink();
    expect(callback.headers.get("location")).toBe("/signin/link-google");
    expect((await client.get("/api/me")).status).toBe(401);
    expect(await (await client.get("/api/auth/google/pending")).json()).toEqual({
      name: "Linh Google",
      email: "LINH@example.com",
      link: { username: "linh.tran" },
    });
  });

  it("links with the right password, after which both sign-in methods reach the account", async () => {
    const { client } = await promptToLink();
    const res = await client.post("/api/auth/google/link", { password: validSignup.password });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ user: { username: "linh.tran", hasPassword: true, hasGoogle: true } });
    expect((await client.get("/api/auth/google/pending")).status).toBe(404);

    await client.post("/api/auth/signout");
    expect((await signInWithGoogle(client)).headers.get("location")).toBe("/");
    expect(await (await client.get("/api/me")).json()).toMatchObject({ user: { username: "linh.tran" } });

    await client.post("/api/auth/signout");
    const pw = await client.post("/api/auth/signin", { username: "linh.tran", password: validSignup.password });
    expect(pw.status).toBe(200);
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 1 });
  });

  it("counts wrong passwords towards the sign-in pause and refuses during the pause", async () => {
    const { client } = await promptToLink();
    for (let left = 4; left >= 1; left--) {
      const res = await client.post("/api/auth/google/link", { password: "wrong password" });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "invalid", triesLeft: left });
    }
    expect((await client.post("/api/auth/google/link", { password: "wrong password" })).status).toBe(429);
    const right = await client.post("/api/auth/google/link", { password: validSignup.password });
    expect(right.status).toBe(429);
    const signin = await client.post("/api/auth/signin", { username: "linh.tran", password: validSignup.password });
    expect(signin.status).toBe(429);
    expect(client.sqlite.db.prepare("SELECT google_sub FROM users").get()).toEqual({ google_sub: null });
  });

  it("needs a pending Google sign-in", async () => {
    const client = makeClient(env);
    await client.post("/api/auth/signup", validSignup);
    await client.post("/api/auth/signout");
    const res = await client.post("/api/auth/google/link", { password: validSignup.password });
    expect(res.status).toBe(404);
    expect(client.sqlite.db.prepare("SELECT google_sub FROM users").get()).toEqual({ google_sub: null });
  });

  it("cannot finish the prompt as a new Google sign-up with the same email", async () => {
    const { client } = await promptToLink();
    const res = await client.post("/api/auth/google/complete", { username: "someone.else" });
    expect(res.status).toBe(409);
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 1 });
  });

  it("still refuses when the email's account already has a Google account", async () => {
    const db = freshDb();
    const owner = makeClient(env, ORIGIN, db);
    await owner.post("/api/auth/signup", validSignup);
    db.sqlite.db.prepare("UPDATE users SET google_sub = 'other-sub'").run();
    googleReturns({ email: "linh@example.com" });
    const client = makeClient(env, ORIGIN, db);
    const callback = await signInWithGoogle(client);
    expect(callback.headers.get("location")).toBe("/signin?error=google_email_in_use");
  });

  describe("from Settings", () => {
    it("links Google to the signed-in user and fills a missing email", async () => {
      googleReturns({ email: "new@example.com" });
      const client = await signedIn("linh.tran", undefined);
      Object.assign(client.env, env);
      const start = await client.get("/api/auth/google/start?link=1");
      const state = new URL(start.headers.get("location")!).searchParams.get("state");
      const callback = await client.get(`/api/auth/google/callback?code=auth-code&state=${state}`);
      expect(callback.headers.get("location")).toBe("/settings?linked=google");
      expect(await (await client.get("/api/me")).json()).toMatchObject({
        user: { username: "linh.tran", email: "new@example.com", hasPassword: true, hasGoogle: true },
      });

      await client.post("/api/auth/signout");
      expect((await signInWithGoogle(client)).headers.get("location")).toBe("/");
    });

    it("keeps an existing email", async () => {
      googleReturns({ email: "other@example.com" });
      const client = makeClient(env);
      await client.post("/api/auth/signup", validSignup);
      const start = await client.get("/api/auth/google/start?link=1");
      const state = new URL(start.headers.get("location")!).searchParams.get("state");
      await client.get(`/api/auth/google/callback?code=auth-code&state=${state}`);
      expect(await (await client.get("/api/me")).json()).toMatchObject({
        user: { email: "linh@example.com", hasGoogle: true },
      });
    });

    it("refuses a Google account that belongs to another user and changes nothing", async () => {
      const db = freshDb();
      googleReturns({});
      const google = makeClient(env, ORIGIN, db);
      await signInWithGoogle(google);
      await google.post("/api/auth/google/complete", { username: "linh.g" });

      const client = makeClient(env, ORIGIN, db);
      await client.post("/api/auth/signup", { ...validSignup, email: "" });
      const start = await client.get("/api/auth/google/start?link=1");
      const state = new URL(start.headers.get("location")!).searchParams.get("state");
      const callback = await client.get(`/api/auth/google/callback?code=auth-code&state=${state}`);
      expect(callback.headers.get("location")).toBe("/settings?error=google_in_use");
      expect(await (await client.get("/api/me")).json()).toMatchObject({ user: { hasGoogle: false, email: null } });
    });

    it("needs a session to start and the same session to finish", async () => {
      const client = makeClient(env);
      expect((await client.get("/api/auth/google/start?link=1")).headers.get("location")).toBe(
        "/settings?error=google_failed",
      );

      googleReturns({ email: "new@example.com" });
      await client.post("/api/auth/signup", validSignup);
      const start = await client.get("/api/auth/google/start?link=1");
      const state = new URL(start.headers.get("location")!).searchParams.get("state");
      await client.post("/api/auth/signout");
      const callback = await client.get(`/api/auth/google/callback?code=auth-code&state=${state}`);
      expect(callback.headers.get("location")).toBe("/settings?error=google_failed");
      expect(client.sqlite.db.prepare("SELECT google_sub FROM users").get()).toEqual({ google_sub: null });
    });
  });
});

describe("set a password (spec 014)", () => {
  async function googleOnly() {
    googleReturns({});
    const client = makeClient(env);
    await signInWithGoogle(client);
    await client.post("/api/auth/google/complete", { username: "linh.g" });
    return client;
  }

  it("lets a Google-only user add a password and then sign in with it", async () => {
    const client = await googleOnly();
    expect((await client.post("/api/auth/password/set", { newPassword: "short" })).status).toBe(400);
    const res = await client.post("/api/auth/password/set", { newPassword: "brand new pass" });
    expect(res.status).toBe(204);
    expect(await (await client.get("/api/me")).json()).toMatchObject({ user: { hasPassword: true, hasGoogle: true } });

    await client.post("/api/auth/signout");
    expect((await client.post("/api/auth/signin", { username: "linh.g", password: "brand new pass" })).status).toBe(200);
    await client.post("/api/auth/signout");
    expect((await signInWithGoogle(client)).headers.get("location")).toBe("/");
  });

  it("refuses a user who already has a password", async () => {
    const client = await googleOnly();
    await client.post("/api/auth/password/set", { newPassword: "brand new pass" });
    const again = await client.post("/api/auth/password/set", { newPassword: "another password" });
    expect(again.status).toBe(400);
    await client.post("/api/auth/signout");
    expect((await client.post("/api/auth/signin", { username: "linh.g", password: "brand new pass" })).status).toBe(200);
  });

  it("needs a session", async () => {
    const client = makeClient(env);
    expect((await client.post("/api/auth/password/set", { newPassword: "brand new pass" })).status).toBe(401);
  });
});
