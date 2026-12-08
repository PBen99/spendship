// Test-only stand-in for Cloudflare D1, backed by Node's built-in SQLite. It implements just the
// parts of the D1 API the server uses, and loads the real migrations so tests run on the same schema.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | null | ArrayBuffer | Uint8Array;

class Statement {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private params: Value[] = [],
  ) {}

  bind(...params: Value[]) {
    // D1 takes an ArrayBuffer for a BLOB; node:sqlite wants a typed array.
    const values = params.map((p) => (p instanceof ArrayBuffer ? new Uint8Array(p) : p));
    return new Statement(this.db, this.sql, values);
  }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.params as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (column ? row[column] : { ...row }) as T;
  }

  async all<T>(): Promise<{ results: T[]; success: true }> {
    const rows = this.db.prepare(this.sql).all(...(this.params as never[])) as Record<string, unknown>[];
    return { results: rows.map((r) => ({ ...r })) as T[], success: true };
  }

  async run() {
    const info = this.db.prepare(this.sql).run(...(this.params as never[]));
    return { success: true, meta: { changes: Number(info.changes) } };
  }

  runSync() {
    const info = this.db.prepare(this.sql).run(...(this.params as never[]));
    return { success: true as const, meta: { changes: Number(info.changes) } };
  }
}

export class SqliteD1 {
  readonly db: DatabaseSync;

  constructor() {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("PRAGMA foreign_keys = ON");
  }

  prepare(sql: string) {
    return new Statement(this.db, sql);
  }

  async batch(statements: Statement[]) {
    this.db.exec("BEGIN");
    const results = [];
    try {
      for (const s of statements) results.push(s.runSync());
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return results;
  }

  async exec(sql: string) {
    this.db.exec(sql);
  }
}

const MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
}

/** An in-memory database with migrations applied up to and including `lastFile` (for backfill tests). */
export function dbUpTo(lastFile: string): { d1: D1Database; sqlite: SqliteD1 } {
  const sqlite = new SqliteD1();
  for (const file of migrationFiles()) {
    sqlite.db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    if (file === lastFile) break;
  }
  return { d1: sqlite as unknown as D1Database, sqlite };
}

/** An empty in-memory database with every migration applied, typed as D1 for the app. */
export function freshDb(): { d1: D1Database; sqlite: SqliteD1 } {
  return dbUpTo(migrationFiles().at(-1)!);
}
