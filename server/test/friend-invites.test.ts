// Spec 022: inviting friends into a sheet.
import { describe, expect, it } from "vitest";
import { insertExpense, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
const json = async (res: Response) => (await res.json()) as Json;
const idOf = async (c: Client) => (await json(await c.get("/api/me"))).user.id as string;
const people = async (c: Client, sheet: string) => (await json(await c.get(`/api/sheets/${sheet}/participants`))).participants as Json[];
const notices = async (c: Client) => (await json(await c.get("/api/notifications"))).items as Json[];
const sheetInvites = async (c: Client) => (await json(await c.get("/api/friends"))).sheetInvites as Json[];

/** Linh (owner), Huy (her friend) and Mai (not a friend), on one database. */
async function setup() {
  const db = freshDb();
  const linh = await signedIn("linh.tran", db);
  const huy = await signedIn("huy.le", db);
  const mai = await signedIn("mai.vo", db);
  await huy.patch("/api/me/profile", { displayName: "Huy Lê" });
  await mai.patch("/api/me/profile", { displayName: "Mai Võ" });
  const ids = { linh: await idOf(linh), huy: await idOf(huy), mai: await idOf(mai) };
  await linh.post("/api/friends/requests", { userId: ids.huy });
  await huy.post(`/api/friends/requests/${ids.linh}/accept`);
  const res = await linh.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An"] });
  const sheet = (await json(res)).sheet.id as string;
  return { linh, huy, mai, ids, sheet };
}

/** The token of Huy's newest `sheet_invite`. */
async function tokenFor(c: Client): Promise<string> {
  const n = (await notices(c)).find((x) => x.kind === "sheet_invite");
  if (!n) throw new Error("no sheet_invite");
  return n.targetId as string;
}

describe("inviting a friend from Thành viên", () => {
  it("adds an invited spot named after the friend and notifies them", async () => {
    const { linh, huy, ids, sheet } = await setup();
    const res = await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    expect(res.status).toBe(201);
    expect((await json(res)).participant).toMatchObject({
      name: "Huy Lê",
      invited: true,
      invitedUser: { userId: ids.huy, displayName: "Huy Lê", username: "huy.le" },
    });
    const spot = (await people(linh, sheet)).find((p) => p.name === "Huy Lê")!;
    expect(spot).toMatchObject({ role: null, userId: null, invited: true, invitedUser: { userId: ids.huy } });

    const [n] = await notices(huy);
    expect(n).toMatchObject({ kind: "sheet_invite", sheetId: sheet, title: "Linh Tran mời bạn vào Trip", sub: "Vai trò: Người chỉnh sửa" });
    expect(await sheetInvites(huy)).toEqual([
      expect.objectContaining({ token: n!.targetId, sheetName: "Trip", ownerName: "Linh Tran", role: "editor" }),
    ]);
    // The navigation counts it with the friend requests.
    expect(await json(await huy.get("/api/friends/requests/count"))).toEqual({ received: 1 });
  });

  it("refuses someone who is not a friend, someone blocked, a member and a second invite", async () => {
    const { linh, huy, mai, ids, sheet } = await setup();
    expect(await json(await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.mai }))).toEqual({ error: "not_friend" });
    expect((await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.linh })).status).toBe(404);

    const first = await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    expect(first.status).toBe(201);
    const again = await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    expect(again.status).toBe(409);
    expect(await json(again)).toEqual({ error: "invited" });

    await huy.post(`/api/invites/${await tokenFor(huy)}/claim`, { participantId: (await json(first)).participant.id });
    const member = await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    expect(await json(member)).toEqual({ error: "member" });

    // Mai befriends Linh, then blocks her: no invite.
    await mai.post("/api/friends/requests", { userId: ids.linh });
    await linh.post(`/api/friends/requests/${ids.mai}/accept`);
    await mai.post("/api/blocks", { userId: ids.linh });
    expect((await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.mai })).status).toBe(404);
  });

  it("names the spot with the username when the display name is taken", async () => {
    const { linh, ids } = await setup();
    const sheet = (await json(await linh.post("/api/sheets", { name: "Nhà", currency: "VND", participants: ["Huy Lê"] }))).sheet.id;
    const res = await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    expect((await json(res)).participant.name).toBe("Huy Lê (@huy.le)");
  });

  it("invites a friend into an existing name-only spot, who then takes its expenses", async () => {
    const { linh, huy, ids, sheet } = await setup();
    const an = (await people(linh, sheet)).find((p) => p.name === "An")!;
    insertExpense(linh, sheet, { status: "ready", amount: 100000 });
    expect((await linh.post(`/api/sheets/${sheet}/participants/${an.id}/invite`, { userId: ids.huy })).status).toBe(201);
    // A link invite cannot be made on top of it.
    expect(await json(await linh.post(`/api/sheets/${sheet}/participants/${an.id}/invite`, { role: "viewer" }))).toEqual({ error: "invited" });

    const token = await tokenFor(huy);
    const view = await json(await huy.get(`/api/invites/${token}`));
    expect(view).toMatchObject({ state: "open", kind: "friend", sheetName: "Trip", role: "editor", invited: an.id });
    expect(view.spots.map((s: Json) => s.id)).toEqual([an.id]);

    expect(await json(await huy.post(`/api/invites/${token}/claim`, { participantId: an.id }))).toEqual({ sheetId: sheet });
    const linked = (await people(linh, sheet)).find((p) => p.id === an.id)!;
    expect(linked).toMatchObject({ name: "An", role: "editor", userId: ids.huy, invited: false, invitedUser: null });
    expect((await notices(linh)).map((n) => n.kind)).toContain("joined");
    expect(await sheetInvites(huy)).toEqual([]);
  });
});

