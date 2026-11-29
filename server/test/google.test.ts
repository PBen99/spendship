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

  it("refuses an email that belongs to a password account and changes nothing", async () => {
    const client = makeClient(env);
    await client.post("/api/auth/signup", validSignup);
    await client.post("/api/auth/signout");
    googleReturns({ email: "LINH@example.com" });

    const callback = await signInWithGoogle(client);
    expect(callback.headers.get("location")).toBe("/signin?error=google_email_in_use");
    expect((await client.get("/api/me")).status).toBe(401);
    const user = client.sqlite.db.prepare("SELECT google_sub FROM users").get();
    expect(user).toEqual({ google_sub: null });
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
