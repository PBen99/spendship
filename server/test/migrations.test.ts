import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dbUpTo } from "./d1-sqlite";

describe("0003_participants", () => {
  it("backfills owners and payers", () => {
    const { sqlite } = dbUpTo("0002_sheets.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES
      ('s1', 'u1', 'A', 'VND', 1, 1), ('s2', 'u1', 'B', 'VND', 2, 2)`);
    db.exec(`INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, spent_on, created_at, updated_at) VALUES
      ('e1', 's1', 'u1', 'ready', 100, 'VND', '2026-11-01', 1, 1),
      ('e2', 's1', 'u1', 'draft', NULL, 'VND', '2026-11-01', 1, 1),
      ('e3', 's2', 'u1', 'ready', 200, 'VND', '2026-11-02', 1, 1)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0003_participants.sql"), "utf8"));

    for (const sheetId of ["s1", "s2"]) {
      const rows = db.prepare("SELECT * FROM participants WHERE sheet_id = ?").all(sheetId) as any[];
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: "u1", name: "Linh Tran", removed_at: null });
    }
    const expenses = db
      .prepare("SELECT e.id, e.paid_by, p.sheet_id AS psheet, p.user_id FROM expenses e LEFT JOIN participants p ON p.id = e.paid_by")
      .all() as any[];
    expect(expenses).toHaveLength(3);
    for (const e of expenses) {
      expect(e.user_id).toBe("u1");
      const sheet = db.prepare("SELECT sheet_id FROM expenses WHERE id = ?").get(e.id) as any;
      expect(e.psheet).toBe(sheet.sheet_id);
    }
  });
});
