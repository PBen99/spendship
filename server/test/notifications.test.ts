import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTICE_KEEP_MS } from "../src/shared/notifications";
import { equal, makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";
import { openLink, trip } from "./links.test";

type Json = Record<string, any>;
const base = { item: "Ăn tối", category: "food", spentOn: "2026-11-12", status: "ready" };
const json = async (res: Response) => (await res.json()) as Json;
const list = async (c: Client) => json(await c.get("/api/notifications"));

/** Linh's trip (Huy owes Linh 60.000), with Huy joined as an editor and Mai outside the sheet. */
async function setup(env: Json = {}) {
  const db = freshDb();
  const linh = await signedIn("linh.tran", db);
  Object.assign(linh.env, env);
  const { sheet, owner, an, huy } = await trip(linh);
  const huyUser = await signedIn("huy.le", db);
  Object.assign(huyUser.env, env);
  const mai = await signedIn("mai.vo", db);
  const inv = await json(await linh.post(`/api/sheets/${sheet}/participants/${huy}/invite`, { role: "editor" }));
  expect((await huyUser.post(`/api/invites/${inv.invite.token}/claim`, { participantId: huy })).status).toBe(200);
  return { db, linh, huyUser, mai, sheet, owner, an, huy };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("notifications (spec 010)", () => {
  it("tells the owner who joined, and nobody about their own action", async () => {
    const { linh, huyUser, mai, sheet, huy } = await setup();
    const owner = await list(linh);
    expect(owner.unread).toBe(1);
    expect(owner.items[0]).toMatchObject({ kind: "joined", sheetId: sheet, targetId: huy, title: "Huy đã tham gia Trip", sub: "Vai trò: Người chỉnh sửa", read: false });
    expect((await list(huyUser)).items).toEqual([]);
    expect((await list(mai)).items).toEqual([]);
  });

  it("tells members with a share or who paid about a new Ready expense, not about drafts", async () => {
    const { linh, huyUser, mai, sheet, owner, an, huy } = await setup();
    const res = await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 100000, paidBy: owner, split: equal(owner, huy) });
    const id = (await json(res)).expense.id;
    const huyList = await list(huyUser);
    expect(huyList.items).toHaveLength(1);
    expect(huyList.items[0]).toMatchObject({ kind: "expense", targetId: id, title: "Linh Tran đã thêm Ăn tối", sub: "Phần của bạn 50.000 ₫ · Trip" });

    // Huy pays but has no share: he is told he paid. An has no account, Mai is not in the sheet.
    await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "Kem", amount: 20000, paidBy: huy, split: equal(owner, an) });
    expect((await list(huyUser)).items[0]).toMatchObject({ title: "Linh Tran đã thêm Kem", sub: "Bạn đã trả · Trip" });
    // A share-less member who did not pay hears nothing.
    await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "Nước", amount: 10000, paidBy: owner, split: equal(owner, an) });
    expect((await list(huyUser)).items).toHaveLength(2);
    expect((await list(mai)).items).toEqual([]);

    // A draft says nothing; it does once it becomes Ready, through the form or the status action.
    const draft = (await json(await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "Vé", status: "draft", amount: 40000, split: equal(owner, huy) }))).expense.id;
    expect((await list(huyUser)).items).toHaveLength(2);
    expect((await linh.patch(`/api/expenses/${draft}`, { ...base, item: "Vé", amount: 40000, split: equal(owner, huy) })).status).toBe(200);
    expect((await list(huyUser)).items[0]).toMatchObject({ targetId: draft, title: "Linh Tran đã thêm Vé", sub: "Phần của bạn 20.000 ₫ · Trip" });
    const other = (await json(await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "Bia", status: "draft", amount: 30000, split: equal(owner, huy) }))).expense.id;
    expect((await linh.post(`/api/expenses/${other}/status`, { to: "ready" })).status).toBe(200);
    expect((await list(huyUser)).items[0]).toMatchObject({ targetId: other, title: "Linh Tran đã thêm Bia" });
    // Editing a Ready expense says nothing.
    await linh.patch(`/api/expenses/${id}`, { ...base, amount: 120000, paidBy: owner, split: equal(owner, huy) });
    expect((await list(huyUser)).items).toHaveLength(4);
  });

  it("says nothing in a personal sheet, and nothing to a member who has left", async () => {
    const { linh, huyUser, sheet, owner, huy } = await setup();
    const own = (await json(await huyUser.post("/api/sheets", { name: "Riêng", currency: "VND" }))).sheet.id;
    await huyUser.post(`/api/sheets/${own}/expenses`, { ...base, amount: 5000 });
    expect((await list(huyUser)).items).toEqual([]);
    expect((await huyUser.post(`/api/sheets/${sheet}/leave`)).status).toBe(204);
    await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 100000, paidBy: owner, split: equal(owner, huy) });
    expect((await list(huyUser)).items).toEqual([]);
  });

  it("tells the receiver of a claim, from a member or the read-only link", async () => {
    const { linh, huyUser, db, sheet, owner } = await setup();
    expect((await huyUser.post(`/api/sheets/${sheet}/claims`, { toParticipantId: owner, amount: 30000 })).status).toBe(201);
    expect((await list(linh)).items[0]).toMatchObject({ kind: "claim", title: "Huy báo đã trả bạn 30.000 ₫", sub: "Xác nhận để tất toán số dư · Trip" });

    // A guest claim for An's spot (An owes nothing, so use the trip's Huy-free case: a new name-only person).
    const people = (await json(await linh.post(`/api/sheets/${sheet}/participants`, { name: "Bình" }))).participant.id as string;
    await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "Xe", amount: 20000, paidBy: owner, split: equal(owner, people) });
    const { link } = await openLink(linh, sheet);
    const guest = makeClient({}, undefined, db);
    expect((await guest.post(`/api/view/${link.token}/claims`, { participantId: people, amount: 10000 })).status).toBe(201);
    expect((await list(linh)).items[0]).toMatchObject({ kind: "claim", title: "Bình báo đã trả bạn 10.000 ₫" });
  });

  it("tells the payer and the receiver of a payment, apart from whoever recorded it", async () => {
    const { linh, huyUser, sheet, owner, huy } = await setup();
    const res = await linh.post(`/api/sheets/${sheet}/payments`, { from: huy, to: owner, amount: 60000, method: "bank", paidOn: "2026-11-20" });
    expect(res.status).toBe(201);
    const pay = (await json(res)).payment.id;
    expect((await list(huyUser)).items[0]).toMatchObject({ kind: "payment", targetId: pay, title: "Bạn đã trả Linh Tran 60.000 ₫", sub: "Thanh toán · Trip" });
    expect((await list(linh)).items.filter((n: Json) => n.kind === "payment")).toEqual([]);
  });

  it("tells the person whose version was replaced by \"Giữ bản của bạn\"", async () => {
    const { linh, huyUser, sheet, owner, huy } = await setup();
    const id = (await json(await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 100000, paidBy: owner, split: equal(owner, huy) }))).expense.id;
    await huyUser.patch(`/api/expenses/${id}`, { ...base, amount: 150000, paidBy: owner, split: equal(owner, huy) });
    const seen = (await json(await linh.get(`/api/expenses/${id}`))).expense.updatedAt;
    const res = await linh.patch(`/api/expenses/${id}`, { ...base, amount: 120000, paidBy: owner, split: equal(owner, huy), baseUpdatedAt: seen, kept: true });
    expect(res.status).toBe(200);
    expect((await list(huyUser)).items[0]).toMatchObject({ kind: "kept", targetId: id, title: "Linh Tran đã giữ bản của mình cho Ăn tối", sub: "120.000 ₫ · Trip" });
    // Without a change, or over one's own version, nobody is told.
    await linh.patch(`/api/expenses/${id}`, { ...base, amount: 130000, paidBy: owner, split: equal(owner, huy), kept: true });
    expect((await list(huyUser)).items.filter((n: Json) => n.kind === "kept")).toHaveLength(1);
  });

  it("lists newest first, marks read by id or all, and keeps 90 days", async () => {
    const { linh, huyUser, sheet, owner, huy } = await setup();
    for (const item of ["A", "B", "C"]) {
      await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item, amount: 10000, paidBy: owner, split: equal(owner, huy) });
    }
    const first = await list(huyUser);
    expect(first.items.map((n: Json) => n.title)).toEqual(["Linh Tran đã thêm C", "Linh Tran đã thêm B", "Linh Tran đã thêm A"]);
    expect(first.unread).toBe(3);
    expect((await huyUser.post("/api/notifications/read", { ids: [first.items[0].id] })).status).toBe(204);
    const after = await list(huyUser);
    expect(after.unread).toBe(2);
    expect(after.items[0].read).toBe(true);
    // Someone else's ids change nothing.
    await linh.post("/api/notifications/read", { ids: [first.items[1].id] });
    expect((await list(huyUser)).unread).toBe(2);
    expect((await huyUser.post("/api/notifications/read", { ids: "x" })).status).toBe(400);
    expect((await huyUser.post("/api/notifications/read", { all: true })).status).toBe(204);
    expect((await list(huyUser)).unread).toBe(0);

    // Old ones are hidden and deleted with the next write for that user.
    huyUser.sqlite.db.prepare("UPDATE notifications SET created_at = created_at - ?").run(NOTICE_KEEP_MS + 1000);
    expect((await list(huyUser)).items).toEqual([]);
    await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "D", amount: 10000, paidBy: owner, split: equal(owner, huy) });
    const users = huyUser.sqlite.db.prepare("SELECT COUNT(*) AS n FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.username = 'huy.le'").get() as { n: number };
    expect(users.n).toBe(1);
  });

  it("needs a session", async () => {
    const anon = makeClient();
    expect((await anon.get("/api/notifications")).status).toBe(401);
    expect((await anon.post("/api/notifications/read", { all: true })).status).toBe(401);
  });
});

