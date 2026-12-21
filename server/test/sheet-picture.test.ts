import { describe, expect, it } from "vitest";
import { AVATAR_MAX_BYTES } from "../src/routes/profile";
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

const upload = (c: Client, sheet: string, body: Uint8Array, type = "image/webp") =>
  c.request(`/api/sheets/${sheet}/picture`, { method: "PUT", body, headers: { "content-type": type } });

const json = async (res: Response) => (await res.json()) as Json;

const sheetOf = async (c: Client, id: string) => (await json(await c.get(`/api/sheets/${id}`))).sheet as Json;

/** Linh's shared sheet with Huy joined as `role`, and Mai outside it, on one database. */
async function setup(role = "editor") {
  const db = freshDb();
  const linh = await signedIn("linh.tran", db);
  const { sheet, huy } = await sharedSheet(linh);
  const huyUser = await signedIn("huy.le", db);
  const mai = await signedIn("mai.vo", db);
  const invite = (await json(await linh.post(`/api/sheets/${sheet}/participants/${huy}/invite`, { role }))).invite as Json;
  expect((await huyUser.post(`/api/invites/${invite.token}/claim`, { participantId: huy })).status).toBe(200);
  return { db, linh, huyUser, mai, sheet };
}

describe("sheet picture (spec 025)", () => {
  it("stores, serves, replaces and removes the picture", async () => {
    const linh = await signedIn();
    const { sheet } = await sharedSheet(linh);
    expect((await sheetOf(linh, sheet)).pictureUrl).toBeNull();
    const before = (await sheetOf(linh, sheet)).activityAt;

    const put = await upload(linh, sheet, webp());
    expect(put.status).toBe(200);
    const first = (await json(put)).pictureUrl as string;
    expect(first).toMatch(new RegExp(`^/api/sheets/${sheet}/picture/\\d+$`));
    expect((await sheetOf(linh, sheet)).pictureUrl).toBe(first);
    expect((await sheetOf(linh, sheet)).activityAt).toBe(before);
    const list = (await json(await linh.get("/api/sheets?month=2026-12"))).sheets as Json[];
    expect(list.find((s) => s.id === sheet)?.pictureUrl).toBe(first);

    const got = await linh.get(first);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/webp");
    expect(got.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(webp());

    const second = (await json(await upload(linh, sheet, jpeg(), "image/jpeg"))).pictureUrl as string;
    expect(second).not.toBe(first);
    expect((await linh.get(first)).status).toBe(404);
    expect((await linh.get(second)).headers.get("content-type")).toBe("image/jpeg");

    expect((await linh.delete(`/api/sheets/${sheet}/picture`)).status).toBe(204);
    expect((await sheetOf(linh, sheet)).pictureUrl).toBeNull();
    expect((await linh.get(second)).status).toBe(404);
  });

  it("refuses a picture over 100 KB or that is not WebP or JPEG", async () => {
    const linh = await signedIn();
    const { sheet } = await sharedSheet(linh);
    expect((await upload(linh, sheet, webp(AVATAR_MAX_BYTES + 1))).status).toBe(413);
    expect((await upload(linh, sheet, new TextEncoder().encode("<svg onload=alert(1)>"))).status).toBe(415);
    expect((await sheetOf(linh, sheet)).pictureUrl).toBeNull();
    expect((await upload(linh, sheet, webp(AVATAR_MAX_BYTES))).status).toBe(200);
  });

  it("shows it to members only, and only the owner changes it", async () => {
    const { linh, huyUser, mai, sheet, db } = await setup("editor");
    const url = (await json(await upload(linh, sheet, webp()))).pictureUrl as string;
    expect((await sheetOf(huyUser, sheet)).pictureUrl).toBe(url);
    expect((await huyUser.get(url)).status).toBe(200);
    expect((await mai.get(url)).status).toBe(404);
    expect((await makeClient({}, undefined, db).get(url)).status).toBe(401);

    expect((await upload(huyUser, sheet, jpeg(), "image/jpeg")).status).toBe(403);
    expect((await huyUser.delete(`/api/sheets/${sheet}/picture`)).status).toBe(403);
    expect((await upload(mai, sheet, jpeg(), "image/jpeg")).status).toBe(404);
    expect((await sheetOf(linh, sheet)).pictureUrl).toBe(url);
  });

  it("refuses a viewer, a visitor and another origin", async () => {
    const { linh, huyUser, sheet, db } = await setup("viewer");
    expect((await upload(huyUser, sheet, webp())).status).toBe(403);
    expect((await upload(makeClient({}, undefined, db), sheet, webp())).status).toBe(401);
    const res = await linh.request(`/api/sheets/${sheet}/picture`, {
      method: "PUT",
      body: webp(),
      headers: { "content-type": "image/webp", origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
  });

  it("goes with the sheet when it is deleted", async () => {
    const linh = await signedIn();
    const { sheet } = await sharedSheet(linh);
    await upload(linh, sheet, webp());
    expect((await linh.delete(`/api/sheets/${sheet}`)).status).toBe(204);
    const left = linh.sqlite.db.prepare("SELECT COUNT(*) AS n FROM sheet_pictures").get() as { n: number };
    expect(left.n).toBe(0);
  });
});
