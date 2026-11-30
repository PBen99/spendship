import { describe, expect, it } from "vitest";
import { makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type SheetJson = { id: string; members: number };
type ParticipantJson = { id: string; name: string; isOwner: boolean; removed: boolean; expenseCount: number };
type Errors = { errors: Record<string, string> };

async function create(client: Client, participants?: string[]) {
  const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants });
  return res;
}

async function list(client: Client, sheetId: string) {
  const res = await client.get(`/api/sheets/${sheetId}/participants`);
  return ((await res.json()) as { participants: ParticipantJson[] }).participants;
}

describe("participants API", () => {
  it("create with people validates the whole list", async () => {
    const client = await signedIn();
    const dup = await create(client, ["An", "an"]);
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as Errors).errors.participants).toBe(
      "an đã có trong danh sách. Thêm họ hoặc biệt danh để phân biệt.",
    );
    const owner = await create(client, ["linh tran"]);
    expect(owner.status).toBe(400);
    const many = await create(client, Array.from({ length: 20 }, (_, i) => `P${i}`));
    expect(many.status).toBe(400);
    expect(((await many.json()) as Errors).errors.participants).toBe("Một sổ có tối đa 20 thành viên.");
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM sheets").get()).toEqual({ n: 0 });
    expect(client.sqlite.db.prepare("SELECT COUNT(*) AS n FROM participants").get()).toEqual({ n: 0 });

    const ok = await create(client, ["An", "Huy"]);
    expect(ok.status).toBe(201);
    const sheet = ((await ok.json()) as { sheet: SheetJson }).sheet;
    expect(sheet.members).toBe(3);
    const people = await list(client, sheet.id);
    expect(people.map((p) => [p.name, p.isOwner])).toEqual([
      ["Linh Tran", true],
      ["An", false],
      ["Huy", false],
    ]);
    const listed = (await (await client.get("/api/sheets?month=2026-11")).json()) as { sheets: SheetJson[] };
    expect(listed.sheets[0].members).toBe(3);
    const one = (await (await client.get(`/api/sheets/${sheet.id}`)).json()) as { sheet: SheetJson };
    expect(one.sheet.members).toBe(3);
    const patched = (await (await client.patch(`/api/sheets/${sheet.id}`, { name: "T2" })).json()) as { sheet: SheetJson };
    expect(patched.sheet.members).toBe(3);
  });

  it("private sheet has one member", async () => {
    const client = await signedIn();
    const sheet = ((await (await create(client)).json()) as { sheet: SheetJson }).sheet;
    expect(sheet.members).toBe(1);
    expect(await list(client, sheet.id)).toMatchObject([{ name: "Linh Tran", isOwner: true, expenseCount: 0 }]);
  });

  it("add refuses duplicates and the 21st person", async () => {
    const client = await signedIn();
    const sheet = ((await (await create(client)).json()) as { sheet: SheetJson }).sheet;
    const path = `/api/sheets/${sheet.id}/participants`;
    const added = await client.post(path, { name: "Huy" });
    expect(added.status).toBe(201);
    const huy = ((await added.json()) as { participant: ParticipantJson }).participant;
    expect(huy).toMatchObject({ name: "Huy", isOwner: false, removed: false, expenseCount: 0 });
    const dup = await client.post(path, { name: " huy " });
    expect(dup.status).toBe(400);
    expect(((await dup.json()) as Errors).errors.name).toContain("đã có trong danh sách");
    client.sqlite.db.prepare("UPDATE participants SET removed_at = 1 WHERE id = ?").run(huy.id);
    expect((await client.post(path, { name: " huy " })).status).toBe(201);
    for (let i = 0; i < 18; i++) expect((await client.post(path, { name: `P${i}` })).status).toBe(201);
    const over = await client.post(path, { name: "Extra" });
    expect(over.status).toBe(400);
    expect(((await over.json()) as Errors).errors.name).toBe("Một sổ có tối đa 20 thành viên.");
    const people = await list(client, sheet.id);
    expect(people).toHaveLength(21);
    expect(people[0].isOwner).toBe(true);
    expect(people.at(-1)).toMatchObject({ id: huy.id, removed: true });
  });

  it("participants are owner-only", async () => {
    const db = freshDb();
    const owner = await signedIn("owner.one", db);
    const other = await signedIn("other.two", db);
    const sheet = ((await (await create(owner)).json()) as { sheet: SheetJson }).sheet;
    const path = `/api/sheets/${sheet.id}/participants`;
    expect((await other.get(path)).status).toBe(404);
    expect((await other.post(path, { name: "X" })).status).toBe(404);
    const anon = makeClient();
    expect((await anon.get(path)).status).toBe(401);
    expect((await anon.post(path, { name: "X" })).status).toBe(401);
  });

  describe("remove", () => {
    type Json = Record<string, any>;
    const full = { amount: 45000, item: "Lunch", category: "food", spentOn: "2026-11-10", status: "ready" };
    async function setup(client: Client) {
      const sheet = ((await (await create(client, ["An", "Huy"])).json()) as { sheet: SheetJson }).sheet;
      const people = await list(client, sheet.id);
      const by = (name: string) => people.find((p) => p.name === name)!.id;
      return { s: sheet.id, owner: by("Linh Tran"), an: by("An"), huy: by("Huy") };
    }
    async function pay(client: Client, s: string, paidBy: string) {
      const res = await client.post(`/api/sheets/${s}/expenses`, { ...full, paidBy });
      return ((await res.json()) as Json).expense.id as string;
    }
    const row = (client: Client, id: string) => client.sqlite.db.prepare("SELECT * FROM participants WHERE id = ?").get(id);
    const activity = (client: Client, s: string) =>
      (client.sqlite.db.prepare("SELECT activity_at FROM sheets WHERE id = ?").get(s) as { activity_at: number }).activity_at;
    const reset = (client: Client, s: string) => client.sqlite.db.prepare("UPDATE sheets SET activity_at = 0 WHERE id = ?").run(s);

    it("remove without expenses deletes", async () => {
      const client = await signedIn();
      const { s, an } = await setup(client);
      reset(client, s);
      expect((await client.delete(`/api/participants/${an}`)).status).toBe(204);
      expect(row(client, an)).toBeUndefined();
      expect(activity(client, s)).toBeGreaterThan(0);
      expect((await list(client, s)).map((p) => p.name)).toEqual(["Linh Tran", "Huy"]);
    });

    it("remove with keep hides", async () => {
      const client = await signedIn();
      const { s, huy } = await setup(client);
      const id = await pay(client, s, huy);
      reset(client, s);
      expect((await client.delete(`/api/participants/${huy}`)).status).toBe(204);
      expect(activity(client, s)).toBeGreaterThan(0);
      expect((await list(client, s)).find((p) => p.id === huy)).toMatchObject({ removed: true, expenseCount: 1 });
      const e = ((await (await client.get(`/api/expenses/${id}`)).json()) as Json).expense;
      expect(e.paidBy).toBe(huy);
      const sheet = ((await (await client.get(`/api/sheets/${s}`)).json()) as { sheet: SheetJson }).sheet;
      expect(sheet.members).toBe(2);
    });

    it("remove with move validates the target", async () => {
      const db = freshDb();
      const client = await signedIn("linh.tran", db);
      const other = await signedIn("other.two", db);
      const { s, owner, an, huy } = await setup(client);
      const theirs = await setup(other);
      const ids = [await pay(client, s, huy), await pay(client, s, huy)];
      const kept = await pay(client, s, an);
      const gone = (await setup(client)).an;
      client.sqlite.db.prepare("UPDATE participants SET removed_at = 1 WHERE id = ?").run(gone);
      for (const moveTo of [huy, gone, theirs.an, "nope"]) {
        const res = await client.delete(`/api/participants/${huy}?moveTo=${moveTo}`);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ errors: { moveTo: "Chọn người trả." } });
      }
      const ownerRes = await client.delete(`/api/participants/${owner}`);
      expect(ownerRes.status).toBe(409);
      expect(await ownerRes.json()).toEqual({ error: "owner" });
      expect((await client.delete(`/api/participants/${owner}?moveTo=${an}`)).status).toBe(409);
      expect(row(client, huy)).toBeTruthy();

      reset(client, s);
      expect((await client.delete(`/api/participants/${huy}?moveTo=${an}`)).status).toBe(204);
      expect(row(client, huy)).toBeUndefined();
      expect(activity(client, s)).toBeGreaterThan(0);
      for (const id of ids) {
        const e = ((await (await client.get(`/api/expenses/${id}`)).json()) as Json).expense;
        expect(e.paidBy).toBe(an);
        expect(e.history[0]).toMatchObject({ kind: "edited", detail: "payer,split" });
      }
      const k = ((await (await client.get(`/api/expenses/${kept}`)).json()) as Json).expense;
      // Paid by An but split with Huy: only the split changes.
      expect(k.history.map((h: Json) => [h.kind, h.detail])).toEqual([["edited", "split"], ["created_ready", null]]);
      expect((await list(client, s)).find((p) => p.id === an)).toMatchObject({ expenseCount: 3 });
    });

    it("remove with move to the owner", async () => {
      const client = await signedIn();
      const { s, owner, an } = await setup(client);
      const ids = [await pay(client, s, an), await pay(client, s, an)];
      expect((await client.delete(`/api/participants/${an}?moveTo=${owner}`)).status).toBe(204);
      expect(row(client, an)).toBeUndefined();
      for (const id of ids) {
        const e = ((await (await client.get(`/api/expenses/${id}`)).json()) as Json).expense;
        expect(e.paidBy).toBe(owner);
        expect(e.history.filter((h: Json) => h.kind === "edited" && h.detail === "payer,split")).toHaveLength(1);
      }
      expect((await list(client, s)).find((p) => p.id === owner)).toMatchObject({ expenseCount: 2 });
    });

    it("move merges parts", async () => {
      const client = await signedIn();
      const { s, owner, an, huy } = await setup(client);
      const res = await client.post(`/api/sheets/${s}/expenses`, {
        ...full,
        amount: 90000,
        status: "ready",
        split: { method: "equal", participants: [owner, an, huy] },
      });
      const id = ((await res.json()) as Json).expense.id as string;
      expect((await client.delete(`/api/participants/${huy}?moveTo=${an}`)).status).toBe(204);
      const e = ((await (await client.get(`/api/expenses/${id}`)).json()) as Json).expense;
      expect(e.split.method).toBe("exact");
      expect(e.balanced).toBe(true);
      expect(e.split.shares.map((x: Json) => [x.name, x.amount])).toEqual([
        ["Linh Tran", 30000],
        ["An", 60000],
      ]);
      expect(e.history.filter((h: Json) => h.kind === "edited").map((h: Json) => h.detail)).toEqual(["split"]);
      expect(row(client, huy)).toBeUndefined();
    });

    it("expenseCount counts shares", async () => {
      const client = await signedIn();
      const { s, owner, an } = await setup(client);
      await client.post(`/api/sheets/${s}/expenses`, {
        ...full,
        status: "ready",
        split: { method: "equal", participants: [owner, an] },
      });
      expect((await list(client, s)).find((p) => p.id === an)).toMatchObject({ expenseCount: 1 });
      expect((await client.delete(`/api/participants/${an}`)).status).toBe(204);
      expect(row(client, an)).toMatchObject({ removed_at: expect.any(Number) });
    });

    it("an expense on a sheet without an owner participant recreates it", async () => {
      const client = await signedIn();
      const sheet = ((await (await create(client)).json()) as { sheet: SheetJson }).sheet;
      client.sqlite.db.prepare("DELETE FROM participants WHERE sheet_id = ?").run(sheet.id);
      const res = await client.post(`/api/sheets/${sheet.id}/expenses`, full);
      expect(res.status).toBe(201);
      const e = ((await res.json()) as Json).expense;
      const people = await list(client, sheet.id);
      expect(people).toMatchObject([{ name: "Linh Tran", isOwner: true, expenseCount: 1 }]);
      expect(e.paidBy).toBe(people[0].id);
      const read = ((await (await client.get(`/api/sheets/${sheet.id}`)).json()) as { sheet: SheetJson }).sheet;
      expect(read.members).toBeGreaterThanOrEqual(1);
    });

    it("other users get 404", async () => {
      const db = freshDb();
      const client = await signedIn("linh.tran", db);
      const other = await signedIn("other.two", db);
      const { an, huy } = await setup(client);
      expect((await other.delete(`/api/participants/${an}`)).status).toBe(404);
      expect((await other.delete(`/api/participants/${huy}?moveTo=${an}`)).status).toBe(404);
      expect((await client.delete("/api/participants/nope")).status).toBe(404);
      expect(row(client, an)).toBeTruthy();
      expect((await makeClient().delete(`/api/participants/${an}`)).status).toBe(401);
    });
  });
});

