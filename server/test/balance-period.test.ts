// Spec 026: who owes whom in a period.
import { describe, expect, it } from "vitest";
import { parseBalancePeriod } from "../src/shared/balances";
import { equal, insertPayment, sharedSheet, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;

async function expense(client: Client, sheet: string, b: Json): Promise<void> {
  const res = await client.post(`/api/sheets/${sheet}/expenses`, { item: "Vé", category: "food", status: "ready", ...b });
  if (res.status !== 201) throw new Error(`expense: ${res.status} ${await res.text()}`);
}

async function period(client: Client, sheet: string, query: string): Promise<Json> {
  const res = await client.get(`/api/sheets/${sheet}/balances?${query}`);
  expect(res.status).toBe(200);
  return (await res.json()) as Json;
}

function byId(b: Json): Record<string, number> {
  const map: Record<string, number> = {};
  for (const r of b.balances as Json[]) map[r.participant.id] = r.balance;
  expect(Object.values(map).reduce((s, x) => s + x, 0)).toBe(0);
  return map;
}

/** November: owner pays 90.000 for three. December: An pays 60.000 for An and Huy. */
async function twoMonths(client: Client) {
  const ids = await sharedSheet(client);
  const { sheet, owner, an, huy } = ids;
  await expense(client, sheet, { amount: 90000, spentOn: "2026-11-10", paidBy: owner, split: equal(owner, an, huy) });
  await expense(client, sheet, { amount: 60000, spentOn: "2026-12-05", paidBy: an, split: equal(an, huy) });
  return ids;
}

describe("parseBalancePeriod", () => {
  it("reads bounds and the payments switch", () => {
    expect(parseBalancePeriod({})).toEqual({ ok: true, value: { from: null, to: null, payments: true } });
    expect(parseBalancePeriod({ from: "2026-11-01", to: "2026-11-01", payments: "0" })).toEqual({
      ok: true,
      value: { from: "2026-11-01", to: "2026-11-01", payments: false },
    });
    expect(parseBalancePeriod({ from: "", to: "" })).toMatchObject({ ok: true, value: { from: null, to: null } });
  });

  it("refuses bad dates and an end before the start", () => {
    expect(parseBalancePeriod({ from: "2026-02-30" })).toEqual({ ok: false, errors: { from: "Nhập ngày hợp lệ." } });
    expect(parseBalancePeriod({ to: "nope" })).toEqual({ ok: false, errors: { to: "Nhập ngày hợp lệ." } });
    expect(parseBalancePeriod({ from: "2026-11-02", to: "2026-11-01" })).toEqual({
      ok: false,
      errors: { to: "Đến ngày phải từ ngày bắt đầu trở đi." },
    });
  });
});

describe("balances in a period", () => {
  it("counts only the period's ready expenses, both days inclusive", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await twoMonths(client);
    const nov = await period(client, sheet, "from=2026-11-01&to=2026-11-30");
    expect(byId(nov)).toEqual({ [owner]: 60000, [an]: -30000, [huy]: -30000 });
    expect(nov).toMatchObject({ total: 90000, expenseCount: 1 });

    const dec = await period(client, sheet, "from=2026-12-05&to=2026-12-05");
    expect(byId(dec)).toEqual({ [owner]: 0, [an]: 30000, [huy]: -30000 });

    const all = await period(client, sheet, "");
    expect(byId(all)).toEqual({ [owner]: 60000, [an]: 0, [huy]: -60000 });
    expect(all).toMatchObject({ total: 150000, expenseCount: 2 });

    await expense(client, sheet, { amount: 30000, spentOn: "2026-11-11", paidBy: huy, split: equal(owner), status: "draft" });
    const other = await sharedSheet(client);
    await expense(client, other.sheet, { amount: 40000, spentOn: "2026-11-12", paidBy: other.huy, split: equal(other.owner) });
    expect(byId(await period(client, sheet, "from=2026-11-01&to=2026-11-30"))).toEqual(byId(nov));
  });

  it("counts payments dated in the period, or none with payments=0", async () => {
    const client = await signedIn();
    const { sheet, owner, an, huy } = await twoMonths(client);
    insertPayment(client, sheet, { from: huy, to: owner, amount: 30000, paidOn: "2026-12-02" });

    const nov = await period(client, sheet, "from=2026-11-01&to=2026-11-30");
    expect(byId(nov)).toEqual({ [owner]: 60000, [an]: -30000, [huy]: -30000 });
    expect(nov.payments).toEqual([]);

    const dec = await period(client, sheet, "from=2026-12-01&to=2026-12-31");
    expect(byId(dec)).toEqual({ [owner]: -30000, [an]: 30000, [huy]: 0 });
    expect(dec.payments).toHaveLength(1);

    const gross = await period(client, sheet, "from=2026-12-01&to=2026-12-31&payments=0");
    expect(byId(gross)).toEqual({ [owner]: 0, [an]: 30000, [huy]: -30000 });
    expect(gross.payments).toEqual([]);
    expect(gross.balances.every((r: Json) => r.sent === 0 && r.received === 0)).toBe(true);
  });

  it("answers 400 for a bad period and 404 for another user's sheet", async () => {
    const db = freshDb();
    const client = await signedIn("linh.tran", db);
    const other = await signedIn("other.two", db);
    const { sheet } = await twoMonths(client);
    const bad = await client.get(`/api/sheets/${sheet}/balances?from=2026-12-01&to=2026-11-01`);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ errors: { to: "Đến ngày phải từ ngày bắt đầu trở đi." } });
    expect((await client.get(`/api/sheets/${sheet}/balances?from=x`)).status).toBe(400);

    expect((await other.get(`/api/sheets/${sheet}/balances?from=2026-11-01`)).status).toBe(404);
  });
});
