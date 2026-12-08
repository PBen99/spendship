import { Hono } from "hono";
import { avatarUrl, publicUser, type AppEnv } from "../env";
import { readJson } from "../lib/json";
import { normalizeUsername, str, type FieldErrors } from "../lib/validate";
import { requireUser } from "../middleware/require-user";
import { checkDisplayName, checkUsername } from "../shared/account";
import { searchKey, VISIBILITIES, type Visibility } from "../shared/friends";

/** The largest picture the server keeps; the client sends 256 × 256 px, well below it. */
export const AVATAR_MAX_BYTES = 100 * 1024;

type AvatarType = "image/webp" | "image/jpeg";

/** The picture's type from its first bytes, or null when it is neither WebP nor JPEG. */
export function imageType(bytes: Uint8Array): AvatarType | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** "Hồ sơ" (spec 018): profile picture, display name and username. */
export const profile = new Hono<AppEnv>();

profile.use("/me/avatar", requireUser);
profile.use("/me/profile", requireUser);
profile.use("/avatars/*", requireUser);

profile.put("/me/avatar", async (c) => {
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > AVATAR_MAX_BYTES) return c.json({ error: "too_large" }, 413);
  const body = await c.req.arrayBuffer();
  if (body.byteLength > AVATAR_MAX_BYTES) return c.json({ error: "too_large" }, 413);
  const type = imageType(new Uint8Array(body));
  if (!type) return c.json({ error: "not_an_image" }, 415);
  const userId = c.var.user.id;
  // A new version on every upload, so the old picture's cached URL is never reused.
  const version = Math.max(Date.now(), (c.var.user.avatar_version ?? 0) + 1);
  await c.env.DB.prepare(
    `INSERT INTO avatars (user_id, type, version, data) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET type = excluded.type, version = excluded.version, data = excluded.data`,
  )
    .bind(userId, type, version, body)
    .run();
  return c.json({ avatarUrl: avatarUrl(userId, version) });
});

profile.delete("/me/avatar", async (c) => {
  await c.env.DB.prepare("DELETE FROM avatars WHERE user_id = ?").bind(c.var.user.id).run();
  return c.body(null, 204);
});

profile.get("/avatars/:userId/:version", async (c) => {
  const row = await c.env.DB.prepare("SELECT type, data FROM avatars WHERE user_id = ? AND version = ?")
    .bind(c.req.param("userId"), Number(c.req.param("version")))
    .first<{ type: string; data: ArrayBuffer | ArrayLike<number> }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  // D1 returns a BLOB as an array of bytes; the test database as a typed array.
  const bytes = new Uint8Array(row.data as ArrayLike<number>);
  return c.body(bytes, 200, {
    "content-type": row.type,
    "cache-control": "private, max-age=31536000, immutable",
  });
});

profile.patch("/me/profile", async (c) => {
  const body = await readJson(c);
  const me = c.var.user;
  const displayName = body.displayName === undefined ? me.display_name : str(body.displayName).trim();
  const username = body.username === undefined ? me.username : normalizeUsername(body.username);
  const visibility = body.visibility === undefined ? me.visibility : (body.visibility as Visibility);

  const errors: FieldErrors = {};
  const nameError = checkDisplayName(displayName);
  if (nameError) errors.displayName = nameError;
  const usernameError = checkUsername(username);
  if (usernameError) errors.username = usernameError;
  if (!VISIBILITIES.includes(visibility)) errors.visibility = "Chọn một chế độ.";
  if (Object.keys(errors).length) return c.json({ errors }, 400);

  if (username !== me.username) {
    const taken = await c.env.DB.prepare("SELECT 1 FROM users WHERE username = ? AND id <> ?").bind(username, me.id).first();
    if (taken) return c.json({ errors: { username: `@${username} đã có người dùng.` } }, 409);
  }

  await c.env.DB.batch([
    // The search key (spec 019) follows the name and username; only public accounts are searched by it.
    c.env.DB.prepare("UPDATE users SET display_name = ?, username = ?, visibility = ?, search_key = ? WHERE id = ?").bind(
      displayName,
      username,
      visibility,
      searchKey(`${displayName} ${username}`),
      me.id,
    ),
    // The owner participant's name follows the display name (spec 005), except in a sheet where
    // another active participant already has that name.
    c.env.DB.prepare(
      `UPDATE participants SET name = ?
        WHERE user_id = ? AND role = 'owner' AND NOT EXISTS (
          SELECT 1 FROM participants o
           WHERE o.sheet_id = participants.sheet_id AND o.id <> participants.id AND o.removed_at IS NULL
             AND lower(o.name) = lower(?))`,
    ).bind(displayName, me.id, displayName),
  ]);
  return c.json({ user: publicUser({ ...me, display_name: displayName, username, visibility }) });
});
