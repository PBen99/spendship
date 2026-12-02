import { afterEach, describe, expect, it, vi } from "vitest";
import { ORIGIN, makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";
import { openLink, trip } from "./links.test";

type Json = Record<string, any>;
const bank = { bankBin: "970436", accountNumber: "0123456789", accountName: "Trần Linh" };

/** A trip with payment info and a link, plus a guest client on the same database (no session). */
async function setup(linkBody: Json = {}) {
  const db = freshDb();
  const owner = await signedIn("linh.tran", db);
  await owner.request("/api/me/payment-info", { method: "PUT", body: bank });
  const ids = await trip(owner);
  const { link } = await openLink(owner, ids.sheet, linkBody);
  const guest = makeClient({}, ORIGIN, db);
  return { client: owner, guest, token: link.token as string, ...ids };
}

async function page(c: Client, token: string) {
  const res = await c.get(`/api/view/${token}`);
  return { res, json: res.status === 200 ? ((await res.json()) as Json) : null };
}

const claim = (c: Client, token: string, participantId: string, amount: unknown) =>
  c.post(`/api/view/${token}/claims`, { participantId, amount });

/** Writes an expense straight into the database, for statuses the API makes awkward to reach. */
function rawExpense(c: Client, sheet: string, status: string, item: string) {
  c.sqlite.db
    .prepare(
      `INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, item, category, spent_on, created_at, updated_at)
       SELECT ?, s.id, s.owner_id, ?, 1000, 'VND', ?, 'food', '2026-11-12', 1, 1 FROM sheets s WHERE s.id = ?`,
    )
    .run(crypto.randomUUID(), status, item, sheet);
}

afterEach(() => vi.useRealTimers());

describe("read-only link, guest side (spec 008)", () => {
  it("shows the sheet, balances, Ready expenses with parts, and the bank details", async () => {
    const { guest, token, an, huy, ...ids } = await setup();
    const { res, json } = await page(guest, token);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(json!.sheet).toMatchObject({ name: "Trip", ownerName: "Linh Tran" });
    expect(json!.people).toEqual([
      { id: ids.owner, name: "Linh Tran", isOwner: true, balance: 60000 },
      { id: an, name: "An", isOwner: false, balance: 0 },
      { id: huy, name: "Huy", isOwner: false, balance: -60000 },
    ]);
    expect(json!.expenses.map((e: Json) => e.item)).toEqual(["Taxi", "Phòng"]);
    expect(json!.expenses[0].parts).toEqual({ [an]: 30000, [huy]: 30000 });
    expect(json!.payment).toMatchObject({ bankName: "Vietcombank", accountNumber: "0123456789" });
    expect(json!.claims).toEqual({});
  });

  it("never sends notes, accounts, drafts, voided expenses, or bank details with the QR switch off", async () => {
    const { client: owner, guest, token, sheet } = await setup({ showPayment: false });
    rawExpense(owner, sheet, "draft", "Nháp bí mật");
    rawExpense(owner, sheet, "void", "Đã hủy bí mật");
    const res = await guest.get(`/api/view/${token}`);
    const text = await res.text();
    for (const secret of ["secret note", "linh.tran", "0123456789", "Nháp bí mật", "Đã hủy bí mật", "user"]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(JSON.parse(text).payment).toBeNull();
  });

  it("answers the same 404 for unknown, malformed and revoked links", async () => {
    const { client: owner, guest, token, sheet } = await setup();
    expect((await guest.get("/api/view/AAAAAAAAAAAAAAAAAAAAAA")).status).toBe(404);
    expect((await guest.get("/api/view/nope")).status).toBe(404);
    await owner.delete(`/api/sheets/${sheet}/link`);
    const res = await guest.get(`/api/view/${token}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("settle link stays dead once the sheet is settled", async () => {
    const { client: owner, guest, token, sheet, huy, ...ids } = await setup({ expiry: "settled" });
    expect((await guest.get(`/api/view/${token}`)).status).toBe(200);
    const pay = { from: huy, to: ids.owner, amount: 60000, method: "bank", paidOn: "2026-11-30" };
    expect((await owner.post(`/api/sheets/${sheet}/payments`, pay)).status).toBe(201);
    expect((await guest.get(`/api/view/${token}`)).status).toBe(404);
    await owner.post(`/api/sheets/${sheet}/expenses`, {
      item: "Nước",
      category: "food",
      spentOn: "2026-11-30",
      status: "ready",
      amount: 30000,
      paidBy: ids.owner,
      split: { method: "equal", participants: [ids.owner, huy] },
    });
    expect((await guest.get(`/api/view/${token}`)).status).toBe(404);
  });

  it("takes one open claim per person, checked against the payment limit", async () => {
    const { guest, token, an, huy, ...ids } = await setup();
    expect((await claim(guest, token, huy, 50000)).status).toBe(201);
    const again = await claim(guest, token, huy, 60000);
    expect(again.status).toBe(201);
    expect(guest.sqlite.db.prepare("SELECT COUNT(*) AS n, MAX(amount) AS a FROM payment_claims WHERE closed_at IS NULL").get()).toMatchObject({ n: 1, a: 60000 });
    expect((await page(guest, token)).json!.claims[huy]).toMatchObject({ amount: 60000 });

    expect((await claim(guest, token, huy, 60001)).status).toBe(400);
    expect((await claim(guest, token, huy, "60000")).status).toBe(400);
    expect((await claim(guest, token, huy, 0)).status).toBe(400);
    const even = await claim(guest, token, an, 1000);
    expect(even.status).toBe(409);
    expect(await even.json()).toEqual({ errors: { amount: "Bạn không có khoản nào cần trả cho Linh Tran." } });
    expect((await claim(guest, token, ids.owner, 1000)).status).toBe(404);
    expect((await claim(guest, token, "someone", 1000)).status).toBe(404);

    const crossSite = { method: "POST", body: { participantId: huy, amount: 1000 }, headers: { origin: "https://evil.example" } };
    expect((await guest.request(`/api/view/${token}/claims`, crossSite)).status).toBe(403);
  });

  it("allows 20 claims per sheet per day", async () => {
    const { guest, token, huy } = await setup();
    for (let i = 1; i <= 20; i++) expect((await claim(guest, token, huy, 1000 + i)).status).toBe(201);
    const res = await claim(guest, token, huy, 2000);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ errors: { amount: "Đã báo trả quá nhiều lần hôm nay. Hãy thử lại vào ngày mai." } });
  });
});

describe("claims, owner side (spec 008)", () => {
  it("lists, confirms through a payment, and dismisses claims", async () => {
    const { client: owner, guest, token, sheet, huy, ...ids } = await setup();
    await claim(guest, token, huy, 60000);
    const list = (await (await owner.get(`/api/sheets/${sheet}/claims`)).json()) as Json;
    expect(list.claims).toHaveLength(1);
    const id = list.claims[0].id as string;
    expect(list.claims[0]).toMatchObject({ participantId: huy, amount: 60000 });

    // A claim id is checked against the payer and the sheet.
    const pay = { from: huy, to: ids.owner, amount: 60000, method: "bank", paidOn: "2026-11-30" };
    expect((await owner.post(`/api/sheets/${sheet}/payments`, { ...pay, from: ids.an, amount: 1, claimId: id })).status).toBe(400);
    expect((await owner.post(`/api/sheets/${sheet}/payments`, { ...pay, claimId: "nope" })).status).toBe(404);
    expect((await owner.post(`/api/sheets/${sheet}/payments`, { ...pay, claimId: id })).status).toBe(201);
    expect(((await (await owner.get(`/api/sheets/${sheet}/claims`)).json()) as Json).claims).toEqual([]);
    expect(owner.sqlite.db.prepare("SELECT closed_how FROM payment_claims WHERE id = ?").get(id)).toMatchObject({ closed_how: "confirmed" });
  });

  it("dismisses a claim and closes claims that are no longer owed", async () => {
    const db = freshDb();
    const owner = await signedIn("linh.tran", db);
    const { sheet, huy, ...ids } = await trip(owner);
    const { link } = await openLink(owner, sheet);
    const guest = makeClient({}, ORIGIN, db);

    await claim(guest, link.token, huy, 60000);
    const id = (((await (await owner.get(`/api/sheets/${sheet}/claims`)).json()) as Json).claims[0] as Json).id;
    expect((await owner.post(`/api/sheets/${sheet}/claims/${id}/dismiss`)).status).toBe(204);
    expect((await owner.post(`/api/sheets/${sheet}/claims/${id}/dismiss`)).status).toBe(404);

    await claim(guest, link.token, huy, 60000);
    await owner.post(`/api/sheets/${sheet}/payments`, { from: huy, to: ids.owner, amount: 60000, method: "cash", paidOn: "2026-11-30" });
    expect(((await (await owner.get(`/api/sheets/${sheet}/claims`)).json()) as Json).claims).toEqual([]);

    const other = await signedIn("other.two", db);
    expect((await other.get(`/api/sheets/${sheet}/claims`)).status).toBe(404);
  });
});
