import { describe, expect, it } from "vitest";
import { insertExpense, makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type StatsJson = {
  month: string;
  total: number;
  categories: { category: string; amount: number; count: number }[];
  drafts: { count: number; amount: number; onlyId: string | null };
};

async function create(client: Client, name = "Groceries") {
  const res = await client.post("/api/sheets", { name, currency: "VND" });
  return ((await res.json()) as { sheet: { id: string } }).sheet.id;
}

async function stats(client: Client, query = "?month=2026-11") {
  return (await client.get(`/api/stats${query}`)).json() as Promise<StatsJson>;
}

async function seedMain(client: Client) {
  const a = await create(client);
  insertExpense(client, a, { status: "ready", amount: 1323000, category: "food" });
  insertExpense(client, a, { status: "ready", amount: 724500, category: "home" });
  const draftId = insertExpense(client, a, { status: "draft", amount: 180000, category: "food" });
  insertExpense(client, a, { status: "void", amount: 99, category: "fun" });
  return { a, draftId };
}

describe("stats API", () => {
  it("counts ready only, by category", async () => {
    const client = await signedIn();
    const { draftId } = await seedMain(client);
    const res = await client.get("/api/stats?month=2026-11");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      month: "2026-11",
      total: 2047500,
      categories: [
        { category: "food", amount: 1323000, count: 1 },
        { category: "home", amount: 724500, count: 1 },
      ],
      drafts: { count: 1, amount: 180000, onlyId: draftId },
    });
  });

  it("matches the Home summary total", async () => {
    const client = await signedIn();
    await seedMain(client);
    const summary = (await (await client.get("/api/summary?month=2026-11")).json()) as {
      month: { totals: Record<string, number> };
    };
    expect((await stats(client)).total).toBe(summary.month.totals.VND);
  });

  it("month bounds", async () => {
    const client = await signedIn();
    const a = await create(client);
    insertExpense(client, a, { status: "ready", amount: 1, category: "food", spentOn: "2026-10-31" });
    insertExpense(client, a, { status: "ready", amount: 20, category: "food", spentOn: "2026-11-01" });
    insertExpense(client, a, { status: "ready", amount: 300, category: "food", spentOn: "2026-11-30" });
    insertExpense(client, a, { status: "ready", amount: 4000, category: "food", spentOn: "2026-12-01" });
    insertExpense(client, a, { status: "draft", amount: 50000, spentOn: "2026-12-01" });
    const body = await stats(client);
    expect(body.total).toBe(320);
    expect(body.categories).toEqual([{ category: "food", amount: 320, count: 2 }]);
    expect(body.drafts).toEqual({ count: 0, amount: 0, onlyId: null });
  });

  it("one sheet vs all", async () => {
    const client = await signedIn();
    const a = await create(client, "A");
    const b = await create(client, "B");
    insertExpense(client, a, { status: "ready", amount: 100, category: "food" });
    insertExpense(client, b, { status: "ready", amount: 200, category: "food" });
    const draftA = insertExpense(client, a, { status: "draft", amount: 7 });
    insertExpense(client, b, { status: "draft", amount: 11 });
    const all = await stats(client);
    expect(all.total).toBe(300);
    expect(all.drafts).toMatchObject({ count: 2, amount: 18, onlyId: null });
    const onlyA = await stats(client, `?month=2026-11&sheet=${a}`);
    expect(onlyA.total).toBe(100);
    expect(onlyA.categories).toEqual([{ category: "food", amount: 100, count: 1 }]);
    expect(onlyA.drafts).toEqual({ count: 1, amount: 7, onlyId: draftA });
  });

  it("ignores non-VND rows", async () => {
    const client = await signedIn();
    const a = await create(client);
    insertExpense(client, a, { status: "ready", amount: 100, category: "food" });
    insertExpense(client, a, { status: "ready", amount: 5000, category: "fun", currency: "USD" });
    insertExpense(client, a, { status: "draft", amount: 9000, currency: "USD" });
    const body = await stats(client);
    expect(body.total).toBe(100);
    expect(body.categories).toEqual([{ category: "food", amount: 100, count: 1 }]);
    expect(body.drafts).toEqual({ count: 0, amount: 0, onlyId: null });
  });

  it("sort order", async () => {
    const client = await signedIn();
    const a = await create(client);
    insertExpense(client, a, { status: "ready", amount: 500, category: "home" });
    insertExpense(client, a, { status: "ready", amount: 500, category: "food" });
    insertExpense(client, a, { status: "ready", amount: 900, category: "fun" });
    expect((await stats(client)).categories.map((c) => c.category)).toEqual(["fun", "food", "home"]);
  });

  it("drafts count, sum and onlyId", async () => {
    const client = await signedIn();
    expect((await stats(client)).drafts).toEqual({ count: 0, amount: 0, onlyId: null });
    const a = await create(client);
    insertExpense(client, a, { status: "draft", amount: null });
    insertExpense(client, a, { status: "draft", amount: null });
    expect((await stats(client)).drafts).toEqual({ count: 2, amount: 0, onlyId: null });
  });

  it("rejects bad months", async () => {
    const client = await signedIn();
    for (const q of ["", "?month=", "?month=2026-13", "?month=2026-1", "?month=abc"]) {
      const res = await client.get(`/api/stats${q}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_month" });
    }
  });

  it("empty or foreign sheet is 404", async () => {
    const db = freshDb();
    const owner = await signedIn("owner.one", db);
    const other = await signedIn("other.two", db);
    const sheet = await create(owner);
    for (const q of [`?month=2026-11&sheet=${sheet}`, "?month=2026-11&sheet=", "?month=2026-11&sheet=nope"]) {
      const res = await other.get(`/api/stats${q}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    expect((await owner.get("/api/stats?month=2026-11&sheet=")).status).toBe(404);
    expect((await owner.get(`/api/stats?month=2026-11&sheet=${sheet}`)).status).toBe(200);
  });

  it("requires a session", async () => {
    const res = await makeClient().get("/api/stats?month=2026-11");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthenticated" });
  });

  it("other users' expenses never count", async () => {
    const db = freshDb();
    const one = await signedIn("owner.one", db);
    const two = await signedIn("other.two", db);
    insertExpense(one, await create(one), { status: "ready", amount: 100, category: "food" });
    insertExpense(two, await create(two), { status: "ready", amount: 2000, category: "home" });
    expect((await stats(one)).total).toBe(100);
    expect((await stats(two)).total).toBe(2000);
  });

  it("shared expenses count your part", async () => {
    const client = await signedIn();
    const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
    const shared = ((await res.json()) as { sheet: { id: string } }).sheet.id;
    const people = (
      (await (await client.get(`/api/sheets/${shared}/participants`)).json()) as { participants: { id: string }[] }
    ).participants.map((p) => p.id);
    const [owner, an, huy] = people;
    const body = { item: "x", spentOn: "2026-11-10" };
    const post = (b: object) => client.post(`/api/sheets/${shared}/expenses`, { ...body, ...b });
    await post({ amount: 90000, category: "food", status: "ready", split: { method: "equal", participants: [owner, an, huy] } });
    await post({ amount: 50000, category: "fun", status: "ready", split: { method: "equal", participants: [an, huy] } });
    const privateSheet = await create(client, "Mine");
    insertExpense(client, privateSheet, { status: "ready", amount: 20000, category: "food" });
    await post({ amount: 40000, category: "food", status: "draft", split: { method: "equal", participants: [an, huy] } });
    const noAmount = await post({ status: "draft" });
    const noAmountId = ((await noAmount.json()) as { expense: { id: string } }).expense.id;

    const body1 = await stats(client);
    expect(body1.total).toBe(50000);
    expect(body1.categories).toEqual([{ category: "food", amount: 50000, count: 2 }]);
    expect(body1.drafts).toEqual({ count: 1, amount: 0, onlyId: noAmountId });
  });
});
