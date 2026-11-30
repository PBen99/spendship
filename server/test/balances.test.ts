import { describe, expect, it } from "vitest";
import { insertPayment, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
const base = { item: "Vé", category: "food", spentOn: "2026-11-10" };

async function setup(client: Client) {
  const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
  const sheet = ((await res.json()) as Json).sheet.id as string;
  const people = ((await (await client.get(`/api/sheets/${sheet}/participants`)).json()) as Json).participants as Json[];
  const [owner, an, huy] = people.map((p) => p.id as string) as [string, string, string];
  return { sheet, owner, an, huy };
}

async function expense(client: Client, sheet: string, b: Json): Promise<string> {
  const res = await client.post(`/api/sheets/${sheet}/expenses`, { ...base, status: "ready", ...b });
  if (res.status !== 201) throw new Error(`expense: ${res.status} ${await res.text()}`);
  return ((await res.json()) as Json).expense.id as string;
}

const equal = (...participants: string[]) => ({ method: "equal", participants });

/** Owner pays 90.000 for three, An pays 60.000 for An and Huy: owner +60.000, An 0, Huy −60.000. */
async function trip(client: Client) {
  const ids = await setup(client);
  const { sheet, owner, an, huy } = ids;
  await expense(client, sheet, { amount: 90000, paidBy: owner, split: equal(owner, an, huy) });
  await expense(client, sheet, { amount: 60000, paidBy: an, split: equal(an, huy) });
  return ids;
}

async function balances(client: Client, sheet: string): Promise<Json> {
  const res = await client.get(`/api/sheets/${sheet}/balances`);
  expect(res.status).toBe(200);
  return (await res.json()) as Json;
}

function byId(b: Json): Record<string, number> {
  const map: Record<string, number> = {};
  for (const r of b.balances as Json[]) map[r.participant.id] = r.balance;
  expect(Object.values(map).reduce((s, x) => s + x, 0)).toBe(0);
  return map;
}

const count = (c: Client) => (c.sqlite.db.prepare("SELECT COUNT(*) AS n FROM payments").get() as { n: number }).n;

describe("balances", () => {
  it("balances follow ready expenses", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await trip(client);
    const b = await balances(client, sheet);
    expect(byId(b)).toEqual({ [owner]: 60000, [an]: 0, [huy]: -60000 });
    expect(b.total).toBe(150000);
    expect(b.balances.map((r: Json) => [r.participant.name, r.participant.isOwner, r.participant.position])).toEqual([
      ["Linh Tran", true, 0],
      ["An", false, 1],
      ["Huy", false, 2],
    ]);
    expect(b.balances[0]).toMatchObject({ paid: 90000, share: 30000, sent: 0, received: 0 });

    await expense(client, sheet, { amount: 30000, paidBy: huy, split: equal(owner), status: "draft" });
    const voided = await expense(client, sheet, { amount: 30000, paidBy: huy, split: equal(owner) });
    await client.post(`/api/expenses/${voided}/status`, { to: "void" });
    const other = await setup(client);
    await expense(client, other.sheet, { amount: 40000, paidBy: other.huy, split: equal(other.owner) });
    expect(byId(await balances(client, sheet))).toEqual({ [owner]: 60000, [an]: 0, [huy]: -60000 });
  });

  it("payments move balances", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await trip(client);
    insertPayment(client, sheet, { from: huy, to: owner, amount: 20000 });
    const b = await balances(client, sheet);
    expect(byId(b)).toEqual({ [owner]: 40000, [an]: 0, [huy]: -40000 });
    expect(b.payments).toMatchObject([{ from: huy, to: owner, amount: 20000, method: "bank", paidOn: "2026-11-20", note: null }]);
  });

  it("removed people stay", async () => {
    const client = await signedIn();
    const { sheet, huy } = await trip(client);
    expect((await client.delete(`/api/participants/${huy}`)).status).toBe(204);
    const row = ((await balances(client, sheet)).balances as Json[]).find((r) => r.participant.id === huy)!;
    expect(row).toMatchObject({ balance: -60000, participant: { removed: true } });
  });

  it("other users get 404", async () => {
    const db = freshDb();
    const owner = await signedIn("linh.tran", db);
    const other = await signedIn("other.two", db);
    const { sheet, owner: me, huy } = await trip(owner);
    expect((await other.get(`/api/sheets/${sheet}/balances`)).status).toBe(404);
    const pay = await other.post(`/api/sheets/${sheet}/payments`, { from: huy, to: me, amount: 1000, method: "cash", paidOn: "2026-11-30" });
    expect(pay.status).toBe(404);
    const id = insertPayment(owner, sheet, { from: huy, to: me, amount: 1000 });
    expect((await other.delete(`/api/payments/${id}`)).status).toBe(404);
    expect(count(owner)).toBe(1);
  });
});

