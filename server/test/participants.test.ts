import { describe, expect, it } from "vitest";
import { makeClient, signedIn, type Client } from "./client";
import { freshDb } from "./d1-sqlite";

type SheetJson = { id: string; members: number };
type ParticipantJson = { id: string; name: string; isOwner: boolean; removed: boolean; paidCount: number };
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
    expect(await list(client, sheet.id)).toMatchObject([{ name: "Linh Tran", isOwner: true, paidCount: 0 }]);
  });

  it("add refuses duplicates and the 21st person", async () => {
    const client = await signedIn();
    const sheet = ((await (await create(client)).json()) as { sheet: SheetJson }).sheet;
    const path = `/api/sheets/${sheet.id}/participants`;
    const added = await client.post(path, { name: "Huy" });
    expect(added.status).toBe(201);
    const huy = ((await added.json()) as { participant: ParticipantJson }).participant;
    expect(huy).toMatchObject({ name: "Huy", isOwner: false, removed: false, paidCount: 0 });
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
});
