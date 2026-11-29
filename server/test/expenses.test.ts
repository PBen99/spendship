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
});