describe("payments API", () => {
  const pay = (b: Json) => ({ method: "cash", paidOn: "2026-11-30", ...b });

  it("records a payment", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await trip(client);
    client.sqlite.db.prepare("UPDATE sheets SET activity_at = 1 WHERE id = ?").run(sheet);
    const res = await client.post(`/api/sheets/${sheet}/payments`, pay({ from: huy, to: owner, amount: 60000, note: " phòng " }));
    expect(res.status).toBe(201);
    expect(((await res.json()) as Json).payment).toMatchObject({ from: huy, to: owner, amount: 60000, method: "cash", note: "phòng" });
    expect(byId(await balances(client, sheet))).toEqual({ [owner]: 0, [an]: 0, [huy]: 0 });
    const activity = client.sqlite.db.prepare("SELECT activity_at FROM sheets WHERE id = ?").get(sheet) as { activity_at: number };
    expect(activity.activity_at).toBeGreaterThan(1);
  });

  it("payment limit", async () => {
    const client = await signedIn();
    const { sheet, owner, huy } = await trip(client);
    const over = await client.post(`/api/sheets/${sheet}/payments`, pay({ from: huy, to: owner, amount: 70000 }));
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual({ errors: { amount: "Nhiều hơn số cần chuyển (60.000 ₫)." } });
    const wrongWay = await client.post(`/api/sheets/${sheet}/payments`, pay({ from: owner, to: huy, amount: 1000 }));
    expect(await wrongWay.json()).toEqual({ errors: { amount: "Nhiều hơn số cần chuyển (0 ₫)." } });
    expect(count(client)).toBe(0);
  });

  it("payment refusals write nothing", async () => {
    const client = await signedIn();
    const { sheet, owner, huy } = await trip(client);
    const other = await setup(client);
    const cases: [Json, string][] = [
      [{ from: other.huy, to: owner, amount: 1000 }, "to"],
      [{ from: huy, to: huy, amount: 1000 }, "to"],
      [{ from: huy, to: owner, amount: 1000, method: "card" }, "method"],
      [{ from: huy, to: owner, amount: 1000, paidOn: "x" }, "paidOn"],
      [{ from: huy, to: owner, amount: 1000, note: "x".repeat(501) }, "note"],
      [{ from: huy, to: owner, amount: "1000" }, "amount"],
    ];
    for (const [b, field] of cases) {
      const res = await client.post(`/api/sheets/${sheet}/payments`, pay(b));
      expect(res.status).toBe(400);
      expect(Object.keys(((await res.json()) as Json).errors)).toEqual([field]);
    }
    expect(count(client)).toBe(0);
  });

  it("undo", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await trip(client);
    const res = await client.post(`/api/sheets/${sheet}/payments`, pay({ from: huy, to: owner, amount: 60000 }));
    const id = ((await res.json()) as Json).payment.id as string;
    expect((await client.delete(`/api/payments/${id}`)).status).toBe(204);
    expect(byId(await balances(client, sheet))).toEqual({ [owner]: 60000, [an]: 0, [huy]: -60000 });
    expect((await client.delete(`/api/payments/${id}`)).status).toBe(404);
  });

  it("editing an expense after a payment can turn a debt around", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await setup(client);
    const id = await expense(client, sheet, { amount: 30000, paidBy: owner, split: equal(owner, huy) });
    await client.post(`/api/sheets/${sheet}/payments`, pay({ from: huy, to: owner, amount: 15000 }));
    await client.post(`/api/expenses/${id}/status`, { to: "void" });
    expect(byId(await balances(client, sheet))).toEqual({ [owner]: -15000, [an]: 0, [huy]: 15000 });
  });
});

