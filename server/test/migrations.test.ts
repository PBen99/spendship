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

describe("0004_splits", () => {
  it("backfills shares", () => {
    const { sqlite } = dbUpTo("0003_participants.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES
      ('s1', 'u1', 'Private', 'VND', 1, 1), ('s2', 'u1', 'Shared', 'VND', 2, 2)`);
    db.exec(`INSERT INTO participants (id, sheet_id, name, user_id, created_at, removed_at) VALUES
      ('p1', 's1', 'Linh Tran', 'u1', 1, NULL),
      ('p2', 's2', 'Linh Tran', 'u1', 2, NULL),
      ('p3', 's2', 'An', NULL, 3, NULL),
      ('p4', 's2', 'Huy', NULL, 4, NULL),
      ('p5', 's2', 'Mai', NULL, 5, 9)`);
    db.exec(`INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, spent_on, paid_by, created_at, updated_at) VALUES
      ('e1', 's1', 'u1', 'ready', 50000, 'VND', '2026-11-01', 'p1', 1, 1),
      ('e2', 's2', 'u1', 'ready', 100000, 'VND', '2026-11-02', 'p2', 1, 1),
      ('e3', 's2', 'u1', 'draft', NULL, 'VND', '2026-11-03', 'p2', 1, 1)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0004_splits.sql"), "utf8"));

    const shares = (id: string) =>
      db.prepare("SELECT participant_id, amount FROM expense_shares WHERE expense_id = ? ORDER BY participant_id").all(id) as any[];
    expect(shares("e1").map((r) => ({ ...r }))).toEqual([{ participant_id: "p1", amount: 50000 }]);
    expect(shares("e2").map((r) => ({ ...r }))).toEqual([
      { participant_id: "p2", amount: 33334 },
      { participant_id: "p3", amount: 33333 },
      { participant_id: "p4", amount: 33333 },
    ]);
    expect(shares("e3")).toHaveLength(0);
    const methods = db.prepare("SELECT DISTINCT split_method FROM expenses").all() as any[];
    expect(methods.map((r) => r.split_method)).toEqual(["equal"]);
  });
});

