import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduled } from "../src/index";
import { equal, makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";
import { trip } from "./links.test";

type Json = Record<string, any>;
const json = async (res: Response) => (await res.json()) as Json;
const rule = { item: "Tiền nhà", category: "home", frequency: "monthly", startOn: "2026-12-10" };

/** 10:00 on 9/12/2026 in Vietnam. */
const NOW = Date.parse("2026-12-09T03:00:00Z");
/** A time in Vietnam (UTC+7) on a day, as epoch ms. */
const vn = (day: string, time = "08:00") => Date.parse(`${day}T${time}:00+07:00`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Linh's trip with An and Huy; Huy has joined as an editor. */
async function setup() {
  const db = freshDb();
  const linh = await signedIn("linh.tran", db);
  const ids = await trip(linh);
  const huyUser = await signedIn("huy.le", db);
  const inv = await json(await linh.post(`/api/sheets/${ids.sheet}/participants/${ids.huy}/invite`, { role: "editor" }));
  expect((await huyUser.post(`/api/invites/${inv.invite.token}/claim`, { participantId: ids.huy })).status).toBe(200);
  await linh.post("/api/notifications/read", { all: true });
  return { db, linh, huyUser, ...ids };
}

/** A Cron Trigger run at `time` (Vietnam) on `day`. */
async function run(client: Client, day: string, time = "08:00") {
  const waiting: Promise<unknown>[] = [];
  await scheduled({ scheduledTime: vn(day, time) }, client.env, { waitUntil: (p) => void waiting.push(p) });
  await Promise.all(waiting);
}

const recurringOf = (c: Client, sheet: string) =>
  c.sqlite.db.prepare("SELECT * FROM expenses WHERE sheet_id = ? AND recurring_rule_id IS NOT NULL ORDER BY spent_on").all(sheet) as Json[];
const noticesOf = async (c: Client) => (await json(await c.get("/api/notifications"))).items as Json[];

describe("recurring rules API (spec 020)", () => {
  it("answers 404 to everyone but the owner", async () => {
    const { linh, huyUser, sheet, db } = await setup();
    const created = await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 6000000 });
    expect(created.status).toBe(201);
    const id = (await json(created)).rule.id;
    const mai = await signedIn("mai.vo", db);
    for (const c of [huyUser, mai]) {
      expect((await c.get(`/api/sheets/${sheet}/recurring`)).status).toBe(404);
      expect((await c.post(`/api/sheets/${sheet}/recurring`, rule)).status).toBe(404);
      expect((await c.get(`/api/recurring/${id}`)).status).toBe(404);
      expect((await c.patch(`/api/recurring/${id}`, { paused: true })).status).toBe(404);
      expect((await c.delete(`/api/recurring/${id}`)).status).toBe(404);
    }
    expect((await makeClient({}, undefined, db).get(`/api/sheets/${sheet}/recurring`)).status).toBe(401);
  });

  it("stores the payer and an equal split by default, and lists by next date", async () => {
    const { linh, sheet, owner, an, huy } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, item: "Internet", startOn: "2026-12-20", amount: 300000 });
    const res = await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 6000000, paidBy: an }));
    expect(res.rule).toMatchObject({
      item: "Tiền nhà", amount: 6000000, paidBy: an, nextOn: "2026-12-10", paused: false, ended: false,
      split: { method: "equal", participants: [owner, an, huy] },
    });
    const list = (await json(await linh.get(`/api/sheets/${sheet}/recurring`))).rules as Json[];
    expect(list.map((r) => r.item)).toEqual(["Tiền nhà", "Internet"]);
  });

  it("refuses bad fields, a past start, an exact split without amount and an unbalanced one", async () => {
    const { linh, sheet, owner, an } = await setup();
    const bad = await json(await linh.post(`/api/sheets/${sheet}/recurring`, { startOn: "2026-12-08" }));
    expect(Object.keys(bad.errors).sort()).toEqual(["category", "frequency", "item", "startOn"]);
    const exact = { method: "exact", shares: [{ participantId: owner, amount: 100 }, { participantId: an, amount: 100 }] };
    expect((await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, split: exact }))).errors).toEqual({
      split: "Khoản chưa có số tiền chỉ chia đều được.",
    });
    expect((await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 300, split: exact }))).errors).toEqual({
      split: "Các phần phải bằng tổng.",
    });
    expect((await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 200, split: exact })).status).toBe(201);
  });

  it("stores no split on a private sheet", async () => {
    const linh = await signedIn();
    const sheet = (await json(await linh.post("/api/sheets", { name: "Riêng", currency: "VND" }))).sheet.id;
    const res = await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 6000000 }));
    expect(res.rule.split).toBeNull();
    await run(linh, "2026-12-10");
    const [e] = recurringOf(linh, sheet);
    expect(e).toMatchObject({ status: "ready", amount: 6000000, spent_on: "2026-12-10" });
    const shares = linh.sqlite.db.prepare("SELECT amount FROM expense_shares WHERE expense_id = ?").all(e!.id);
    expect(shares).toEqual([{ amount: 6000000 }]);
    // Nobody else in the sheet: only the owner's own notification.
    expect((await noticesOf(linh)).map((n) => n.kind)).toEqual(["recurring"]);
  });
});

