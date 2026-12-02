import { afterEach, describe, expect, it, vi } from "vitest";
import { equal, makeClient, sharedSheet, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type Json = Record<string, any>;
const DAY = 24 * 60 * 60 * 1000;
const base = { item: "Phòng", category: "stay", spentOn: "2026-11-10", status: "ready" };

/** A shared sheet where Huy owes the owner 60.000 and An is even; the expense carries a private note. */
export async function trip(client: Client) {
  const ids = await sharedSheet(client);
  const { sheet, owner, an, huy } = ids;
  await client.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 90000, paidBy: owner, split: equal(owner, an, huy), note: "secret note" });
  await client.post(`/api/sheets/${sheet}/expenses`, { ...base, item: "Taxi", amount: 60000, paidBy: an, split: equal(an, huy) });
  return ids;
}

export async function openLink(client: Client, sheet: string, body: Json = {}) {
  const res = await client.post(`/api/sheets/${sheet}/link`, body);
  return { status: res.status, link: ((await res.json()) as Json).link as Json };
}

afterEach(() => vi.useRealTimers());

describe("read-only link, owner side (spec 008)", () => {
  it("creates one link, changes it, and revokes it for good", async () => {
    const client = await signedIn();
    const { sheet } = await trip(client);
    expect(((await (await client.get(`/api/sheets/${sheet}/link`)).json()) as Json).link).toBeNull();

    const first = await openLink(client, sheet);
    expect(first.status).toBe(201);
    expect(first.link).toMatchObject({ expiresSettled: false, showPayment: true });
    expect(first.link.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first.link.expiresAt - Date.now()).toBeGreaterThan(29 * DAY);

    const again = await openLink(client, sheet);
    expect(again).toEqual({ status: 200, link: first.link });

    const patched = await client.patch(`/api/sheets/${sheet}/link`, { expiry: "settled", showPayment: false });
    expect(((await patched.json()) as Json).link).toMatchObject({ token: first.link.token, expiresAt: null, expiresSettled: true, showPayment: false });
    expect((await client.patch(`/api/sheets/${sheet}/link`, { expiry: "1y" })).status).toBe(400);

    expect((await client.delete(`/api/sheets/${sheet}/link`)).status).toBe(204);
    expect(((await (await client.get(`/api/sheets/${sheet}/link`)).json()) as Json).link).toBeNull();
    expect((await client.get(`/api/view/${first.link.token}`)).status).toBe(404);
    const fresh = await openLink(client, sheet);
    expect(fresh.link.token).not.toBe(first.link.token);
  });

  it("expires after the chosen time", async () => {
    const client = await signedIn();
    const { sheet } = await trip(client);
    const { link } = await openLink(client, sheet, { expiry: "7d" });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 7 * DAY + 1 });
    expect((await client.get(`/api/view/${link.token}`)).status).toBe(404);
    expect(((await (await client.get(`/api/sheets/${sheet}/link`)).json()) as Json).link).toBeNull();
  });

  it("is only for the owner's shared sheets", async () => {
    const db = freshDb();
    const client = await signedIn("linh.tran", db);
    const { sheet } = await trip(client);
    const other = await signedIn("other.two", db);
    expect((await other.post(`/api/sheets/${sheet}/link`, {})).status).toBe(404);
    expect((await other.get(`/api/sheets/${sheet}/link`)).status).toBe(404);
    expect((await other.delete(`/api/sheets/${sheet}/link`)).status).toBe(404);
    expect((await makeClient({}, undefined, db).get(`/api/sheets/${sheet}/link`)).status).toBe(401);

    const mine = (await (await client.post("/api/sheets", { name: "Riêng", currency: "VND" })).json()) as Json;
    expect((await client.post(`/api/sheets/${mine.sheet.id}/link`, {})).status).toBe(404);
  });

  it("goes away with the sheet", async () => {
    const client = await signedIn();
    const { sheet } = await trip(client);
    const { link } = await openLink(client, sheet);
    expect((await client.delete(`/api/sheets/${sheet}`)).status).toBe(204);
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM share_links").get()).toMatchObject({ n: 0 });
    expect((await client.get(`/api/view/${link.token}`)).status).toBe(404);
  });
});