describe("0005_payments", () => {
  it("payments table refuses self-payments and cascades with the sheet", () => {
    const { sqlite } = dbUpTo("0004_splits.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES ('s1', 'u1', 'Trip', 'VND', 1, 1)`);
    db.exec(`INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES
      ('a', 's1', 'Linh Tran', 'u1', 1), ('b', 's1', 'An', NULL, 2)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0005_payments.sql"), "utf8"));

    const pay = db.prepare(
      `INSERT INTO payments (id, sheet_id, from_participant, to_participant, amount, method, paid_on, created_by, created_at)
       VALUES (?, 's1', ?, ?, ?, ?, '2026-12-01', 'u1', 1)`,
    );
    expect(() => pay.run("x1", "a", "a", 1000, "bank")).toThrow();
    expect(() => pay.run("x2", "b", "a", 0, "bank")).toThrow();
    expect(() => pay.run("x3", "b", "a", 1000, "card")).toThrow();
    pay.run("x4", "b", "a", 1000, "cash");
    expect(db.prepare("SELECT COUNT(*) AS n FROM payments").get()).toMatchObject({ n: 1 });

    db.exec(`INSERT INTO payment_info (user_id, bank_bin, account_number, account_name, updated_at)
             VALUES ('u1', '970436', '0123456789', 'LINH TRAN', 1)`);

    db.exec("DELETE FROM sheets WHERE id = 's1'");
    expect(db.prepare("SELECT COUNT(*) AS n FROM payments").get()).toMatchObject({ n: 0 });
    db.exec("DELETE FROM users WHERE id = 'u1'");
    expect(db.prepare("SELECT COUNT(*) AS n FROM payment_info").get()).toMatchObject({ n: 0 });
  });
});

describe("0007_share_links", () => {
  it("cascades links and claims with the sheet and keeps one open claim per person", () => {
    const { sqlite } = dbUpTo("0007_share_links.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES ('s1', 'u1', 'Trip', 'VND', 1, 1)`);
    db.exec(`INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES
      ('a', 's1', 'Linh Tran', 'u1', 1), ('b', 's1', 'An', NULL, 2)`);
    db.exec(`INSERT INTO share_links (token, sheet_id, created_at, expiry, expires_at) VALUES ('t1', 's1', 1, '7d', 100)`);

    const claim = db.prepare(
      `INSERT INTO payment_claims (id, sheet_id, participant_id, amount, created_at, closed_at, closed_how)
       VALUES (?, 's1', 'b', 1000, 1, ?, ?)`,
    );
    claim.run("c1", 2, "dismissed");
    claim.run("c2", null, null);
    expect(() => claim.run("c3", null, null)).toThrow();
    expect(() => db.prepare("INSERT INTO payment_claims (id, sheet_id, participant_id, amount, created_at) VALUES ('c4', 's1', 'a', 0, 1)").run()).toThrow();

    db.exec("DELETE FROM sheets WHERE id = 's1'");
    expect(db.prepare("SELECT COUNT(*) AS n FROM share_links").get()).toMatchObject({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM payment_claims").get()).toMatchObject({ n: 0 });
  });
});

describe("0008_invites", () => {
  it("gives owners their role, points old claims at the owner, and keeps one spot per account", () => {
    const { sqlite } = dbUpTo("0007_share_links.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1), ('u2', 'huy', 'Huy', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES ('s1', 'u1', 'Trip', 'VND', 1, 1)`);
    db.exec(`INSERT INTO participants (id, sheet_id, name, user_id, created_at) VALUES
      ('a', 's1', 'Linh Tran', 'u1', 1), ('b', 's1', 'Huy', NULL, 2), ('c', 's1', 'Mai', NULL, 3)`);
    db.exec(`INSERT INTO payment_claims (id, sheet_id, participant_id, amount, created_at) VALUES ('c1', 's1', 'b', 1000, 1)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0008_invites.sql"), "utf8"));

    expect(db.prepare("SELECT id, role FROM participants ORDER BY id").all()).toEqual([
      { id: "a", role: "owner" },
      { id: "b", role: null },
      { id: "c", role: null },
    ]);
    expect(db.prepare("SELECT to_participant, created_by FROM payment_claims").get()).toEqual({ to_participant: "a", created_by: null });
    db.exec("UPDATE participants SET user_id = 'u2', role = 'editor' WHERE id = 'b'");
    expect(() => db.exec("UPDATE participants SET user_id = 'u2', role = 'viewer' WHERE id = 'c'")).toThrow();
    expect(() => db.exec("UPDATE participants SET role = 'boss' WHERE id = 'b'")).toThrow();
    // One open claim per payer and receiver.
    db.exec(`INSERT INTO payment_claims (id, sheet_id, participant_id, to_participant, amount, created_at) VALUES ('c2', 's1', 'b', 'c', 1000, 1)`);
    expect(() =>
      db.exec(`INSERT INTO payment_claims (id, sheet_id, participant_id, to_participant, amount, created_at) VALUES ('c3', 's1', 'b', 'a', 1000, 1)`),
    ).toThrow();

    db.exec(`INSERT INTO invites (token, sheet_id, participant_id, role, created_at, expires_at) VALUES ('t', 's1', 'c', 'viewer', 1, 2)`);
    expect(() => db.exec(`INSERT INTO invites (token, sheet_id, participant_id, role, created_at, expires_at) VALUES ('u', 's1', 'c', 'owner', 1, 2)`)).toThrow();
    db.exec("DELETE FROM sheets WHERE id = 's1'");
    expect(db.prepare("SELECT COUNT(*) AS n FROM invites").get()).toMatchObject({ n: 0 });
  });
});

describe("0011_friends", () => {
  it("keeps notifications, allows friend notices without a sheet and defaults to unlisted", () => {
    const { sqlite } = dbUpTo("0010_avatars.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1), ('u2', 'huy', 'Huy', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES ('s1', 'u1', 'Trip', 'VND', 1, 1)`);
    db.exec(`INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at, read_at)
      VALUES ('n1', 'u1', 'joined', 's1', 'p1', 'Huy đã tham gia Trip', 'Vai trò: Người xem', 5, 6)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0011_friends.sql"), "utf8"));

    expect(db.prepare("SELECT * FROM notifications").get()).toEqual({
      id: "n1", user_id: "u1", kind: "joined", sheet_id: "s1", target_id: "p1",
      title: "Huy đã tham gia Trip", sub: "Vai trò: Người xem", created_at: 5, read_at: 6,
    });
    db.exec(`INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at)
      VALUES ('n2', 'u2', 'friend_request', NULL, 'u1', 'Linh Tran muốn kết bạn với bạn', '@linh', 7)`);
    expect(() => db.exec(`INSERT INTO notifications (id, user_id, kind, target_id, title, sub, created_at) VALUES ('n3', 'u2', 'poke', 'u1', 't', 's', 1)`)).toThrow();
    db.exec("DELETE FROM sheets WHERE id = 's1'");
    expect(db.prepare("SELECT id FROM notifications").all()).toEqual([{ id: "n2" }]);

    expect(db.prepare("SELECT visibility FROM users WHERE id = 'u1'").get()).toEqual({ visibility: "unlisted" });
    expect(() => db.exec("UPDATE users SET visibility = 'secret' WHERE id = 'u1'")).toThrow();
    expect(() => db.exec("INSERT INTO friendships (user_a, user_b, created_at) VALUES ('u2', 'u1', 1)")).toThrow();
    expect(() => db.exec("INSERT INTO friend_requests (from_user, to_user, created_at) VALUES ('u1', 'u1', 1)")).toThrow();
  });
});

describe("0012_recurring", () => {
  it("keeps notifications, allows the recurring kinds and cascades rules with their sheet", () => {
    const { sqlite } = dbUpTo("0011_friends.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES ('s1', 'u1', 'Nhà', 'VND', 1, 1)`);
    db.exec(`INSERT INTO participants (id, sheet_id, name, user_id, role, created_at) VALUES ('p1', 's1', 'Linh', 'u1', 'owner', 1)`);
    db.exec(`INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at)
      VALUES ('n1', 'u1', 'friend_request', NULL, 'u2', 'Huy muốn kết bạn với bạn', '@huy', 5)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0012_recurring.sql"), "utf8"));

    expect(db.prepare("SELECT id, kind FROM notifications").all()).toEqual([{ id: "n1", kind: "friend_request" }]);
    for (const kind of ["recurring", "recurring_due", "recurring_paused"]) {
      db.prepare(`INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at) VALUES (?, 'u1', ?, 's1', 'r1', 't', 's', 6)`).run(kind, kind);
    }
    db.exec(`INSERT INTO recurring_rules (id, sheet_id, item, category, amount, paid_by, frequency, start_on, next_on, created_at, updated_at)
      VALUES ('r1', 's1', 'Tiền nhà', 'home', NULL, 'p1', 'monthly', '2026-12-10', '2026-12-10', 1, 1)`);
    expect(() => db.exec(`UPDATE recurring_rules SET frequency = 'weekly' WHERE id = 'r1'`)).toThrow();
    db.exec(`INSERT INTO recurring_rule_shares (rule_id, participant_id, amount) VALUES ('r1', 'p1', NULL)`);
    db.exec(`INSERT INTO recurring_runs (rule_id, due_on, expense_id) VALUES ('r1', '2026-12-10', 'e1')`);
    expect(() => db.exec(`INSERT INTO recurring_runs (rule_id, due_on, expense_id) VALUES ('r1', '2026-12-10', 'e2')`)).toThrow();
    db.exec(`INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, spent_on, recurring_rule_id, created_at, updated_at)
      VALUES ('e1', 's1', 'u1', 'draft', NULL, 'VND', '2026-12-10', 'r1', 1, 1)`);
    db.exec("DELETE FROM recurring_rules WHERE id = 'r1'");
    expect(db.prepare("SELECT recurring_rule_id FROM expenses").get()).toEqual({ recurring_rule_id: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM recurring_runs").get()).toEqual({ n: 0 });
    db.exec("DELETE FROM sheets WHERE id = 's1'");
    expect(db.prepare("SELECT COUNT(*) AS n FROM recurring_rule_shares").get()).toEqual({ n: 0 });
  });
});

describe("0014_friend_invites", () => {
  it("keeps notifications and invites, and allows sheet_invite and addressed invites", () => {
    const { sqlite } = dbUpTo("0013_recurring_weekly_time.sql");
    const db = sqlite.db;
    db.exec(`INSERT INTO users (id, username, display_name, created_at) VALUES ('u1', 'linh', 'Linh Tran', 1), ('u2', 'huy', 'Huy', 1)`);
    db.exec(`INSERT INTO sheets (id, owner_id, name, currency, created_at, activity_at) VALUES ('s1', 'u1', 'Nhà', 'VND', 1, 1)`);
    db.exec(`INSERT INTO participants (id, sheet_id, name, user_id, role, created_at) VALUES ('p1', 's1', 'Huy', NULL, NULL, 1)`);
    db.exec(`INSERT INTO invites (token, sheet_id, participant_id, role, created_at, expires_at) VALUES ('t1', 's1', 'p1', 'editor', 1, 9)`);
    db.exec(`INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at)
      VALUES ('n1', 'u1', 'recurring', 's1', 'r1', 't', 's', 5)`);

    db.exec(readFileSync(join(import.meta.dirname, "..", "migrations", "0014_friend_invites.sql"), "utf8"));

    expect(db.prepare("SELECT id, kind FROM notifications").all()).toEqual([{ id: "n1", kind: "recurring" }]);
    expect(db.prepare("SELECT token, to_user, declined_at FROM invites").all()).toEqual([{ token: "t1", to_user: null, declined_at: null }]);
    db.exec(`INSERT INTO notifications (id, user_id, kind, sheet_id, target_id, title, sub, created_at) VALUES ('n2', 'u2', 'sheet_invite', 's1', 't2', 't', 's', 6)`);
    db.exec(`INSERT INTO invites (token, sheet_id, participant_id, role, created_at, expires_at, to_user) VALUES ('t2', 's1', 'p1', 'editor', 1, 9, 'u2')`);
    db.exec("DELETE FROM users WHERE id = 'u2'");
    expect(db.prepare("SELECT token FROM invites").all()).toEqual([{ token: "t1" }]);
  });
});