/** A VAPID key pair as the Worker secrets hold it. */
async function vapid() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { VAPID_PRIVATE_KEY: JSON.stringify(jwk), VAPID_PUBLIC_KEY: Buffer.from(raw).toString("base64url") };
}

/** A browser subscription: a real P-256 key and auth secret, so the payload can be encrypted. */
async function browserSubscription(endpoint: string) {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { endpoint, keys: { p256dh: Buffer.from(raw).toString("base64url"), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url") } };
}

describe("Web Push (spec 010)", () => {
  it("serves the public key, and saves and removes a device's subscription", async () => {
    const keys = await vapid();
    const linh = await signedIn();
    Object.assign(linh.env, keys);
    expect(await json(await linh.get("/api/push/key"))).toEqual({ key: keys.VAPID_PUBLIC_KEY });
    const sub = await browserSubscription("https://push.example/abc");
    expect((await linh.request("/api/push/subscription", { method: "PUT", body: sub })).status).toBe(204);
    expect((await linh.request("/api/push/subscription", { method: "PUT", body: sub })).status).toBe(204);
    expect(linh.sqlite.db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").get()).toMatchObject({ n: 1 });
    expect((await linh.request("/api/push/subscription", { method: "PUT", body: { ...sub, endpoint: "http://x" } })).status).toBe(400);
    expect((await linh.request("/api/push/subscription", { method: "DELETE", body: { endpoint: sub.endpoint } })).status).toBe(204);
    expect(linh.sqlite.db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").get()).toMatchObject({ n: 0 });
    expect((await makeClient().get("/api/push/key")).status).toBe(401);
  });

  it("pushes each stored notification to the receiver's devices and drops gone subscriptions", async () => {
    const keys = await vapid();
    const { linh, huyUser, sheet, owner, huy } = await setup(keys);
    const live = await browserSubscription("https://push.example/live");
    const gone = await browserSubscription("https://push.example/gone");
    await huyUser.request("/api/push/subscription", { method: "PUT", body: live });
    await huyUser.request("/api/push/subscription", { method: "PUT", body: gone });
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      sent.push(url);
      expect(new Headers(init.headers).get("authorization")).toMatch(/^vapid t=/);
      return new Response(null, { status: url.endsWith("gone") ? 410 : 201 });
    });
    const res = await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 100000, paidBy: owner, split: equal(owner, huy) });
    expect(res.status).toBe(201);
    await linh.settle();
    expect(sent.sort()).toEqual(["https://push.example/gone", "https://push.example/live"]);
    expect(huyUser.sqlite.db.prepare("SELECT endpoint FROM push_subscriptions").all()).toEqual([{ endpoint: live.endpoint }]);
  });

  it("a failing push service does not fail the request", async () => {
    const keys = await vapid();
    const { linh, huyUser, sheet, owner, huy } = await setup(keys);
    await huyUser.request("/api/push/subscription", { method: "PUT", body: await browserSubscription("https://push.example/x") });
    vi.stubGlobal("fetch", async () => {
      throw new Error("down");
    });
    const res = await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 100000, paidBy: owner, split: equal(owner, huy) });
    expect(res.status).toBe(201);
    await linh.settle();
    expect((await list(huyUser)).items).toHaveLength(1);
  });
});