describe("the daily run (spec 020)", () => {
  it("adds a Ready expense on the due date and tells the owner and the people with a part", async () => {
    const { linh, huyUser, sheet, owner, an, huy } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 6000000, split: equal(owner, huy) });
    await run(linh, "2026-12-09");
    expect(recurringOf(linh, sheet)).toEqual([]);

    await run(linh, "2026-12-10");
    const [e] = recurringOf(linh, sheet);
    expect(e).toMatchObject({ status: "ready", amount: 6000000, item: "Tiền nhà", category: "home", spent_on: "2026-12-10", paid_by: owner });
    const detail = await json(await linh.get(`/api/expenses/${e!.id}`));
    expect(detail.expense).toMatchObject({ recurring: true, balanced: true, createdBy: { isMe: true } });
    expect(detail.expense.history.map((h: Json) => h.kind)).toEqual(["created_recurring"]);
    const shares = linh.sqlite.db.prepare("SELECT participant_id, amount FROM expense_shares WHERE expense_id = ? ORDER BY participant_id = ? DESC").all(e!.id, owner);
    expect(shares).toEqual([{ participant_id: owner, amount: 3000000 }, { participant_id: huy, amount: 3000000 }]);

    const mine = await noticesOf(linh);
    expect(mine[0]).toMatchObject({ kind: "recurring", targetId: e!.id, title: "Đã thêm Tiền nhà định kỳ", sub: "6.000.000 ₫ · Trip" });
    const huys = await noticesOf(huyUser);
    expect(huys[0]).toMatchObject({ kind: "expense", title: "Linh Tran đã thêm Tiền nhà", sub: "Phần của bạn 3.000.000 ₫ · Trip" });
    expect(an).toBeTruthy();
    expect((await json(await linh.get(`/api/recurring/${(await json(await linh.get(`/api/sheets/${sheet}/recurring`))).rules[0].id}`))).rule.nextOn).toBe("2027-01-10");
  });

  it("adds a Draft without amount that only the owner sees, and fills in to an equal split", async () => {
    const { linh, huyUser, sheet, owner, huy } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, item: "Tiền điện", split: equal(owner, huy) });
    await run(linh, "2026-12-10");
    const [e] = recurringOf(linh, sheet);
    expect(e).toMatchObject({ status: "draft", amount: null, created_by: linh.sqlite.db.prepare("SELECT owner_id FROM sheets WHERE id = ?").get(sheet)!.owner_id });
    const notice = (await noticesOf(linh))[0]!;
    expect(notice).toMatchObject({ kind: "recurring_due", targetId: e!.id, title: "Đến hạn Tiền điện: hãy điền số tiền", sub: "Khoản nháp · Trip" });
    expect(await noticesOf(huyUser)).toEqual([]);
    expect((await huyUser.get(`/api/expenses/${e!.id}`)).status).toBe(404);

    const filled = await linh.patch(`/api/expenses/${e!.id}`, {
      amount: 500001, currency: "VND", item: "Tiền điện", category: "home", spentOn: "2026-12-10", status: "ready",
    });
    expect(filled.status).toBe(200);
    const shares = linh.sqlite.db.prepare("SELECT participant_id, amount FROM expense_shares WHERE expense_id = ? ORDER BY amount DESC").all(e!.id);
    expect(shares).toEqual([{ participant_id: owner, amount: 250001 }, { participant_id: huy, amount: 250000 }]);
    expect((await noticesOf(huyUser))[0]).toMatchObject({ kind: "expense", title: "Linh Tran đã thêm Tiền điện" });
  });

  it("never adds a date twice and catches up missed days with one notification", async () => {
    const { linh, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, item: "Gửi xe", frequency: "daily", startOn: "2026-12-09", atTime: "12:00", amount: 5000 });
    await run(linh, "2026-12-09", "12:00");
    await run(linh, "2026-12-09", "12:05");
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-09"]);
    await run(linh, "2026-12-12", "12:00");
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
    expect((await noticesOf(linh)).filter((n) => n.kind === "recurring")).toHaveLength(2);
  });

  it("uses the Vietnam day: a run at 00:30 in Vietnam is already the next day", async () => {
    const { linh, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, startOn: "2026-12-10", atTime: "00:15", amount: 5000 });
    const waiting: Promise<unknown>[] = [];
    await scheduled({ scheduledTime: Date.parse("2026-12-09T17:30:00Z") }, linh.env, { waitUntil: (p) => void waiting.push(p) });
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-10"]);
  });

  it("adds a date only once its time has come (spec 021)", async () => {
    const { linh, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, startOn: "2026-12-10", atTime: "19:30", amount: 5000 });
    await run(linh, "2026-12-10", "19:25");
    expect(recurringOf(linh, sheet)).toEqual([]);
    await run(linh, "2026-12-10", "19:30");
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-10"]);
    const listed = (await json(await linh.get(`/api/sheets/${sheet}/recurring`))).rules;
    expect(listed[0]).toMatchObject({ atTime: "19:30", nextOn: "2027-01-10" });
  });

  it("repeats weekly on the start's day of the week (spec 021)", async () => {
    const { linh, sheet } = await setup();
    await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, frequency: "weekly", amount: 5000 });
    await run(linh, "2026-12-26");
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-10", "2026-12-17", "2026-12-24"]);
  });

  it("refuses a start before now, and the default time is 08:00 (spec 021)", async () => {
    const { linh, sheet } = await setup();
    const past = await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, startOn: "2026-12-09", atTime: "09:59" }));
    expect(past.errors).toEqual({ atTime: "Giờ này đã qua. Chọn giờ muộn hơn." });
    const bad = await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, atTime: "25:00" }));
    expect(bad.errors).toEqual({ atTime: "Nhập giờ hợp lệ." });
    expect((await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, startOn: "2026-12-09", atTime: "10:00" })).status).toBe(201);
    expect((await json(await linh.post(`/api/sheets/${sheet}/recurring`, rule))).rule.atTime).toBe("08:00");
  });

  it("stops at the end date and shows the rule as ended", async () => {
    const { linh, sheet } = await setup();
    const id = (await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, frequency: "daily", amount: 5000, endOn: "2026-12-11" }))).rule.id;
    await run(linh, "2026-12-14");
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-10", "2026-12-11"]);
    expect((await json(await linh.get(`/api/recurring/${id}`))).rule).toMatchObject({ ended: true });
  });
});

