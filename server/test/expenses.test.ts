import { describe, expect, it } from "vitest";
import { makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
const full = { amount: 45000, item: "Lunch", category: "food", spentOn: "2026-11-10" };

async function sheet(client: Client, currency = "VND") {
  const res = await client.post("/api/sheets", { name: "Trip", currency });
  return ((await res.json()) as Json).sheet.id as string;
}
async function add(client: Client, sheetId: string, body: Json) {
  const res = await client.post(`/api/sheets/${sheetId}/expenses`, body);
  return { res, json: (await res.json()) as Json };
}
async function detail(client: Client, id: string) {
  return ((await (await client.get(`/api/expenses/${id}`)).json()) as Json).expense as Json;
}
const kinds = (e: Json) => (e.history as Json[]).map((h) => h.kind);
const count = (c: Client) => (c.sqlite.db.prepare("SELECT COUNT(*) AS n FROM expenses").get() as { n: number }).n;

describe("expenses API", () => {
  it("creates ready and draft", async () => {
    const client = await signedIn();
    const s = await sheet(client);
    const r = await add(client, s, { ...full, status: "ready" });
    expect(r.res.status).toBe(201);
    expect(r.json.expense).toMatchObject({ status: "ready", amount: 45000, currency: "VND", item: "Lunch" });
    const d = await add(client, s, { item: "Taxi", spentOn: "2026-11-11", status: "draft" });
    expect(d.json.expense).toMatchObject({ status: "draft", amount: null, category: null });
    expect(kinds(await detail(client, r.json.expense.id))).toEqual(["created_ready"]);
    expect(kinds(await detail(client, d.json.expense.id))).toEqual(["created_draft"]);
  });

  it("rejects malformed bodies", async () => {
    const client = await signedIn();
    const s = await sheet(client);
    for (const bad of [
      { ...full, amount: "100" },
      { ...full, amount: 36.5 },
      { ...full, category: "pizza" },
      { ...full, spentOn: "2026-02-30" },
    ]) {
      const { res, json } = await add(client, s, { ...bad, status: "ready" });
      expect(res.status).toBe(400);
      expect(json.errors).toBeTruthy();
    }
    expect((await add(client, s, { ...full, status: "void" })).res.status).toBe(400);
    expect((await add(client, "nope", { ...full, status: "ready" })).res.status).toBe(404);
    expect(count(client)).toBe(0);
  });

  it("takes a client id once (spec 004)", async () => {
    const db = freshDb();
    const client = await signedIn("linh.tran", db);
    const s = await sheet(client);
    const id = crypto.randomUUID();
    const first = await add(client, s, { ...full, id, status: "ready" });
    expect(first.res.status).toBe(201);
    expect(first.json.expense.id).toBe(id);
    const again = await add(client, s, { ...full, id, amount: 99000, status: "ready" });
    expect(again.res.status).toBe(200);
    expect(again.json.expense).toMatchObject({ id, amount: 45000 });
    expect(count(client)).toBe(1);
    expect(kinds(await detail(client, id))).toEqual(["created_ready"]);

    const other = await sheet(client);
    expect((await add(client, other, { ...full, id, status: "ready" })).res.status).toBe(409);
    const stranger = await signedIn("an.nguyen", db);
    const theirs = await sheet(stranger);
    expect((await add(stranger, theirs, { ...full, id, status: "ready" })).res.status).toBe(409);
    expect((await add(client, s, { ...full, id: "not-a-uuid", status: "ready" })).res.status).toBe(400);
    expect(count(client)).toBe(1);
  });

  const moves: [string, string, number][] = [
    ["draft", "ready", 200], ["draft", "void", 200], ["ready", "draft", 200],
    ["ready", "void", 200], ["void", "draft", 200], ["void", "ready", 409],
    ["draft", "draft", 409], ["ready", "ready", 409], ["void", "void", 409],
  ];
  it.each(moves)("walks the status table: %s -> %s", async (from, to, status) => {
    const client = await signedIn();
    const s = await sheet(client);
    const { json } = await add(client, s, { ...full, status: "ready" });
    const id = json.expense.id as string;
    if (from === "draft") await client.post(`/api/expenses/${id}/status`, { to: "draft" });
    if (from === "void") await client.post(`/api/expenses/${id}/status`, { to: "void" });
    const res = await client.post(`/api/expenses/${id}/status`, { to });
    expect(res.status).toBe(status);
    if (status === 200) expect(((await res.json()) as Json).expense.status).toBe(to);
    else expect(((await res.json()) as Json).error).toBe("invalid_transition");
  });

  it("same-status request is refused", async () => {
    const client = await signedIn();
    const id = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense.id;
    const res = await client.post(`/api/expenses/${id}/status`, { to: "ready" });
    expect(res.status).toBe(409);
    expect((await detail(client, id)).history).toHaveLength(1);
    expect((await client.post(`/api/expenses/${id}/status`, { to: "bogus" })).status).toBe(409);
  });

  it("incomplete cannot become ready", async () => {
    const client = await signedIn();
    const s = await sheet(client);
    const id = (await add(client, s, { item: "Taxi", spentOn: "2026-11-11", status: "draft" })).json.expense.id;
    const res = await client.post(`/api/expenses/${id}/status`, { to: "ready" });
    expect(res.status).toBe(400);
    const errors = ((await res.json()) as Json).errors;
    expect(Object.keys(errors).sort()).toEqual(["amount", "category"]);
    const patch = await client.patch(`/api/expenses/${id}`, {
      amount: 90000, currency: "VND", item: "Taxi", category: "transport", spentOn: "2026-11-11", status: "ready",
    });
    expect(patch.status).toBe(200);
    const d = await detail(client, id);
    expect(d.status).toBe("ready");
    expect(kinds(d)).toEqual(["marked_ready", "edited", "created_draft"]);
    expect(d.history[1].detail).toBe("amount,category");
  });

  it("void is not editable", async () => {
    const client = await signedIn();
    const id = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense.id;
    await client.post(`/api/expenses/${id}/status`, { to: "void" });
    const body = { ...full, currency: "VND" };
    expect((await client.patch(`/api/expenses/${id}`, body)).status).toBe(409);
    const ready = await client.patch(`/api/expenses/${id}`, { ...body, status: "ready" });
    expect(ready.status).toBe(409);
    expect(((await ready.json()) as Json).error).toBe("invalid_transition");
    expect((await detail(client, id)).status).toBe("void");
  });

  const events = (c: Client, id: string) =>
    (c.sqlite.db.prepare("SELECT COUNT(*) AS n FROM expense_events WHERE expense_id = ?").get(id) as { n: number }).n;

  it("deletes a void expense and its events; totals unchanged", async () => {
    const client = await signedIn();
    const s = await sheet(client);
    const keep = (await add(client, s, { ...full, status: "ready" })).json.expense.id;
    const id = (await add(client, s, { ...full, status: "ready" })).json.expense.id;
    await client.post(`/api/expenses/${id}/status`, { to: "void" });
    const totals = async () =>
      JSON.stringify((((await (await client.get("/api/sheets?month=2026-11")).json()) as Json).sheets as Json[]).map((x) => x.totals));
    const before = await totals();
    expect(events(client, id)).toBeGreaterThan(0);
    const res = await client.delete(`/api/expenses/${id}`);
    expect(res.status).toBe(204);
    expect((await client.request(`/api/expenses/${id}`, { method: "DELETE", headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await client.get(`/api/expenses/${id}`)).status).toBe(404);
    expect(events(client, id)).toBe(0);
    expect(events(client, keep)).toBe(1);
    expect(count(client)).toBe(1);
    expect(await totals()).toBe(before);
    expect((await client.delete(`/api/expenses/${id}`)).status).toBe(404);
  });

  it.each(["draft", "ready"])("refuses to delete a %s expense", async (status) => {
    const client = await signedIn();
    const id = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense.id;
    if (status === "draft") await client.post(`/api/expenses/${id}/status`, { to: "draft" });
    const res = await client.delete(`/api/expenses/${id}`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as Json).error).toBe("invalid_transition");
    expect((await detail(client, id)).status).toBe(status);
    expect(events(client, id)).toBeGreaterThan(0);
  });

  it("ready edit must stay complete; no-op edit writes no event", async () => {
    const client = await signedIn();
    const id = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense.id;
    const body = { ...full, currency: "VND" };
    expect((await client.patch(`/api/expenses/${id}`, { ...body, item: "" })).status).toBe(400);
    expect((await client.patch(`/api/expenses/${id}`, body)).status).toBe(200);
    expect(kinds(await detail(client, id))).toEqual(["created_ready"]);
  });

  it("refuses any other currency and defaults to VND", async () => {
    const client = await signedIn();
    const s = await sheet(client);
    const bad = await add(client, s, { ...full, currency: "EUR", status: "ready" });
    expect(bad.res.status).toBe(400);
    expect(bad.json).toEqual({ errors: { currency: "Chỉ hỗ trợ VND." } });
    expect(count(client)).toBe(0);
    const id = (await add(client, s, { ...full, status: "ready" })).json.expense.id;
    const patch = await client.patch(`/api/expenses/${id}`, { ...full, currency: "USD" });
    expect(patch.status).toBe(400);
    expect(((await patch.json()) as Json).errors).toEqual({ currency: "Chỉ hỗ trợ VND." });
    expect((await detail(client, id)).currency).toBe("VND");
  });

  it("other users get 404", async () => {
    const db = freshDb();
    const owner = await signedIn("linh.tran", db);
    const other = await signedIn("someone.else", db);
    const s = await sheet(owner);
    const id = (await add(owner, s, { ...full, status: "ready" })).json.expense.id;
    expect((await other.get(`/api/sheets/${s}/expenses`)).status).toBe(404);
    expect((await add(other, s, { ...full, status: "ready" })).res.status).toBe(404);
    expect((await other.get(`/api/expenses/${id}`)).status).toBe(404);
    expect((await other.patch(`/api/expenses/${id}`, { ...full, currency: "VND" })).status).toBe(404);
    expect((await other.post(`/api/expenses/${id}/status`, { to: "void" })).status).toBe(404);
    await owner.post(`/api/expenses/${id}/status`, { to: "void" });
    expect((await other.delete(`/api/expenses/${id}`)).status).toBe(404);
    expect((await owner.get(`/api/expenses/${id}`)).status).toBe(200);
  });

  it("requires a session", async () => {
    const client = makeClient();
    expect((await client.get("/api/sheets/x/expenses")).status).toBe(401);
    expect((await client.post("/api/sheets/x/expenses", { status: "draft" })).status).toBe(401);
    expect((await client.get("/api/expenses/x")).status).toBe(401);
    expect((await client.post("/api/expenses/x/status", { to: "void" })).status).toBe(401);
    expect((await client.delete("/api/expenses/x")).status).toBe(401);
  });

  it("month filter", async () => {
    const client = await signedIn();
    const s = await sheet(client);
    await add(client, s, { ...full, spentOn: "2026-10-31", status: "ready" });
    await add(client, s, { ...full, spentOn: "2026-11-01", status: "ready" });
    await add(client, s, { ...full, spentOn: "2026-11-20", status: "draft" });
    const list = async (q: string) => ((await (await client.get(`/api/sheets/${s}/expenses${q}`)).json()) as Json).expenses;
    expect((await list("?month=2026-11")).map((e: Json) => e.spentOn)).toEqual(["2026-11-20", "2026-11-01"]);
    expect(await list("")).toHaveLength(3);
    expect((await client.get(`/api/sheets/${s}/expenses?month=bad`)).status).toBe(400);
  });

  describe("payer", () => {
    async function shared(client: Client) {
      const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
      const s = ((await res.json()) as Json).sheet.id as string;
      const people = ((await (await client.get(`/api/sheets/${s}/participants`)).json()) as Json).participants as Json[];
      const by = (name: string) => people.find((p) => p.name === name)!.id as string;
      return { s, owner: by("Linh Tran"), an: by("An"), huy: by("Huy") };
    }
    const payerError = { errors: { paidBy: "Chọn người trả." } };

    it("payer must be active in the sheet", async () => {
      const client = await signedIn();
      const { s, owner, an, huy } = await shared(client);
      const other = await shared(client);
      client.sqlite.db.prepare("UPDATE participants SET removed_at = 1 WHERE id = ?").run(huy);
      for (const paidBy of [other.an, huy, 5, "nope"]) {
        const r = await add(client, s, { ...full, status: "ready", paidBy });
        expect(r.res.status).toBe(400);
        expect(r.json).toEqual(payerError);
      }
      expect(count(client)).toBe(0);
      const plain = await add(client, s, { ...full, status: "ready" });
      expect(plain.res.status).toBe(201);
      expect(plain.json.expense.paidBy).toBe(owner);
      const paid = await add(client, s, { ...full, status: "draft", paidBy: an });
      expect(paid.res.status).toBe(201);
      expect(paid.json.expense.paidBy).toBe(an);
      const d = await detail(client, paid.json.expense.id);
      expect(d).toMatchObject({ paidBy: an, payer: { name: "An", isOwner: false }, sheetMembers: 2 }); // Huy was removed above
      expect((await detail(client, plain.json.expense.id)).payer).toEqual({ name: "Linh Tran", isOwner: true, isMe: true });
      const listed = ((await (await client.get(`/api/sheets/${s}/expenses`)).json()) as Json).expenses as Json[];
      expect(listed.map((e) => e.paidBy).sort()).toEqual([an, owner].sort());
    });

    it("private sheet expenses are paid by the owner", async () => {
      const client = await signedIn();
      const s = await sheet(client);
      const id = (await add(client, s, { ...full, status: "ready" })).json.expense.id;
      expect(await detail(client, id)).toMatchObject({ payer: { name: "Linh Tran", isOwner: true }, sheetMembers: 1 });
    });

    it("edit keeps a removed payer", async () => {
      const client = await signedIn();
      const { s, huy } = await shared(client);
      const id = (await add(client, s, { ...full, status: "ready", paidBy: huy })).json.expense.id;
      expect((await client.delete(`/api/participants/${huy}`)).status).toBe(204);
      const res = await client.patch(`/api/expenses/${id}`, { ...full, item: "Dinner" });
      expect(res.status).toBe(200);
      expect(((await res.json()) as Json).expense.paidBy).toBe(huy);
      const d = await detail(client, id);
      expect(d.paidBy).toBe(huy);
      expect(d.payer).toEqual({ name: "Huy", isOwner: false, isMe: false });
      expect(d.sheetMembers).toBe(2);
      expect(d.history[0]).toMatchObject({ kind: "edited", detail: "item" });
      const again = await client.patch(`/api/expenses/${id}`, { ...full, paidBy: huy });
      expect(again.status).toBe(400);
      expect(await again.json()).toEqual(payerError);
    });

    it("payer change is history", async () => {
      const client = await signedIn();
      const { s, an } = await shared(client);
      const id = (await add(client, s, { ...full, status: "ready" })).json.expense.id;
      const res = await client.patch(`/api/expenses/${id}`, { ...full, paidBy: an });
      expect(res.status).toBe(200);
      expect(((await res.json()) as Json).expense.paidBy).toBe(an);
      const d = await detail(client, id);
      expect(d.paidBy).toBe(an);
      expect(d.history[0].kind).toBe("edited");
      expect(d.history[0].detail).toContain("payer");
    });

    it("other users' participants are not payers", async () => {
      const db = freshDb();
      const owner = await signedIn("linh.tran", db);
      const other = await signedIn("someone.else", db);
      const mine = await shared(owner);
      const theirs = await shared(other);
      const id = (await add(owner, mine.s, { ...full, status: "ready" })).json.expense.id;
      const res = await owner.patch(`/api/expenses/${id}`, { ...full, paidBy: theirs.an });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(payerError);
      expect((await other.patch(`/api/expenses/${id}`, { ...full, paidBy: theirs.an })).status).toBe(404);
      expect((await add(owner, theirs.s, { ...full, status: "ready", paidBy: mine.an })).res.status).toBe(404);
    });
  });
});

describe("edits made on an older version (spec 011)", () => {
  const shares = (c: Client, id: string) =>
    c.sqlite.db.prepare("SELECT participant_id, amount FROM expense_shares WHERE expense_id = ? ORDER BY amount").all(id);

  it("applies a change made on the current version", async () => {
    const client = await signedIn();
    const created = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense;
    const res = await client.patch(`/api/expenses/${created.id}`, { ...full, amount: 50000, baseUpdatedAt: created.updatedAt });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Json).expense.amount).toBe(50000);
    expect(kinds(await detail(client, created.id))).toEqual(["edited", "created_ready"]);
  });

  it("refuses a change made on an older version and writes nothing", async () => {
    const client = await signedIn();
    const created = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense;
    client.sqlite.db.prepare("UPDATE expenses SET updated_at = updated_at + 5 WHERE id = ?").run(created.id);
    const before = shares(client, created.id);
    const res = await client.patch(`/api/expenses/${created.id}`, { ...full, amount: 50000, baseUpdatedAt: created.updatedAt });
    expect(res.status).toBe(409);
    expect(((await res.json()) as Json).error).toBe("conflict");
    const now = await detail(client, created.id);
    expect(now.amount).toBe(45000);
    expect(kinds(now)).toEqual(["created_ready"]);
    expect(shares(client, created.id)).toEqual(before);
    expect((await client.patch(`/api/expenses/${created.id}`, { ...full, baseUpdatedAt: "x" })).status).toBe(400);
  });

  it("a save racing another one writes nothing, split rows included", async () => {
    const client = await signedIn();
    const created = (await add(client, await sheet(client), { ...full, status: "ready" })).json.expense;
    const before = shares(client, created.id);
    // Another writer gets in between this save's read and its batch.
    const db = client.env.DB;
    const batch = db.batch.bind(db);
    db.batch = (async (statements: D1PreparedStatement[]) => {
      client.sqlite.db.prepare("UPDATE expenses SET updated_at = updated_at + 5 WHERE id = ?").run(created.id);
      return batch(statements);
    }) as typeof db.batch;
    const res = await client.patch(`/api/expenses/${created.id}`, { ...full, amount: 60000 });
    db.batch = batch;
    expect(res.status).toBe(409);
    const now = await detail(client, created.id);
    expect(now.amount).toBe(45000);
    expect(kinds(now)).toEqual(["created_ready"]);
    expect(shares(client, created.id)).toEqual(before);
  });
});