describe("the invited friend", () => {
  it("is the only one who can open or claim the invite, and only its own spot", async () => {
    const { linh, huy, mai, ids, sheet } = await setup();
    const spot = (await json(await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy }))).participant.id;
    const an = (await people(linh, sheet)).find((p) => p.name === "An")!;
    const token = await tokenFor(huy);
    expect((await mai.get(`/api/invites/${token}`)).status).toBe(404);
    expect((await mai.post(`/api/invites/${token}/claim`, { participantId: spot })).status).toBe(404);
    expect((await mai.post(`/api/invites/${token}/decline`)).status).toBe(404);
    expect((await huy.post(`/api/invites/${token}/claim`, { participantId: an.id })).status).toBe(409);
    expect((await huy.post(`/api/invites/${token}/claim`, { participantId: spot })).status).toBe(200);
  });

  it("declines without telling anyone; the spot goes back to name-only", async () => {
    const { linh, huy, ids, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    const before = (await notices(linh)).length;
    const token = await tokenFor(huy);
    expect((await huy.post(`/api/invites/${token}/decline`)).status).toBe(204);
    expect((await huy.post(`/api/invites/${token}/decline`)).status).toBe(404);
    expect((await huy.get(`/api/invites/${token}`)).status).toBe(404);
    expect((await people(linh, sheet)).find((p) => p.name === "Huy Lê")).toMatchObject({ invited: false, invitedUser: null });
    expect(await notices(linh)).toHaveLength(before);
    expect(await sheetInvites(huy)).toEqual([]);
    // The owner may invite them again.
    const spot = (await people(linh, sheet)).find((p) => p.name === "Huy Lê")!;
    expect((await linh.post(`/api/sheets/${sheet}/participants/${spot.id}/invite`, { userId: ids.huy })).status).toBe(201);
  });

  it("loses the invite when the owner cancels it or removes the spot", async () => {
    const { linh, huy, ids, sheet } = await setup();
    const spot = (await json(await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy }))).participant.id;
    expect((await linh.delete(`/api/sheets/${sheet}/participants/${spot}/invite`)).status).toBe(204);
    expect(await sheetInvites(huy)).toEqual([]);
    await linh.post(`/api/sheets/${sheet}/participants/${spot}/invite`, { userId: ids.huy });
    expect(await sheetInvites(huy)).toHaveLength(1);
    expect((await linh.delete(`/api/participants/${spot}`)).status).toBe(204);
    expect(await sheetInvites(huy)).toEqual([]);
  });
});

describe("friendship changes (spec 022)", () => {
  it("unfriending closes open invites both ways", async () => {
    const { linh, huy, ids, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    const huySheet = (await json(await huy.post("/api/sheets", { name: "Huy's", currency: "VND", participants: [] }))).sheet.id;
    await huy.post(`/api/sheets/${huySheet}/participants`, { userId: ids.linh });
    expect(await sheetInvites(linh)).toHaveLength(1);
    expect((await huy.delete(`/api/friends/${ids.linh}`)).status).toBe(204);
    expect(await sheetInvites(huy)).toEqual([]);
    expect(await sheetInvites(linh)).toEqual([]);
    expect((await people(linh, sheet)).find((p) => p.name === "Huy Lê")).toMatchObject({ invited: false });
  });

  it("blocking closes open invites", async () => {
    const { linh, huy, ids, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/participants`, { userId: ids.huy });
    await huy.post("/api/blocks", { userId: ids.linh });
    expect(await sheetInvites(huy)).toEqual([]);
  });
});

describe("Sổ mới with friends", () => {
  it("creates invited spots, into a typed name or a new one, and notifies each friend", async () => {
    const { linh, huy, ids } = await setup();
    const res = await linh.post("/api/sheets", {
      name: "Đà Nẵng",
      currency: "VND",
      participants: ["Huy", "Bố"],
      invite: [{ userId: ids.huy, participant: "huy" }],
    });
    expect(res.status).toBe(201);
    const sheet = (await json(res)).sheet;
    expect(sheet.members).toBe(3);
    const list = await people(linh, sheet.id);
    expect(list.find((p) => p.name === "Huy")).toMatchObject({ invited: true, invitedUser: { userId: ids.huy } });
    expect(list.find((p) => p.name === "Bố")).toMatchObject({ invited: false });
    expect((await notices(huy)).filter((n) => n.kind === "sheet_invite")).toHaveLength(1);

    const fresh = await linh.post("/api/sheets", { name: "Hội An", currency: "VND", participants: [], invite: [{ userId: ids.huy }] });
    const spots = await people(linh, (await json(fresh)).sheet.id);
    expect(spots.map((p) => p.name)).toEqual(["Linh Tran", "Huy Lê"]);
  });

  it("refuses the whole sheet when one invite is not allowed", async () => {
    const { linh, ids } = await setup();
    const res = await linh.post("/api/sheets", { name: "X", currency: "VND", participants: [], invite: [{ userId: ids.mai }] });
    expect(res.status).toBe(400);
    expect(await json(res)).toEqual({ errors: { invite: "Người này không còn là bạn bè của bạn." } });
    const bad = await linh.post("/api/sheets", { name: "X", currency: "VND", participants: [], invite: [{ userId: ids.huy, participant: "Nobody" }] });
    expect(await json(bad)).toEqual({ errors: { invite: "Huy Lê đã có trong sổ." } });
  });
});
