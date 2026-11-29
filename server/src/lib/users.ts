import type { UserRow } from "../env";

/** The INSERT for a new user; callers run it alone or inside a batch. */
export function insertUser(db: D1Database, row: UserRow): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO users (id, username, email, display_name, password_hash, google_sub, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(row.id, row.username, row.email, row.display_name, row.password_hash, row.google_sub, Date.now());
}