describe("balances on sheets, summary and participants", () => {
  const month = "2026-11";
  const sheetsOf = async (c: Client) => ((await (await c.get(`/api/sheets?month=${month}`)).json()) as Json).sheets as Json[];
  const summaryOf = async (c: Client) => (await (await c.get(`/api/summary?month=${month}`)).json()) as Json;
  const peopleOf = async (c: Client, sheet: string) =>
    ((await (await c.get(`/api/sheets/${sheet}/participants`)).json()) as Json).participants as Json[];

  it("lists carry the owner's balance", async () => {
    const client = await signedIn();
    const { sheet } = await trip(client);
    const priv = ((await (await client.post("/api/sheets", { name: "Mine", currency: "VND" })).json()) as Json).sheet.id as string;
    await expense(client, priv, { amount: 20000 });

    const sheets = await sheetsOf(client);
    expect(sheets.find((s) => s.id === sheet)).toMatchObject({ myBalance: 60000, settled: false, totals: { VND: 150000 } });
    expect(sheets.find((s) => s.id === priv)).toMatchObject({ myBalance: 0, settled: true, totals: { VND: 20000 }, members: 1 });
    expect((await summaryOf(client)).unsettledSheets).toEqual([sheet]);
    const one = ((await (await client.get(`/api/sheets/${sheet}?month=${month}`)).json()) as Json).sheet;
    expect(one).toMatchObject({ myBalance: 60000, settled: false });
  });

  it("kept people keep the sheet unsettled", async () => {
    const client = await signedIn();
    const { sheet, an, huy } = await trip(client);
    expect((await client.delete(`/api/participants/${an}`)).status).toBe(204);
    expect((await client.delete(`/api/participants/${huy}`)).status).toBe(204);
    const s = (await sheetsOf(client)).find((x) => x.id === sheet)!;
    expect(s).toMatchObject({ members: 1, settled: false, myBalance: 60000 });
    expect((await summaryOf(client)).unsettledSheets).toEqual([sheet]);
  });

  it("balance per participant", async () => {
    const client = await signedIn();
    const { sheet, owner, huy } = await trip(client);
    const people = await peopleOf(client, sheet);
    expect(people.map((p) => [p.name, p.balance])).toEqual([
      ["Linh Tran", 60000],
      ["An", 0],
      ["Huy", -60000],
    ]);

    const add = await client.post(`/api/sheets/${sheet}/participants`, { name: "Mai" });
    const mai = ((await add.json()) as Json).participant.id as string;
    await expense(client, sheet, { amount: 10000, paidBy: owner, split: equal(owner, huy) });
    client.sqlite.db.prepare("DELETE FROM expense_shares WHERE participant_id = ?").run(mai);
    insertPayment(client, sheet, { from: huy, to: mai, amount: 1000 });
    const maiRow = (await peopleOf(client, sheet)).find((p) => p.id === mai)!;
    expect(maiRow).toMatchObject({ expenseCount: 0, paymentCount: 1, balance: -1000 });
    expect((await client.delete(`/api/participants/${mai}`)).status).toBe(204);
    expect((await peopleOf(client, sheet)).find((p) => p.id === mai)).toMatchObject({ removed: true });
  });

  it("move drops payments between the two", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await trip(client);
    insertPayment(client, sheet, { from: huy, to: an, amount: 10000 });
    insertPayment(client, sheet, { from: huy, to: owner, amount: 5000 });
    expect((await client.delete(`/api/participants/${huy}?moveTo=${an}`)).status).toBe(204);

    const payments = client.sqlite.db
      .prepare("SELECT from_participant AS f, to_participant AS t, amount FROM payments")
      .all() as { f: string; t: string; amount: number }[];
    expect(payments.map((p) => ({ ...p }))).toEqual([{ f: an, t: owner, amount: 5000 }]);
    const b = byId(await balances(client, sheet));
    expect(b[huy]).toBeUndefined();
    expect(b).toEqual({ [owner]: 55000, [an]: -55000 });
  });
});
