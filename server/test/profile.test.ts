import { describe, expect, it } from "vitest";
import { AVATAR_MAX_BYTES, imageType } from "../src/routes/profile";
import { makeClient, sharedSheet, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;

/** A tiny body that starts like a WebP file, padded to `size` bytes. */
function webp(size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  bytes.set(new TextEncoder().encode("WEBP"), 8);
  return bytes;
}

const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

const upload = (c: Client, body: Uint8Array, type = "image/webp") =>
  c.request("/api/me/avatar", { method: "PUT", body, headers: { "content-type": type } });

const me = async (c: Client) => ((await (await c.get("/api/me")).json()) as Json).user;

describe("imageType", () => {
  it("knows WebP and JPEG by their first bytes", () => {
    expect(imageType(webp())).toBe("image/webp");
    expect(imageType(jpeg())).toBe("image/jpeg");
    expect(imageType(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(imageType(new Uint8Array())).toBeNull();
  });
});

describe("avatar API", () => {
  it("stores, serves, replaces and removes the picture", async () => {
    const client = await signedIn();
    expect((await me(client)).avatarUrl).toBeNull();

    const put = await upload(client, webp());
    expect(put.status).toBe(200);
    const first = ((await put.json()) as Json).avatarUrl as string;
    expect(first).toMatch(/^\/api\/avatars\/[0-9a-f-]+\/\d+$/);
    expect((await me(client)).avatarUrl).toBe(first);

    const got = await client.get(first);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/webp");
    expect(got.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(webp());

    const second = ((await (await upload(client, jpeg(), "image/jpeg")).json()) as Json).avatarUrl as string;
    expect(second).not.toBe(first);
    expect((await client.get(first)).status).toBe(404);
    expect((await client.get(second)).headers.get("content-type")).toBe("image/jpeg");

    expect((await client.delete("/api/me/avatar")).status).toBe(204);
    expect((await me(client)).avatarUrl).toBeNull();
    expect((await client.get(second)).status).toBe(404);
  });

  it("returns the picture with the user after signing in", async () => {
    const client = await signedIn();
    const url = ((await (await upload(client, webp())).json()) as Json).avatarUrl;
    await client.post("/api/auth/signout");
    const res = await client.post("/api/auth/signin", { username: "linh.tran", password: "correct horse" });
    expect(((await res.json()) as Json).user.avatarUrl).toBe(url);
  });

  it("refuses a picture over 100 KB or that is not WebP or JPEG", async () => {
    const client = await signedIn();
    expect((await upload(client, webp(AVATAR_MAX_BYTES + 1))).status).toBe(413);
    expect((await upload(client, new TextEncoder().encode("<svg onload=alert(1)>"), "image/webp")).status).toBe(415);
    expect((await me(client)).avatarUrl).toBeNull();
    expect((await upload(client, webp(AVATAR_MAX_BYTES))).status).toBe(200);
  });

  it("lets other signed-in users see it, but not visitors", async () => {
    const db = freshDb();
    const owner = await signedIn("linh.tran", db);
    const other = await signedIn("other.two", db);
    const url = ((await (await upload(owner, webp())).json()) as Json).avatarUrl;
    expect((await other.get(url)).status).toBe(200);
    expect((await makeClient({}, undefined, db).get(url)).status).toBe(401);
  });

  it("needs a session and the app's own origin", async () => {
    expect((await upload(makeClient(), webp())).status).toBe(401);
    expect((await makeClient().delete("/api/me/avatar")).status).toBe(401);
    const client = await signedIn();
    const res = await client.request("/api/me/avatar", {
      method: "PUT",
      body: webp(),
      headers: { "content-type": "image/webp", origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });
});

describe("profile API", () => {
  it("changes the display name and username", async () => {
    const client = await signedIn();
    const res = await client.patch("/api/me/profile", { displayName: "  Linh Nguyen ", username: "Linh.N" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Json).user).toMatchObject({ displayName: "Linh Nguyen", username: "linh.n" });
    expect(await me(client)).toMatchObject({ displayName: "Linh Nguyen", username: "linh.n" });
  });

  it("keeps the session and signs in with the new username only", async () => {
    const client = await signedIn();
    await client.patch("/api/me/profile", { username: "linh.new" });
    expect((await client.get("/api/me")).status).toBe(200);
    await client.post("/api/auth/signout");
    const old = await client.post("/api/auth/signin", { username: "linh.tran", password: "correct horse" });
    expect(old.status).toBe(401);
    const fresh = await client.post("/api/auth/signin", { username: "linh.new", password: "correct horse" });
    expect(fresh.status).toBe(200);
  });

  it("accepts the user's own username and refuses one taken by someone else", async () => {
    const db = freshDb();
    const client = await signedIn("linh.tran", db);
    await signedIn("huy.le", db);
    expect((await client.patch("/api/me/profile", { username: "linh.tran", displayName: "Linh" })).status).toBe(200);
    const taken = await client.patch("/api/me/profile", { username: "HUY.LE" });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toEqual({ errors: { username: "@huy.le đã có người dùng." } });
  });

  it("checks the sign-up rules", async () => {
    const client = await signedIn();
    const res = await client.patch("/api/me/profile", { displayName: " ", username: "ab" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ errors: { displayName: "Nhập tên của bạn.", username: "Tối thiểu 3 ký tự." } });
    const long = await client.patch("/api/me/profile", { displayName: "x".repeat(51) });
    expect(await long.json()).toEqual({ errors: { displayName: "Tối đa 50 ký tự." } });
  });

  it("renames the owner participant, except where the name is taken in that sheet", async () => {
    const client = await signedIn();
    const { sheet, owner } = await sharedSheet(client);
    await client.post("/api/sheets", { name: "Solo", currency: "VND" });
    await client.patch("/api/me/profile", { displayName: "Linh Nguyen" });
    const names = client.sqlite.db
      .prepare("SELECT name FROM participants WHERE role = 'owner' ORDER BY name")
      .all() as { name: string }[];
    expect(names.map((n) => n.name)).toEqual(["Linh Nguyen", "Linh Nguyen"]);

    await client.patch("/api/me/profile", { displayName: "an" });
    const inTrip = client.sqlite.db.prepare("SELECT name FROM participants WHERE id = ?").get(owner) as { name: string };
    expect(inTrip.name).toBe("Linh Nguyen");
    expect(sheet).toBeTruthy();
  });

  it("needs a session", async () => {
    expect((await makeClient().patch("/api/me/profile", { displayName: "X" })).status).toBe(401);
  });
});
