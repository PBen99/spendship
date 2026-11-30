import { describe, expect, it } from "vitest";
import { makeClient, signedIn, type Client } from "./client";

type Json = Record<string, any>;
const body = { amount: 100000, item: "Vé", category: "food", spentOn: "2026-11-10" };

async function setup(client: Client) {
  const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
  const sheet = ((await res.json()) as Json).sheet.id as string;
  const people = (((await (await client.get(`/api/sheets/${sheet}/participants`)).json()) as Json).participants as Json[]);
  const [owner, an, huy] = people.map((p) => p.id as string);
  return { sheet, owner, an, huy };
}
const post = async (client: Client, sheet: string, b: Json) => {
  const res = await client.post(`/api/sheets/${sheet}/expenses`, b);
  return { res, json: (await res.json()) as Json };
};
const detail = async (client: Client, id: string) =>
  ((await (await client.get(`/api/expenses/${id}`)).json()) as Json).expense as Json;
const exact = (...shares: [string, number][]) => ({ method: "exact", shares: shares.map(([participantId, amount]) => ({ participantId, amount })) });
const equal = (...participants: string[]) => ({ method: "equal", participants });
const count = (c: Client, table = "expenses") => (c.sqlite.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const splitError = (json: Json, message = "Các phần phải bằng tổng.") => expect(json).toEqual({ errors: { split: message } });

describe("expense splits API", () => {
  it("new shared expense splits equally by default", async () => {
    const client = await signedIn();
    const { sheet } = await setup(client);
    const { res, json } = await post(client, sheet, { ...body, status: "draft" });
    expect(res.status).toBe(201);
    expect(json.expense).toMatchObject({ myShare: 33334, shareCount: 3, balanced: true });
    const e = await detail(client, json.expense.id);
    expect(e).toMatchObject({ myShare: 33334, shareCount: 3, balanced: true });
    expect(e.split.method).toBe("equal");
    expect(e.split.shares.map((s: Json) => [s.name, s.isOwner, s.amount])).toEqual([
      ["Linh Tran", true, 33334],
      ["An", false, 33333],
      ["Huy", false, 33333],
    ]);
    expect(e.history.map((h: Json) => h.detail)).toEqual([null]);
  });

  it("ready needs a balanced split", async () => {
    const client = await signedIn();
    const { sheet, owner, an } = await setup(client);
    const short = exact([owner, 40000], [an, 30000]);
    const refused = await post(client, sheet, { ...body, status: "ready", split: short });
    expect(refused.res.status).toBe(400);
    splitError(refused.json);
    expect(count(client)).toBe(0);

    const draft = await post(client, sheet, { ...body, status: "draft", split: short });
    expect(draft.res.status).toBe(201);
    expect(draft.json.expense).toMatchObject({ balanced: false, myShare: 40000, shareCount: 2 });
    const id = draft.json.expense.id as string;
    const toReady = await client.post(`/api/expenses/${id}/status`, { to: "ready" });
    expect(toReady.status).toBe(400);
    splitError((await toReady.json()) as Json);
    expect((await detail(client, id)).status).toBe("draft");

    const fixed = await client.patch(`/api/expenses/${id}`, { ...body, status: "ready", split: exact([owner, 70000], [an, 30000]) });
    expect(fixed.status).toBe(200);
    const json = (await fixed.json()) as Json;
    expect(json.expense).toMatchObject({ status: "ready", balanced: true, myShare: 70000 });
    const e = await detail(client, id);
    expect(e.history.map((h: Json) => h.detail)).toContain("split");
    expect(e.history.map((h: Json) => h.kind)).toContain("marked_ready");
  });

  it("amount change re-divides equal, unbalances exact", async () => {
    const client = await signedIn();
    const { sheet, owner, an } = await setup(client);
    const eq = (await post(client, sheet, { ...body, amount: 90000, status: "ready", split: equal(owner, an) })).json.expense.id as string;
    const r = await client.patch(`/api/expenses/${eq}`, { ...body, amount: 100000 });
    expect(r.status).toBe(200);
    expect(((await r.json()) as Json).expense).toMatchObject({ balanced: true, myShare: 50000, shareCount: 2 });
    expect((await detail(client, eq)).split.shares.map((s: Json) => s.amount)).toEqual([50000, 50000]);
    expect((await detail(client, eq)).history[0].detail).toBe("amount");

    const ex = (await post(client, sheet, { ...body, amount: 100000, status: "ready", split: exact([owner, 60000], [an, 40000]) })).json.expense
      .id as string;
    const snap = () => [
      client.sqlite.db.prepare("SELECT * FROM expenses WHERE id = ?").get(ex),
      client.sqlite.db.prepare("SELECT * FROM expense_shares WHERE expense_id = ? ORDER BY participant_id").all(ex),
      client.sqlite.db.prepare("SELECT * FROM expense_events WHERE expense_id = ?").all(ex),
    ];
    const before = snap();
    const refused = await client.patch(`/api/expenses/${ex}`, { ...body, amount: 120000 });
    expect(refused.status).toBe(400);
    splitError((await refused.json()) as Json);
    expect(snap()).toEqual(before);

    const draft = (await post(client, sheet, { ...body, amount: 100000, status: "draft", split: exact([owner, 60000], [an, 40000]) })).json.expense
      .id as string;
    const ok = await client.patch(`/api/expenses/${draft}`, { ...body, amount: 120000 });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Json).expense).toMatchObject({ balanced: false, myShare: 60000 });
  });

  it("an expense without an amount stores no shares and divides equally once it gets one", async () => {
    const client = await signedIn();
    const { sheet } = await setup(client);
    const { json } = await post(client, sheet, { item: "Vé", spentOn: "2026-11-10", status: "draft" });
    expect(json.expense).toMatchObject({ amount: null, myShare: null, shareCount: 0, balanced: false });
    const id = json.expense.id as string;
    const r = await client.patch(`/api/expenses/${id}`, { ...body });
    expect(((await r.json()) as Json).expense).toMatchObject({ myShare: 33334, shareCount: 3, balanced: true });
  });

  it("split refusals write nothing", async () => {
    const client = await signedIn();
    const other = await signedIn("other.user", undefined);
    const { sheet, owner, an } = await setup(client);
    const foreign = await setup(other);
    const id = (await post(client, sheet, { ...body, status: "draft" })).json.expense.id as string;
    const snapshot = () => [
      client.sqlite.db.prepare("SELECT * FROM expenses").all(),
      client.sqlite.db.prepare("SELECT * FROM expense_shares ORDER BY participant_id").all(),
      count(client, "expense_events"),
    ];
    const before = snapshot();
    for (const split of [
      exact([owner, 50000], [foreign.owner, 50000]),
      { method: "exact", shares: [{ participantId: owner, amount: 50000 }, { participantId: owner, amount: 50000 }] },
      { method: "exact", shares: [{ participantId: owner, amount: 150000 }, { participantId: an, amount: -50000 }] },
      equal(),
    ]) {
      const r = await client.patch(`/api/expenses/${id}`, { ...body, split });
      expect(r.status).toBe(400);
      expect(Object.keys(((await r.json()) as Json).errors)).toEqual(["split"]);
      expect(snapshot()).toEqual(before);
    }
    const created = await post(client, sheet, { ...body, status: "draft", split: exact([foreign.owner, 100000]) });
    expect(created.res.status).toBe(400);
    expect(count(client)).toBe(1);
  });

  it("removed people stay only where they were", async () => {
    const client = await signedIn();
    const { sheet, owner, huy } = await setup(client);
    const id = (await post(client, sheet, { ...body, status: "ready" })).json.expense.id as string;
    expect((await client.delete(`/api/participants/${huy}`)).status).toBe(204);
    const r = await client.patch(`/api/expenses/${id}`, { ...body, split: exact([owner, 50000], [huy, 50000]) });
    expect(r.status).toBe(200);
    expect((await detail(client, id)).split.shares.map((s: Json) => [s.removed, s.amount])).toEqual([
      [false, 50000],
      [true, 50000],
    ]);
    const created = await post(client, sheet, { ...body, status: "draft", split: exact([owner, 50000], [huy, 50000]) });
    expect(created.res.status).toBe(400);
    splitError(created.json, "Chọn người trong sổ.");
  });

  it("kept parts survive edits when everyone but the owner is removed", async () => {
    const client = await signedIn();
    const { sheet, an, huy } = await setup(client);
    const id = (await post(client, sheet, { ...body, amount: 90000, status: "ready" })).json.expense.id as string;
    for (const gone of [an, huy]) expect((await client.delete(`/api/participants/${gone}`)).status).toBe(204);
    const r = await client.patch(`/api/expenses/${id}`, { ...body, amount: 90000, note: "x" });
    expect(r.status).toBe(200);
    expect(((await r.json()) as Json).expense).toMatchObject({ myShare: 30000, shareCount: 3, balanced: true });
    const e = await detail(client, id);
    expect(e.split.shares.map((x: Json) => x.amount)).toEqual([30000, 30000, 30000]);
    expect(e.history[0].detail).toBe("note");
  });

  it("private sheet ignores split", async () => {
    const client = await signedIn();
    const sheet = ((await (await client.post("/api/sheets", { name: "Mine", currency: "VND" })).json()) as Json).sheet.id as string;
    const { res, json } = await post(client, sheet, { ...body, status: "ready", split: exact(["nobody", 1]) });
    expect(res.status).toBe(201);
    expect(json.expense).toMatchObject({ myShare: 100000, shareCount: 1, balanced: true });
    const e = await detail(client, json.expense.id);
    expect(e.split.shares).toMatchObject([{ isOwner: true, amount: 100000 }]);
    const r = await client.patch(`/api/expenses/${json.expense.id}`, { ...body, amount: 70000, split: equal("x") });
    expect(r.status).toBe(200);
    expect((await detail(client, json.expense.id)).history.map((h: Json) => h.detail)).toEqual(["amount", null]);
  });

  it("other users get 404", async () => {
    const client = await signedIn();
    const { sheet, owner } = await setup(client);
    const id = (await post(client, sheet, { ...body, status: "draft" })).json.expense.id as string;
    const other = makeClient({}, undefined, { d1: client.env.DB, sqlite: client.sqlite });
    const { email: _e, ...rest } = { displayName: "Other", username: "other.user", email: "o@example.com", password: "correct horse" };
    expect((await other.post("/api/auth/signup", rest)).status).toBeLessThan(300);
    const r = await other.patch(`/api/expenses/${id}`, { ...body, split: exact([owner, 100000]) });
    expect(r.status).toBe(404);
  });

  it("a note-only edit keeps an equal split after a part moved to a later person", async () => {
    const client = await signedIn();
    const { sheet, an, huy } = await setup(client);
    await new Promise((r) => setTimeout(r, 5));
    const tam = (((await (await client.post(`/api/sheets/${sheet}/participants`, { name: "Tam" })).json()) as Json).participant.id) as string;
    const id = (await post(client, sheet, { ...body, amount: 100001, status: "ready", split: equal(an, huy) })).json.expense.id as string;
    expect((await client.delete(`/api/participants/${an}?moveTo=${tam}`)).status).toBe(204);
    const before = (await detail(client, id)).split.shares.map((s: Json) => [s.name, s.amount]);
    const r = await client.patch(`/api/expenses/${id}`, { ...body, amount: 100001, note: "x" });
    expect(r.status).toBe(200);
    const e = await detail(client, id);
    expect(e.split.shares.map((s: Json) => [s.name, s.amount])).toEqual(before);
    expect(e.history[0].detail).toBe("note");
  });

  it("a split-only edit of a draft whose parts were empty is stored", async () => {
    const client = await signedIn();
    const { sheet, owner, an } = await setup(client);
    const id = (await post(client, sheet, { ...body, status: "draft", split: exact([owner, 0]) })).json.expense.id as string;
    expect((await detail(client, id)).split.shares).toEqual([]);
    const r = await client.patch(`/api/expenses/${id}`, { ...body, split: exact([owner, 40000], [an, 60000]) });
    expect(r.status).toBe(200);
    expect((await detail(client, id)).split.shares.map((s: Json) => s.amount)).toEqual([40000, 60000]);
  });

  it("rows count only people with a part above zero", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await setup(client);
    const { json } = await post(client, sheet, { ...body, amount: 2, status: "ready", split: equal(owner, an, huy) });
    expect(json.expense.shareCount).toBe(2);
    expect((await detail(client, json.expense.id)).shareCount).toBe(2);
  });

  it("participants carry their position in sheet order", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await setup(client);
    await post(client, sheet, { ...body, status: "draft" });
    await client.delete(`/api/participants/${an}`);
    const list = (((await (await client.get(`/api/sheets/${sheet}/participants`)).json()) as Json).participants as Json[]);
    expect(Object.fromEntries(list.map((p) => [p.id, p.position]))).toEqual({ [owner]: 0, [an]: 1, [huy]: 2 });
    const added = (await (await client.post(`/api/sheets/${sheet}/participants`, { name: "Tam" })).json()) as Json;
    expect(added.participant.position).toBe(3);
  });
});