describe("pause, edit and delete (spec 020)", () => {
  it("pauses and resumes without adding the paused dates", async () => {
    const { linh, sheet } = await setup();
    const id = (await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, frequency: "daily", amount: 5000 }))).rule.id;
    expect((await json(await linh.patch(`/api/recurring/${id}`, { paused: true }))).rule).toMatchObject({ paused: true, pauseReason: "manual" });
    await run(linh, "2026-12-12");
    expect(recurringOf(linh, sheet)).toEqual([]);
    vi.setSystemTime(Date.parse("2026-12-13T03:00:00Z"));
    expect((await json(await linh.patch(`/api/recurring/${id}`, { paused: false }))).rule).toMatchObject({ paused: false, nextOn: "2026-12-14" });
    await run(linh, "2026-12-14");
    expect(recurringOf(linh, sheet).map((e) => e.spent_on)).toEqual(["2026-12-14"]);
  });

  it("pauses when a person in the rule is removed, and resumes only once fixed", async () => {
    const { linh, sheet, owner, an, huy } = await setup();
    const id = (await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, amount: 6000, split: equal(owner, an) }))).rule.id;
    const other = (await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, item: "Nước", amount: 6000, split: equal(owner, huy) }))).rule.id;
    expect((await linh.delete(`/api/participants/${an}`)).status).toBe(204);
    expect((await json(await linh.get(`/api/recurring/${id}`))).rule).toMatchObject({ paused: true, pauseReason: "member_removed" });
    expect((await json(await linh.get(`/api/recurring/${other}`))).rule.paused).toBe(false);
    expect((await noticesOf(linh))[0]).toMatchObject({
      kind: "recurring_paused", targetId: id, title: "Đã tạm dừng Tiền nhà định kỳ", sub: "An không còn trong sổ · Trip",
    });

    const refused = await linh.patch(`/api/recurring/${id}`, { paused: false });
    expect(refused.status).toBe(409);
    expect((await json(refused)).errors.form).toBe("Hãy sửa người trả và cách chia trước khi tiếp tục.");
    expect((await linh.patch(`/api/recurring/${id}`, { ...rule, amount: 6000, split: equal(owner, huy) })).status).toBe(200);
    expect((await json(await linh.patch(`/api/recurring/${id}`, { paused: false }))).rule.paused).toBe(false);
  });

  it("applies edits to later dates and keeps created expenses when deleted", async () => {
    const { linh, sheet } = await setup();
    const id = (await json(await linh.post(`/api/sheets/${sheet}/recurring`, { ...rule, frequency: "daily", amount: 5000 }))).rule.id;
    await run(linh, "2026-12-10");
    vi.setSystemTime(Date.parse("2026-12-10T03:00:00Z"));
    const edited = await json(await linh.patch(`/api/recurring/${id}`, { ...rule, frequency: "daily", amount: 7000 }));
    expect(edited.rule).toMatchObject({ amount: 7000, nextOn: "2026-12-11" });
    await run(linh, "2026-12-11");
    expect(recurringOf(linh, sheet).map((e) => e.amount)).toEqual([5000, 7000]);

    // A new time starts from the next moment ahead (spec 021); it is 10:00 on 11/12 now.
    vi.setSystemTime(vn("2026-12-11", "10:00"));
    const daily = { ...rule, frequency: "daily", amount: 7000 };
    expect((await json(await linh.patch(`/api/recurring/${id}`, { ...daily, atTime: "09:00" }))).rule.nextOn).toBe("2026-12-12");
    expect((await json(await linh.patch(`/api/recurring/${id}`, { ...daily, atTime: "20:00" }))).rule.nextOn).toBe("2026-12-11");

    expect((await linh.delete(`/api/recurring/${id}`)).status).toBe(204);
    const left = linh.sqlite.db.prepare("SELECT recurring_rule_id FROM expenses WHERE item = 'Tiền nhà'").all();
    expect(left).toEqual([{ recurring_rule_id: null }, { recurring_rule_id: null }]);
  });
});
