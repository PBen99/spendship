import { afterEach, describe, expect, it, vi } from "vitest";
import { searchKey } from "../src/shared/friends";
import { signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
const json = async (res: Response) => (await res.json()) as Json;
const idOf = async (c: Client) => (await json(await c.get("/api/me"))).user.id as string;
const friendsOf = async (c: Client) => json(await c.get("/api/friends"));
const notices = async (c: Client) => (await json(await c.get("/api/notifications"))).items as Json[];
const search = async (c: Client, q: string) => (await json(await c.get(`/api/users/search?q=${encodeURIComponent(q)}`))).people as Json[];
const suggestions = async (c: Client) => (await json(await c.get("/api/friends/suggestions"))).people as Json[];
const ask = (c: Client, userId: string) => c.post("/api/friends/requests", { userId });

/** Linh, Huy and Mai, each signed in on the same database. */
async function three() {
  const db = freshDb();
  const linh = await signedIn("linh.tran", db);
  const huy = await signedIn("huy.le", db);
  const mai = await signedIn("mai.vo", db);
  await huy.patch("/api/me/profile", { displayName: "Huy Lê" });
  await mai.patch("/api/me/profile", { displayName: "Mai Võ" });
  return { db, linh, huy, mai, ids: { linh: await idOf(linh), huy: await idOf(huy), mai: await idOf(mai) } };
}

afterEach(() => vi.useRealTimers());

describe("searchKey", () => {
  it("drops case and Vietnamese accents", () => {
    expect(searchKey("  Tuấn   Đỗ ")).toBe("tuan do");
  });
});

describe("friend requests (spec 019)", () => {
  it("sends a request with a notification, and accepting makes friends both ways", async () => {
    const { linh, huy, ids } = await three();
    expect(await json(await ask(linh, ids.huy))).toEqual({ state: "sent" });
    const got = await friendsOf(huy);
    expect(got.received).toHaveLength(1);
    expect(got.received[0]).toMatchObject({ userId: ids.linh, displayName: "Linh Tran", username: "linh.tran", state: "received" });
    expect((await friendsOf(linh)).sent[0]).toMatchObject({ userId: ids.huy, state: "sent" });
    expect(await json(await huy.get("/api/friends/requests/count"))).toEqual({ received: 1 });
    expect((await notices(huy))[0]).toMatchObject({ kind: "friend_request", sheetId: null, targetId: ids.linh, title: "Linh Tran muốn kết bạn với bạn", sub: "@linh.tran" });

    expect(await json(await huy.post(`/api/friends/requests/${ids.linh}/accept`))).toEqual({ state: "friends" });
    expect((await friendsOf(linh)).friends.map((p: Json) => p.userId)).toEqual([ids.huy]);
    expect((await friendsOf(huy)).friends.map((p: Json) => p.userId)).toEqual([ids.linh]);
    expect((await friendsOf(huy)).received).toEqual([]);
    expect((await notices(linh))[0]).toMatchObject({ kind: "friend_accepted", title: "Huy Lê đã chấp nhận lời mời kết bạn", sub: "@huy.le" });
  });

  it("makes friends at once when the other already sent one", async () => {
    const { linh, huy, ids } = await three();
    await ask(linh, ids.huy);
    expect(await json(await ask(huy, ids.linh))).toEqual({ state: "friends" });
    expect((await friendsOf(linh)).friends).toHaveLength(1);
    expect((await notices(linh)).map((n) => n.kind)).toEqual(["friend_accepted"]);
  });

  it("answers a repeat send with the current state and no second notification", async () => {
    const { linh, huy, ids } = await three();
    await ask(linh, ids.huy);
    expect(await json(await ask(linh, ids.huy))).toEqual({ state: "sent" });
    expect(await notices(huy)).toHaveLength(1);
  });

  it("refuses the user themself and unknown users", async () => {
    const { linh, ids } = await three();
    expect((await ask(linh, ids.linh)).status).toBe(400);
    expect((await linh.post("/api/blocks", { userId: ids.linh })).status).toBe(400);
    expect((await linh.post("/api/friends/hidden", { userId: ids.linh })).status).toBe(400);
    const res = await ask(linh, "nobody");
    expect(res.status).toBe(404);
    expect(await json(res)).toEqual({ error: "not_found" });
  });

  it("declines and withdraws without telling anyone", async () => {
    const { linh, huy, mai, ids } = await three();
    await ask(linh, ids.huy);
    expect((await huy.post(`/api/friends/requests/${ids.linh}/decline`)).status).toBe(204);
    expect((await friendsOf(linh)).sent).toEqual([]);
    expect(await notices(linh)).toEqual([]);
    expect((await huy.post(`/api/friends/requests/${ids.linh}/accept`)).status).toBe(409);

    await ask(linh, ids.mai);
    expect((await linh.delete(`/api/friends/requests/${ids.mai}`)).status).toBe(204);
    expect((await friendsOf(mai)).received).toEqual([]);
    expect((await notices(mai))[0]).toMatchObject({ kind: "friend_request", read: true });
    expect(await json(await mai.post(`/api/friends/requests/${ids.linh}/accept`))).toEqual({ error: "gone" });
    // May be sent again later.
    expect(await json(await ask(linh, ids.huy))).toEqual({ state: "sent" });
  });

  it("allows 30 requests per Vietnam day", async () => {
    const db = freshDb();
    const linh = await signedIn("linh.tran", db);
    const others: string[] = [];
    for (let i = 0; i < 31; i++) others.push(await idOf(await signedIn(`user.${i}`, db)));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00+07:00"));
    for (let i = 0; i < 30; i++) expect((await ask(linh, others[i])).status).toBe(200);
    // Withdrawing does not give a send back.
    await linh.delete(`/api/friends/requests/${others[0]}`);
    const res = await ask(linh, others[30]);
    expect(res.status).toBe(429);
    expect(await json(res)).toEqual({ error: "limit" });
    vi.setSystemTime(new Date("2026-12-09T00:01:00+07:00"));
    expect((await ask(linh, others[30])).status).toBe(200);
  });

  it("unfriends on both sides", async () => {
    const { linh, huy, ids } = await three();
    await ask(linh, ids.huy);
    await huy.post(`/api/friends/requests/${ids.linh}/accept`);
    expect((await huy.delete(`/api/friends/${ids.linh}`)).status).toBe(204);
    expect((await friendsOf(linh)).friends).toEqual([]);
    expect((await friendsOf(huy)).friends).toEqual([]);
  });

  it("blocks: ends friendship and requests, hides both ways, looks like an unknown user", async () => {
    const { linh, huy, mai, ids } = await three();
    await ask(linh, ids.huy);
    await huy.post(`/api/friends/requests/${ids.linh}/accept`);
    await ask(mai, ids.linh);
    await huy.patch("/api/me/profile", { visibility: "public" });

    expect((await linh.post("/api/blocks", { userId: ids.huy })).status).toBe(204);
    expect((await linh.post("/api/blocks", { userId: ids.mai })).status).toBe(204);
    const list = await friendsOf(linh);
    expect(list).toMatchObject({ friends: [], received: [], sent: [], blocked: 2 });
    expect((await friendsOf(huy)).friends).toEqual([]);

    const blocked = await ask(huy, ids.linh);
    expect(blocked.status).toBe(404);
    expect(await json(blocked)).toEqual({ error: "not_found" });
    expect((await ask(linh, ids.huy)).status).toBe(404);
    expect(await search(linh, "huy.le")).toEqual([]);
    expect(await search(huy, "linh.tran")).toEqual([]);

    expect((await json(await linh.get("/api/blocks"))).people.map((p: Json) => p.userId).sort()).toEqual([ids.huy, ids.mai].sort());
    expect((await linh.delete(`/api/blocks/${ids.huy}`)).status).toBe(204);
    expect((await friendsOf(linh)).friends).toEqual([]);
    expect((await ask(huy, ids.linh)).status).toBe(200);
  });

  it("never sends another user's email", async () => {
    const db = freshDb();
    const linh = await signedIn("linh.tran", db);
    const { makeClient } = await import("./client");
    const tuan = makeClient({}, undefined, db);
    await tuan.post("/api/auth/signup", { displayName: "Tuấn", username: "tuan", email: "tuan@example.com", password: "correct horse" });
    await tuan.patch("/api/me/profile", { visibility: "public" });
    const tuanId = await idOf(tuan);
    await ask(tuan, await idOf(linh));
    const bodies = [
      await (await linh.get("/api/friends")).text(),
      await (await linh.get("/api/users/search?q=tuan")).text(),
      await (await linh.get("/api/friends/suggestions")).text(),
    ];
    expect(bodies[1]).toContain(tuanId);
    for (const b of bodies) expect(b).not.toContain("tuan@example.com");
  });
});

describe("search and suggestions (spec 019)", () => {
  it("finds public accounts by name or part of the username, unlisted only by exact username, private never", async () => {
    const { linh, huy, mai, ids } = await three();
    await huy.patch("/api/me/profile", { displayName: "Tuấn Lê", visibility: "public" });
    expect((await search(linh, "tuan")).map((p) => p.userId)).toEqual([ids.huy]);
    expect((await search(linh, "TUẤN")).map((p) => p.userId)).toEqual([ids.huy]);
    expect((await search(linh, "huy.")).map((p) => p.userId)).toEqual([ids.huy]);

    // Mai is unlisted (the default): only her exact username, with "@" and case ignored.
    expect(await search(linh, "mai")).toEqual([]);
    expect(await search(linh, "Mai Võ")).toEqual([]);
    expect((await search(linh, " @Mai.Vo ")).map((p) => p.userId)).toEqual([ids.mai]);

    await mai.patch("/api/me/profile", { visibility: "private" });
    expect(await search(linh, "mai.vo")).toEqual([]);
    // Never oneself; under two characters nothing; LIKE wildcards are plain text.
    expect(await search(huy, "huy.le")).toEqual([]);
    expect(await search(linh, "t")).toEqual([]);
    expect(await search(linh, "%%")).toEqual([]);
    expect(await search(linh, "__")).toEqual([]);
  });

  it("shows the relation state in results", async () => {
    const { linh, huy, ids } = await three();
    await ask(linh, ids.huy);
    expect((await search(linh, "huy.le"))[0]).toMatchObject({ state: "sent" });
    expect((await search(huy, "linh.tran"))[0]).toMatchObject({ state: "received" });
  });

  it("suggests sheet-mates first in any mode, then random public users, at most 10", async () => {
    const db = freshDb();
    const linh = await signedIn("linh.tran", db);
    const huy = await signedIn("huy.le", db);
    await huy.patch("/api/me/profile", { visibility: "private" });
    const huyId = await idOf(huy);
    // Huy joins Linh's sheet "Trip".
    const res = await linh.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["Huy"] });
    const sheet = (await json(res)).sheet.id;
    const people = (await json(await linh.get(`/api/sheets/${sheet}/participants`))).participants as Json[];
    const spot = people.find((p) => p.name === "Huy")!.id;
    const inv = await json(await linh.post(`/api/sheets/${sheet}/participants/${spot}/invite`, { role: "editor" }));
    expect((await huy.post(`/api/invites/${inv.invite.token}/claim`, { participantId: spot })).status).toBe(200);

    const publics: string[] = [];
    for (let i = 0; i < 12; i++) {
      const u = await signedIn(`pub.${i}`, db);
      await u.patch("/api/me/profile", { visibility: "public" });
      publics.push(await idOf(u));
    }
    const unlisted = await idOf(await signedIn("quiet.one", db));

    const list = await suggestions(linh);
    expect(list).toHaveLength(10);
    expect(list[0]).toMatchObject({ userId: huyId, shared: "Chung sổ Trip" });
    expect(list.slice(1).every((p) => publics.includes(p.userId))).toBe(true);
    expect(list.some((p) => p.userId === unlisted)).toBe(false);

    // Hidden, friends, pending and blocked people are left out.
    await linh.post("/api/friends/hidden", { userId: huyId });
    await ask(linh, publics[0]);
    await linh.post("/api/blocks", { userId: publics[1] });
    for (let i = 0; i < 5; i++) {
      const ids = (await suggestions(linh)).map((p) => p.userId);
      expect(ids).not.toContain(huyId);
      expect(ids).not.toContain(publics[0]);
      expect(ids).not.toContain(publics[1]);
      expect(ids).toHaveLength(10);
    }
    // Huy is private: hidden or not, search never finds him.
    expect(await search(linh, "huy.le")).toEqual([]);
  });
});

describe("visibility on the profile (spec 019)", () => {
  it("defaults to unlisted, saves a new mode and refuses an unknown one", async () => {
    const linh = await signedIn();
    expect((await json(await linh.get("/api/me"))).user.visibility).toBe("unlisted");
    const res = await linh.patch("/api/me/profile", { visibility: "public" });
    expect((await json(res)).user.visibility).toBe("public");
    expect((await json(await linh.get("/api/me"))).user.visibility).toBe("public");
    const bad = await linh.patch("/api/me/profile", { visibility: "secret" });
    expect(bad.status).toBe(400);
    expect((await json(bad)).errors).toHaveProperty("visibility");
  });
});
