import { describe, expect, it } from "vitest";
import { insertExpense, insertPayment, makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type SheetJson = { id: string; name: string; currency: string; activityAt: number; totals: Record<string, number> };

async function create(client: Client, name = "Groceries", currency = "VND") {
  const res = await client.post("/api/sheets", { name, currency });
  return { res, sheet: ((await res.json()) as { sheet: SheetJson }).sheet };
}

describe("sheets API", () => {
  it("creates and lists a sheet", async () => {
    const client = await signedIn();
    const { res, sheet } = await create(client);
    expect(res.status).toBe(201);
    expect(sheet).toMatchObject({ name: "Groceries", currency: "VND", totals: {} });
    const list = await client.get("/api/sheets?month=2026-11");
    expect(list.status).toBe(200);
    const body = (await list.json()) as { sheets: SheetJson[] };
    expect(body.sheets).toHaveLength(1);
    expect(body.sheets[0]).toMatchObject({ id: sheet.id, totals: {} });
  });

  it("validates name and currency", async () => {
    const client = await signedIn();
    const empty = await client.post("/api/sheets", { name: "", currency: "VND" });
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { errors: Record<string, string> }).errors.name).toBe("Nhập tên sổ.");
    const long = await client.post("/api/sheets", { name: "a".repeat(51), currency: "VND" });
    expect(((await long.json()) as { errors: Record<string, string> }).errors.name).toBe("Tối đa 50 ký tự.");
    const cur = await client.post("/api/sheets", { name: "Ok", currency: "GBP" });
    expect(cur.status).toBe(400);
    expect(((await cur.json()) as { errors: Record<string, string> }).errors.currency).toBe("Chỉ hỗ trợ VND.");
  });

  it("requires a session", async () => {
    const client = makeClient();
    for (const res of [
      await client.get("/api/sheets?month=2026-11"),
      await client.post("/api/sheets", { name: "A", currency: "VND" }),
      await client.get("/api/sheets/x"),
      await client.patch("/api/sheets/x", { name: "A" }),
    ]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthenticated" });
    }
  });

  it("other users get 404", async () => {
    const db = freshDb();
    const owner = await signedIn("owner.one", db);
    const other = await signedIn("other.two", db);
    const { sheet } = await create(owner);
    const get = await other.get(`/api/sheets/${sheet.id}?month=2026-11`);
    expect(get.status).toBe(404);
    expect(await get.json()).toEqual({ error: "not_found" });
    expect((await other.patch(`/api/sheets/${sheet.id}`, { name: "Mine" })).status).toBe(404);
    expect((await owner.get(`/api/sheets/${sheet.id}?month=2026-11`)).status).toBe(200);
    expect(((await (await other.get("/api/sheets?month=2026-11")).json()) as { sheets: unknown[] }).sheets).toEqual([]);
  });

  it("orders by activity", async () => {
    const client = await signedIn();
    const older = (await create(client, "Older")).sheet;
    await new Promise((r) => setTimeout(r, 5));
    const newer = (await create(client, "Newer")).sheet;
    const ids = async () =>
      ((await (await client.get("/api/sheets?month=2026-11")).json()) as { sheets: SheetJson[] }).sheets.map((s) => s.id);
    expect(await ids()).toEqual([newer.id, older.id]);
    await new Promise((r) => setTimeout(r, 5));
    const res = await client.patch(`/api/sheets/${older.id}`, { name: "Older!" });
    expect(res.status).toBe(200);
    expect(await ids()).toEqual([older.id, newer.id]);
  });

  it("rejects a missing or invalid month", async () => {
    const client = await signedIn();
    const { sheet } = await create(client);
    for (const path of ["/api/sheets", "/api/sheets?month=2026-13", `/api/sheets/${sheet.id}?month=x`]) {
      const res = await client.get(path);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_month" });
    }
  });

  it("reads one sheet without a month, with empty totals", async () => {
    const client = await signedIn();
    const { sheet } = await create(client);
    insertExpense(client, sheet.id, { status: "ready", amount: 100, spentOn: "2026-11-15" });
    const res = await client.get(`/api/sheets/${sheet.id}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sheet: SheetJson };
    expect(body.sheet.id).toBe(sheet.id);
    expect(body.sheet.totals).toEqual({});
  });

  it("month totals use spent_on boundaries", async () => {
    const client = await signedIn();
    const { sheet } = await create(client);
    insertExpense(client, sheet.id, { status: "ready", amount: 100, spentOn: "2026-10-31" });
    insertExpense(client, sheet.id, { status: "ready", amount: 200, spentOn: "2026-11-01" });
    insertExpense(client, sheet.id, { status: "ready", amount: 400, spentOn: "2026-11-30" });
    insertExpense(client, sheet.id, { status: "ready", amount: 800, spentOn: "2026-12-01" });
    insertExpense(client, sheet.id, { status: "draft", amount: 1600, spentOn: "2026-11-15" });
    const list = (await (await client.get("/api/sheets?month=2026-11")).json()) as { sheets: SheetJson[] };
    expect(list.sheets[0].totals).toEqual({ VND: 600 });
    const one = (await (await client.get(`/api/sheets/${sheet.id}?month=2026-11`)).json()) as { sheet: SheetJson };
    expect(one.sheet.totals).toEqual({ VND: 600 });
    const patched = (await (await client.patch(`/api/sheets/${sheet.id}?month=2026-12`, { name: "X" })).json()) as { sheet: SheetJson };
    expect(patched.sheet.totals).toEqual({ VND: 800 });
    const bare = (await (await client.patch(`/api/sheets/${sheet.id}`, { name: "Y" })).json()) as { sheet: SheetJson };
    expect(bare.sheet.totals).toEqual({});
  });

  it("refuses any other currency and defaults to VND", async () => {
    const client = await signedIn();
    const eur = await client.post("/api/sheets", { name: "Trip", currency: "EUR" });
    expect(eur.status).toBe(400);
    expect(await eur.json()).toEqual({ errors: { currency: "Chỉ hỗ trợ VND." } });
    const none = await client.post("/api/sheets", { name: "Trip" });
    expect(none.status).toBe(201);
    expect(((await none.json()) as { sheet: SheetJson }).sheet.currency).toBe("VND");
    const { sheet } = await create(client);
    const res = await client.patch(`/api/sheets/${sheet.id}`, { currency: "EUR" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ errors: { currency: "Chỉ hỗ trợ VND." } });
    const same = await client.patch(`/api/sheets/${sheet.id}`, { currency: "VND" });
    expect(same.status).toBe(200);
  });

  it("patch validates only the fields present", async () => {
    const client = await signedIn();
    const { sheet } = await create(client);
    const bad = await client.patch(`/api/sheets/${sheet.id}`, { currency: "GBP" });
    expect(bad.status).toBe(400);
    expect(Object.keys(((await bad.json()) as { errors: object }).errors)).toEqual(["currency"]);
    const ok = (await (await client.patch(`/api/sheets/${sheet.id}`, { name: "  Trimmed  " })).json()) as { sheet: SheetJson };
    expect(ok.sheet).toMatchObject({ name: "Trimmed", currency: "VND" });
  });

  describe("summary", () => {
    type SummaryJson = {
      month: { totals: Record<string, number>; counts: Record<string, number> };
      previous: { totals: Record<string, number>; counts: Record<string, number> };
    };
    const summary = async (client: Client, month = "2026-11") =>
      (await client.get(`/api/summary?month=${month}`)).json() as Promise<SummaryJson>;

    it("summary counts ready only across sheets", async () => {
      const client = await signedIn();
      const vnd = (await create(client, "Groceries")).sheet;
      const trip = (await create(client, "Trip")).sheet;
      insertExpense(client, vnd.id, { status: "ready", amount: 100, spentOn: "2026-11-02" });
      insertExpense(client, vnd.id, { status: "draft", amount: 500, spentOn: "2026-11-03" });
      insertExpense(client, vnd.id, { status: "void", amount: 700, spentOn: "2026-11-04" });
      insertExpense(client, trip.id, { status: "ready", amount: 1250, spentOn: "2026-11-05" });
      const body = await summary(client);
      expect(body.month.totals).toEqual({ VND: 1350 });
      expect(body.month.counts).toEqual({ VND: 2 });
    });

    it("summary includes the previous month", async () => {
      const client = await signedIn();
      const { sheet } = await create(client);
      insertExpense(client, sheet.id, { status: "ready", amount: 300, spentOn: "2026-10-15" });
      insertExpense(client, sheet.id, { status: "ready", amount: 900, spentOn: "2026-11-15" });
      const body = await summary(client, "2026-11");
      expect(body.previous).toEqual({ totals: { VND: 300 }, counts: { VND: 1 } });
      expect(body.month.totals).toEqual({ VND: 900 });
      const body2 = await summary(client, "2027-01");
      expect(body2.previous).toEqual({ totals: {}, counts: {} });
    });

    it("summary ignores other users", async () => {
      const db = freshDb();
      const owner = await signedIn("owner.one", db);
      const other = await signedIn("other.two", db);
      const { sheet } = await create(owner);
      insertExpense(owner, sheet.id, { status: "ready", amount: 400, spentOn: "2026-11-10" });
      expect(await summary(other)).toEqual({
        month: { totals: {}, counts: {} },
        previous: { totals: {}, counts: {} },
        unsettledSheets: [],
      });
      expect((await summary(owner)).month.totals).toEqual({ VND: 400 });
    });

    it("summary requires a session", async () => {
      const res = await makeClient().get("/api/summary?month=2026-11");
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthenticated" });
    });

    it("summary bad month is 400", async () => {
      const client = await signedIn();
      for (const path of ["/api/summary", "/api/summary?month=2026-13", "/api/summary?month=x"]) {
        const res = await client.get(path);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "bad_month" });
      }
    });
  });

  it("summary counts your part, sheet totals stay whole", async () => {
    const client = await signedIn();
    const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
    const shared = ((await res.json()) as { sheet: SheetJson }).sheet.id;
    const [owner, an, huy] = (
      (await (await client.get(`/api/sheets/${shared}/participants`)).json()) as { participants: { id: string }[] }
    ).participants.map((p) => p.id);
    const body = { item: "x", category: "food", spentOn: "2026-11-10", status: "ready" };
    await client.post(`/api/sheets/${shared}/expenses`, { ...body, amount: 90000, split: { method: "equal", participants: [owner, an, huy] } });
    await client.post(`/api/sheets/${shared}/expenses`, { ...body, amount: 50000, split: { method: "equal", participants: [an, huy] } });
    const { sheet: mine } = await create(client, "Mine");
    insertExpense(client, mine.id, { status: "ready", amount: 20000 });

    const summary = (await (await client.get("/api/summary?month=2026-11")).json()) as {
      month: { totals: Record<string, number>; counts: Record<string, number> };
    };
    expect(summary.month.totals.VND).toBe(50000);
    expect(summary.month.counts.VND).toBe(2);
    const list = ((await (await client.get("/api/sheets?month=2026-11")).json()) as { sheets: SheetJson[] }).sheets;
    expect(list.find((s) => s.id === shared)!.totals.VND).toBe(140000);
  });

  describe("delete (spec 015)", () => {
    const equal = (...participants: string[]) => ({ method: "equal", participants });
    async function sharedSheet(client: Client) {
      const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
      const sheet = ((await res.json()) as { sheet: { id: string } }).sheet.id;
      const list = (await (await client.get(`/api/sheets/${sheet}/participants`)).json()) as { participants: { id: string }[] };
      const [owner, an, huy] = list.participants.map((p) => p.id) as [string, string, string];
      return { sheet, owner, an, huy };
    }
    const TABLES = ["expenses", "expense_events", "expense_shares", "participants", "payments"] as const;
    const WHERE: Record<(typeof TABLES)[number], string> = {
      expenses: "sheet_id = ?",
      expense_events: "expense_id IN (SELECT id FROM expenses WHERE sheet_id = ?)",
      expense_shares: "expense_id IN (SELECT id FROM expenses WHERE sheet_id = ?)",
      participants: "sheet_id = ?",
      payments: "sheet_id = ?",
    };
    function rows(client: Client, sheet: string): Record<string, number> {
      const out: Record<string, number> = {
        sheets: (client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM sheets WHERE id = ?").get(sheet) as { n: number }).n,
      };
      for (const t of TABLES) {
        out[t] = (client.sqlite.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${WHERE[t]}`).get(sheet) as { n: number }).n;
      }
      return out;
    }

    /** A shared sheet with a ready, a draft and a void expense, and a payment. */
    async function fullSheet(client: Client): Promise<string> {
      const { sheet, owner, an, huy } = await sharedSheet(client);
      const add = (b: Record<string, unknown>) =>
        client.post(`/api/sheets/${sheet}/expenses`, {
          item: "Vé",
          category: "food",
          spentOn: "2026-11-10",
          amount: 90000,
          paidBy: owner,
          split: equal(owner, an, huy),
          ...b,
        });
      expect((await add({ status: "ready" })).status).toBe(201);
      expect((await add({ status: "draft" })).status).toBe(201);
      const v = (await (await add({ status: "ready" })).json()) as { expense: { id: string } };
      expect((await client.post(`/api/expenses/${v.expense.id}/status`, { to: "void" })).status).toBe(200);
      insertPayment(client, sheet, { from: huy, to: owner, amount: 30000 });
      return sheet;
    }

    it("deletes the sheet and everything in it, and nothing else", async () => {
      const client = await signedIn();
      const doomed = await fullSheet(client);
      const kept = await fullSheet(client);
      const keptBefore = rows(client, kept);
      expect(rows(client, doomed)).toMatchObject({ sheets: 1, payments: 1, participants: 3 });
      expect(rows(client, doomed).expense_shares).toBeGreaterThan(0);

      const res = await client.delete(`/api/sheets/${doomed}`);
      expect(res.status).toBe(204);
      expect(rows(client, doomed)).toEqual({
        sheets: 0,
        expenses: 0,
        expense_events: 0,
        expense_shares: 0,
        participants: 0,
        payments: 0,
      });
      expect(rows(client, kept)).toEqual(keptBefore);

      const list = ((await (await client.get("/api/sheets?month=2026-11")).json()) as { sheets: SheetJson[] }).sheets;
      expect(list.map((s) => s.id)).toEqual([kept]);
      const summary = (await (await client.get("/api/summary?month=2026-11")).json()) as {
        month: { counts: Record<string, number> };
      };
      expect(summary.month.counts.VND).toBe(1);
      expect((await client.get(`/api/sheets/${doomed}`)).status).toBe(404);
      expect((await client.delete(`/api/sheets/${doomed}`)).status).toBe(404);
    });

    it("only the owner can delete", async () => {
      const db = freshDb();
      const owner = await signedIn("owner.one", db);
      const other = await signedIn("other.two", db);
      const { sheet } = await create(owner);
      const res = await other.delete(`/api/sheets/${sheet.id}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
      expect((await other.delete("/api/sheets/nope")).status).toBe(404);
      expect((await makeClient({}, undefined, db).delete(`/api/sheets/${sheet.id}`)).status).toBe(401);
      expect((await owner.get(`/api/sheets/${sheet.id}`)).status).toBe(200);
    });
  });
});
