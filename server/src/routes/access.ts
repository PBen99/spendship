// Who may do what in a sheet (spec 009). Every route that reads or changes a sheet goes through here.
import type { AppContext } from "../env";
import type { Currency } from "../shared/money";
import type { Role } from "../shared/types";

export type SheetAccess = {
  id: string;
  owner_id: string;
  owner_name: string;
  name: string;
  currency: Currency;
  created_at: number;
  activity_at: number;
  members: number;
  /** Version of the sheet's picture, or null without one (spec 025). */
  picture_version: number | null;
  /** The signed-in user's participant in this sheet. */
  me: string;
  role: Role;
};

/** What a request needs: any member, someone who edits expenses, or the owner. */
export type Need = "read" | "edit" | "owner";

/** Counts the active participants of sheet alias `s`. */
export const MEMBERS_SQL = "(SELECT COUNT(*) FROM participants p WHERE p.sheet_id = s.id AND p.removed_at IS NULL) AS members";

/** The `picture_version` column of sheet alias `s` (spec 025); never the picture bytes. */
export const PICTURE_VERSION_SQL = "(SELECT sp.version FROM sheet_pictures sp WHERE sp.sheet_id = s.id) AS picture_version";

/**
 * Sheets (alias `s`) the user is in: owned, or holding a linked participant. Bind the user id twice.
 * Leaving or losing access unlinks the participant, so a linked participant is always an active one.
 */
export const IN_SHEET = "(s.owner_id = ? OR EXISTS (SELECT 1 FROM participants ip WHERE ip.sheet_id = s.id AND ip.user_id = ?))";

/** Sheet order of participants with alias `a`: the owner first, then by the time they were added. */
export const sheetOrder = (a: string) => `${a}.role IS NOT 'owner', ${a}.created_at, ${a}.rowid`;

export const canEdit = (role: Role) => role === "owner" || role === "editor";

export const allows = (role: Role, need: Need) => need === "read" || (need === "edit" ? canEdit(role) : role === "owner");

export const forbidden = (c: AppContext) => c.json({ error: "role" }, 403);

/** The sheet as the signed-in user sees it, or null when they are not in it. */
export async function loadSheet(c: AppContext, id: string): Promise<SheetAccess | null> {
  const userId = c.var.user.id;
  const row = await c.env.DB.prepare(
    `SELECT s.*, ${MEMBERS_SQL}, ${PICTURE_VERSION_SQL}, u.display_name AS owner_name, p.id AS me,
            CASE WHEN s.owner_id = ?1 THEN 'owner' ELSE p.role END AS role
       FROM sheets s JOIN users u ON u.id = s.owner_id
       LEFT JOIN participants p ON p.sheet_id = s.id AND p.user_id = ?1
      WHERE s.id = ?2 AND (p.id IS NOT NULL OR s.owner_id = ?1)`,
  )
    .bind(userId, id)
    .first<Omit<SheetAccess, "me"> & { me: string | null }>();
  if (!row) return null;
  // A sheet made between the 0003 migration and its deploy may still lack the owner's participant.
  return { ...row, me: row.me ?? (await ownerParticipant(c.env.DB, row.id)) };
}

/**
 * The sheet when the user is in it and their role allows `need`; otherwise the answer to send:
 * 404 for anyone outside the sheet, 403 for a member whose role does not allow it.
 */
export async function sheetFor(c: AppContext, id: string, need: Need): Promise<SheetAccess | Response> {
  const sheet = await loadSheet(c, id);
  if (!sheet) return c.json({ error: "not_found" }, 404);
  if (!allows(sheet.role, need)) return forbidden(c);
  return sheet;
}

/**
 * The id of the owner's participant on a sheet. Sheets created by the previous Worker between the
 * 0003 migration and the deploy have none; it is created here, as the migration's backfill would.
 */
export async function ownerParticipant(db: D1Database, sheetId: string): Promise<string> {
  const find = db.prepare("SELECT id FROM participants WHERE sheet_id = ? AND role = 'owner'").bind(sheetId);
  const row = await find.first<{ id: string }>();
  if (row) return row.id;
  await db
    .prepare(
      `INSERT INTO participants (id, sheet_id, name, user_id, role, created_at)
       SELECT ?, s.id, u.display_name, s.owner_id, 'owner', s.created_at
         FROM sheets s JOIN users u ON u.id = s.owner_id
        WHERE s.id = ? AND NOT EXISTS (SELECT 1 FROM participants p WHERE p.sheet_id = s.id AND p.role = 'owner')`,
    )
    .bind(crypto.randomUUID(), sheetId)
    .run();
  const created = await find.first<{ id: string }>();
  if (!created) throw new Error(`sheet ${sheetId} has no owner`);
  return created.id;
}
