import { afterEach, describe, expect, it, vi } from "vitest";
import { ORIGIN, equal, makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";
import { openLink, trip } from "./links.test";

type Json = Record<string, any>;
const DAY = 24 * 60 * 60 * 1000;
const base = { item: "Ăn tối", category: "food", spentOn: "2026-11-12", status: "ready" };
const bank = { bankBin: "970436", accountNumber: "0123456789", accountName: "Le Huy" };

const json = async (res: Response) => (await res.json()) as Json;

/** Linh's trip (Huy owes Linh 60.000), plus Huy and Mai with their own accounts on the same database. */
async function setup() {
  const db = freshDb();
  const linh = await signedIn("linh.tran", db);
  const { sheet, owner: ownerId, an, huy } = await trip(linh);
  const huyUser = await signedIn("huy.le", db);
  const mai = await signedIn("mai.vo", db);
  return { linh, huyUser, mai, db, sheet, ownerId, an, huy };
}

async function invite(linh: Client, sheet: string, pid: string, role?: string) {
  const res = await linh.post(`/api/sheets/${sheet}/participants/${pid}/invite`, role ? { role } : {});
  return { status: res.status, invite: (await json(res)).invite as Json };
}

/** Invites `pid` and lets `user` claim that spot. */
async function join(linh: Client, user: Client, sheet: string, pid: string, role = "editor") {
  const { invite: inv } = await invite(linh, sheet, pid, role);
  const res = await user.post(`/api/invites/${inv.token}/claim`, { participantId: pid });
  expect(res.status).toBe(200);
  return inv.token as string;
}

afterEach(() => vi.useRealTimers());

describe("invites (spec 009)", () => {
  it("creates one open invite per participant, changes its role, and cancels it", async () => {
    const { linh, sheet, huy } = await setup();
    expect((await json(await linh.get(`/api/sheets/${sheet}/participants/${huy}/invite`))).invite).toBeNull();
    const first = await invite(linh, sheet, huy);
    expect(first.status).toBe(201);
    expect(first.invite).toMatchObject({ role: "editor" });
    expect(first.invite.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first.invite.expiresAt - Date.now()).toBeGreaterThan(13 * DAY);

    const again = await invite(linh, sheet, huy, "viewer");
    expect(again).toEqual({ status: 200, invite: { ...first.invite, role: "viewer" } });
    expect((await invite(linh, sheet, huy, "linh")).status).toBe(400);

    const people = (await json(await linh.get(`/api/sheets/${sheet}/participants`))).participants as Json[];
    expect(people.find((p) => p.id === huy)).toMatchObject({ invited: true, role: null, username: null });

    expect((await linh.delete(`/api/sheets/${sheet}/participants/${huy}/invite`)).status).toBe(204);
    expect((await linh.get(`/api/invites/${first.invite.token}`)).status).toBe(404);
    expect((await invite(linh, sheet, huy)).invite.token).not.toBe(first.invite.token);
  });

  it("only the owner invites, and only active name-only participants", async () => {
    const { linh, huyUser, mai, sheet, huy, an, ownerId } = await setup();
    expect((await invite(linh, sheet, ownerId)).status).toBe(404);
    expect((await mai.post(`/api/sheets/${sheet}/participants/${an}/invite`, {})).status).toBe(404);
    await join(linh, huyUser, sheet, huy);
    expect((await huyUser.post(`/api/sheets/${sheet}/participants/${an}/invite`, {})).status).toBe(403);
    expect((await invite(linh, sheet, huy)).status).toBe(409);
  });

  it("shows the right page to someone signed out, the owner, a member and a new person", async () => {
    const { linh, huyUser, mai, sheet, huy, an, db } = await setup();
    const { invite: inv } = await invite(linh, sheet, huy, "viewer");
    const guest = makeClient({}, ORIGIN, db);
    const view = async (c: Client) => json(await c.get(`/api/invites/${inv.token}`));

    expect(await view(guest)).toEqual({ state: "signed_out", sheetName: "Trip", ownerName: "Linh Tran" });
    expect(await view(linh)).toEqual({ state: "own", sheetId: sheet, participantName: "Huy" });
    const open = await view(huyUser);
    expect(open).toMatchObject({ state: "open", sheetName: "Trip", ownerName: "Linh Tran", role: "viewer", invited: huy });
    expect(open.spots).toEqual([
      { id: huy, name: "Huy", expenseCount: 2, balance: -60000 },
      { id: an, name: "An", expenseCount: 2, balance: 0 },
    ]);
    // Mai joins as An; for her the invite now says she is already in the sheet.
    await join(linh, mai, sheet, an);
    expect(await view(mai)).toEqual({ state: "member", sheetId: sheet });
    expect((await guest.get("/api/invites/not-a-token")).status).toBe(404);
  });

  it("claiming links the spot with the invite's role and uses up the invite", async () => {
    const { linh, huyUser, mai, sheet, huy } = await setup();
    const token = await join(linh, huyUser, sheet, huy, "viewer");
    const people = (await json(await huyUser.get(`/api/sheets/${sheet}/participants`))).participants as Json[];
    expect(people.find((p) => p.id === huy)).toMatchObject({ isMe: true, isOwner: false, role: "viewer", username: "huy.le", invited: false });
    expect(people[0]).toMatchObject({ isOwner: true, isMe: false, role: "owner", username: "linh.tran" });
    expect((await mai.get(`/api/invites/${token}`)).status).toBe(404);
    expect((await mai.post(`/api/invites/${token}/claim`, { participantId: huy })).status).toBe(404);
  });

  it("tells the owner's open dialog that the spot was claimed meanwhile", async () => {
    const { linh, huyUser, sheet, huy } = await setup();
    await join(linh, huyUser, sheet, huy, "editor");
    const path = `/api/sheets/${sheet}/participants/${huy}/invite`;
    for (const res of [await linh.get(path), await linh.post(path, { role: "viewer" }), await linh.delete(path)]) {
      expect(res.status).toBe(409);
      expect(await json(res)).toEqual({ error: "claimed" });
    }
    const people = (await json(await linh.get(`/api/sheets/${sheet}/participants`))).participants as Json[];
    expect(people.find((p) => p.id === huy)).toMatchObject({ role: "editor", username: "huy.le" });
  });

  it("refuses a taken spot, a removed one, the owner, and someone already in the sheet", async () => {
    const { linh, huyUser, mai, sheet, huy, an } = await setup();
    const forHuy = (await invite(linh, sheet, huy)).invite.token;
    const forAn = (await invite(linh, sheet, an)).invite.token;
    // Huy's link opened by Mai, who picks Huy; then Huy picks Huy with An's link.
    expect((await mai.post(`/api/invites/${forHuy}/claim`, { participantId: huy })).status).toBe(200);
    expect((await huyUser.post(`/api/invites/${forAn}/claim`, { participantId: huy })).status).toBe(409);
    expect((await mai.post(`/api/invites/${forAn}/claim`, { participantId: an })).status).toBe(409);
    expect((await linh.post(`/api/invites/${forAn}/claim`, { participantId: an })).status).toBe(409);
    expect((await huyUser.post(`/api/invites/${forAn}/claim`, { participantId: "nope" })).status).toBe(409);
    expect((await huyUser.post(`/api/invites/${forAn}/claim`, { participantId: an })).status).toBe(200);
  });

  it("an expired invite stops working", async () => {
    const { linh, huyUser, sheet, huy } = await setup();
    const { invite: inv } = await invite(linh, sheet, huy);
    vi.useFakeTimers({ now: Date.now() + 15 * DAY, toFake: ["Date"] });
    expect((await huyUser.get(`/api/invites/${inv.token}`)).status).toBe(404);
    expect((await huyUser.post(`/api/invites/${inv.token}/claim`, { participantId: huy })).status).toBe(404);
    expect((await json(await linh.get(`/api/sheets/${sheet}/participants/${huy}/invite`))).invite).toBeNull();
  });
});

describe("members (spec 009)", () => {
  it("a member sees the sheet with their own balance, role and part", async () => {
    const { linh, huyUser, sheet, huy } = await setup();
    await join(linh, huyUser, sheet, huy, "viewer");
    const list = (await json(await huyUser.get("/api/sheets?month=2026-11"))).sheets as Json[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: sheet, role: "viewer", ownerName: "Linh Tran", myBalance: -60000, members: 3 });
    expect((await json(await huyUser.get(`/api/sheets/${sheet}`))).sheet).toMatchObject({ role: "viewer", myBalance: -60000 });
    // Huy's part: 30.000 + 30.000 in November.
    const summary = await json(await huyUser.get("/api/summary?month=2026-11"));
    expect(summary.month).toEqual({ totals: { VND: 60000 }, counts: { VND: 2 } });
    const stats = await json(await huyUser.get(`/api/stats?month=2026-11&sheet=${sheet}`));
    expect(stats.total).toBe(60000);
    const expenses = (await json(await huyUser.get(`/api/sheets/${sheet}/expenses`))).expenses as Json[];
    expect(expenses.map((e) => e.myShare)).toEqual([30000, 30000]);
    // The owner's own numbers do not change.
    expect((await json(await linh.get("/api/summary?month=2026-11"))).month.totals).toEqual({ VND: 30000 });
  });

  it("a viewer cannot write expenses or manage the sheet; outsiders get 404", async () => {
    const { linh, huyUser, mai, sheet, huy } = await setup();
    await join(linh, huyUser, sheet, huy, "viewer");
    const [expense] = (await json(await linh.get(`/api/sheets/${sheet}/expenses`))).expenses as Json[];
    const writes: [Client, string, string, Json?][] = [
      [huyUser, "POST", `/api/sheets/${sheet}/expenses`, { ...base, amount: 1000 }],
      [huyUser, "PATCH", `/api/expenses/${expense!.id}`, { item: "x" }],
      [huyUser, "POST", `/api/expenses/${expense!.id}/status`, { to: "void" }],
      [huyUser, "PATCH", `/api/sheets/${sheet}`, { name: "Mine" }],
      [huyUser, "DELETE", `/api/sheets/${sheet}`],
      [huyUser, "POST", `/api/sheets/${sheet}/participants`, { name: "Tú" }],
      [huyUser, "POST", `/api/sheets/${sheet}/link`, {}],
    ];
    for (const [c, method, path, body] of writes) {
      expect((await c.request(path, { method, body })).status, `${method} ${path}`).toBe(403);
    }
    for (const path of [`/api/sheets/${sheet}`, `/api/sheets/${sheet}/expenses`, `/api/expenses/${expense!.id}`, `/api/sheets/${sheet}/balances`]) {
      expect((await mai.get(path)).status, path).toBe(404);
    }
    expect((await mai.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 1000 })).status).toBe(404);
  });

  it("an editor changes any Ready expense; drafts are seen only by their creator", async () => {
    const { linh, huyUser, sheet, huy, an, ownerId } = await setup();
    await join(linh, huyUser, sheet, huy);
    const [expense] = (await json(await linh.get(`/api/sheets/${sheet}/expenses`))).expenses as Json[];
    expect((await huyUser.patch(`/api/expenses/${expense!.id}`, { ...base, item: "Taxi sân bay", amount: 60000, paidBy: an })).status).toBe(200);
    const draft = await json(await huyUser.post(`/api/sheets/${sheet}/expenses`, { ...base, status: "draft", amount: 5000, paidBy: huy }));
    const ownerList = (await json(await linh.get(`/api/sheets/${sheet}/expenses`))).expenses as Json[];
    expect(ownerList.map((e) => e.id)).not.toContain(draft.expense.id);
    expect((await linh.get(`/api/expenses/${draft.expense.id}`)).status).toBe(404);

    const d = await json(await linh.get(`/api/expenses/${expense!.id}`));
    expect(d.expense.createdBy).toEqual({ name: "Linh Tran", isMe: true });
    expect(d.expense.history[0]).toMatchObject({ kind: "edited", by: { name: "Huy", isMe: false } });
    const mine = await json(await huyUser.get(`/api/expenses/${expense!.id}`));
    expect(mine.expense.history[0].by).toEqual({ name: "Huy", isMe: true });
    expect(mine.expense.payer).toMatchObject({ isMe: false });
  });

  it("only the creator turns an expense back into a draft", async () => {
    const { linh, huyUser, sheet, huy } = await setup();
    await join(linh, huyUser, sheet, huy);
    const [expense] = (await json(await linh.get(`/api/sheets/${sheet}/expenses`))).expenses as Json[];
    expect((await huyUser.post(`/api/expenses/${expense!.id}/status`, { to: "draft" })).status).toBe(403);
    expect((await huyUser.post(`/api/expenses/${expense!.id}/status`, { to: "void" })).status).toBe(200);
    expect((await huyUser.post(`/api/expenses/${expense!.id}/status`, { to: "draft" })).status).toBe(403);
    expect((await linh.post(`/api/expenses/${expense!.id}/status`, { to: "draft" })).status).toBe(200);
  });

  it("two people voiding the same expense: one wins and history has one line", async () => {
    const { linh, huyUser, sheet, huy } = await setup();
    await join(linh, huyUser, sheet, huy);
    const [expense] = (await json(await linh.get(`/api/sheets/${sheet}/expenses`))).expenses as Json[];
    const id = expense!.id as string;
    const count = () => (linh.sqlite.db.prepare("SELECT COUNT(*) AS n FROM expense_events WHERE expense_id = ?").get(id) as { n: number }).n;
    const before = count();
    // The owner voids the expense between Huy's read and Huy's write.
    const db = linh.env.DB;
    const prepare = db.prepare.bind(db);
    let raced = false;
    (db as unknown as { prepare: typeof prepare }).prepare = (sql: string) => {
      if (!raced && sql.startsWith("UPDATE expenses SET status = ?, updated_at = ?")) {
        raced = true;
        linh.sqlite.db.prepare("UPDATE expenses SET status = 'void' WHERE id = ?").run(id);
      }
      return prepare(sql);
    };
    const lost = await huyUser.post(`/api/expenses/${id}/status`, { to: "void" });
    (db as unknown as { prepare: typeof prepare }).prepare = prepare;
    expect(lost.status).toBe(409);
    expect(count()).toBe(before);
    expect((await linh.post(`/api/expenses/${id}/status`, { to: "void" })).status).toBe(409);
  });

  it("a member records payments they receive and undoes their own", async () => {
    const { linh, huyUser, mai, sheet, huy, an, ownerId } = await setup();
    await join(linh, huyUser, sheet, huy);
    await join(linh, mai, sheet, an, "viewer");
    // Huy pays An 10.000 more than nothing: give An something to receive first.
    await linh.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 20000, paidBy: an, split: equal(an, huy) });
    const pay = (from: string, to: string) => ({ from, to, amount: 10000, method: "cash", paidOn: "2026-11-30" });
    expect((await huyUser.post(`/api/sheets/${sheet}/payments`, pay(huy, ownerId))).status).toBe(403);
    const ok = await mai.post(`/api/sheets/${sheet}/payments`, pay(huy, an));
    expect(ok.status).toBe(201);
    const paymentId = (await json(ok)).payment.id as string;
    const seen = await json(await huyUser.get(`/api/sheets/${sheet}/balances`));
    expect(seen.payments.find((p: Json) => p.id === paymentId).canUndo).toBe(false);
    expect((await huyUser.delete(`/api/payments/${paymentId}`)).status).toBe(403);
    expect((await mai.delete(`/api/payments/${paymentId}`)).status).toBe(204);
  });

  it("claims go to the receiver, who confirms or dismisses them", async () => {
    const { linh, huyUser, mai, sheet, huy, an, ownerId } = await setup();
    await join(linh, huyUser, sheet, huy);
    await join(linh, mai, sheet, an);
    expect((await huyUser.post(`/api/sheets/${sheet}/claims`, { toParticipantId: an, amount: 1000 })).status).toBe(409);
    const sent = await huyUser.post(`/api/sheets/${sheet}/claims`, { toParticipantId: ownerId, amount: 60000 });
    expect(sent.status).toBe(201);
    const claim = (await json(sent)).claim as Json;
    expect(claim).toMatchObject({ participantId: huy, to: ownerId, amount: 60000 });
    expect(await json(await huyUser.get(`/api/sheets/${sheet}/claims`))).toEqual({ claims: [], sent: [claim] });
    expect((await json(await linh.get(`/api/sheets/${sheet}/claims`))).claims).toEqual([claim]);
    expect((await json(await mai.get(`/api/sheets/${sheet}/claims`))).claims).toEqual([]);
    expect((await mai.post(`/api/sheets/${sheet}/claims/${claim.id}/dismiss`)).status).toBe(404);
    const confirm = await linh.post(`/api/sheets/${sheet}/payments`, {
      from: huy,
      to: ownerId,
      amount: 60000,
      method: "bank",
      paidOn: "2026-11-30",
      claimId: claim.id,
    });
    expect(confirm.status).toBe(201);
    expect((await json(await huyUser.get(`/api/sheets/${sheet}/claims`))).sent).toEqual([]);
  });

  it("members' bank accounts reach members only, never the guest page", async () => {
    const { linh, huyUser, mai, sheet, huy, db } = await setup();
    await huyUser.request("/api/me/payment-info", { method: "PUT", body: bank });
    await join(linh, huyUser, sheet, huy);
    const balances = await json(await linh.get(`/api/sheets/${sheet}/balances`));
    expect(balances.accounts[huy]).toMatchObject({ bankName: "Vietcombank", accountNumber: "0123456789" });
    expect((await mai.get(`/api/sheets/${sheet}/balances`)).status).toBe(404);
    const { link } = await openLink(linh, sheet);
    const guest = makeClient({}, ORIGIN, db);
    const text = await (await guest.get(`/api/view/${link.token}`)).text();
    expect(text).not.toContain("0123456789");
    expect(text).not.toContain("huy.le");
  });

  it("role changes apply at once; ending access and leaving keep the spot", async () => {
    const { linh, huyUser, mai, sheet, huy, an } = await setup();
    await join(linh, huyUser, sheet, huy);
    await join(linh, mai, sheet, an);
    expect((await linh.patch(`/api/participants/${huy}`, { role: "viewer" })).status).toBe(204);
    expect((await huyUser.post(`/api/sheets/${sheet}/expenses`, { ...base, amount: 1000 })).status).toBe(403);
    expect((await huyUser.patch(`/api/participants/${an}`, { role: "viewer" })).status).toBe(403);

    expect((await linh.delete(`/api/participants/${huy}?access=only`)).status).toBe(204);
    expect((await huyUser.get(`/api/sheets/${sheet}`)).status).toBe(404);
    expect((await json(await huyUser.get("/api/sheets?month=2026-11"))).sheets).toEqual([]);
    const people = (await json(await linh.get(`/api/sheets/${sheet}/participants`))).participants as Json[];
    expect(people.find((p) => p.id === huy)).toMatchObject({ role: null, removed: false, balance: -60000 });

    expect((await mai.post(`/api/sheets/${sheet}/leave`)).status).toBe(204);
    expect((await mai.get(`/api/sheets/${sheet}`)).status).toBe(404);
    expect((await linh.post(`/api/sheets/${sheet}/leave`)).status).toBe(409);
    // Huy can be invited again.
    await join(linh, huyUser, sheet, huy, "viewer");
  });

  it("deleting the sheet removes it for every member", async () => {
    const { linh, huyUser, sheet, huy } = await setup();
    await join(linh, huyUser, sheet, huy);
    expect((await linh.delete(`/api/sheets/${sheet}`)).status).toBe(204);
    expect((await json(await huyUser.get("/api/sheets?month=2026-11"))).sheets).toEqual([]);
  });
});
