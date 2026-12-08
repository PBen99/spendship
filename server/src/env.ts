import type { Context } from "hono";
import type { Visibility } from "./shared/friends";

export type Bindings = {
  DB: D1Database;
  /** Workers AI (spec 016). Only the call the server makes is typed, so tests can pass a stub. */
  AI?: { run(model: string, input: unknown, options?: unknown): Promise<unknown> };
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Web Push (spec 010): the VAPID key pair; the private key is a JWK as JSON. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** The app's own `https://` address, for pushes sent without a request (spec 020's daily run). */
  APP_ORIGIN?: string;
};

export type UserRow = {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  password_hash: string | null;
  google_sub: string | null;
  /** Who can find the account (spec 019); every account has one. */
  visibility: Visibility;
  /** The profile picture's version (spec 018), when the query selected it. */
  avatar_version?: number | null;
};

export type AppEnv = { Bindings: Bindings; Variables: { user: UserRow } };
export type AppContext = Context<AppEnv>;

export type PublicUser = {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  /** `/api/avatars/‹id›/‹version›`, or null without a picture (spec 018). */
  avatarUrl: string | null;
  /** Who can find the account (spec 019). */
  visibility: Visibility;
};

export function avatarUrl(userId: string, version: number): string {
  return `/api/avatars/${userId}/${version}`;
}

/** SQL for the `avatar_version` column of a query on `users u`. */
export const AVATAR_VERSION_SQL = "(SELECT a.version FROM avatars a WHERE a.user_id = u.id) AS avatar_version";

export function publicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    hasPassword: row.password_hash !== null,
    hasGoogle: row.google_sub !== null,
    avatarUrl: row.avatar_version ? avatarUrl(row.id, row.avatar_version) : null,
    visibility: row.visibility,
  };
}

/** Cookies are `Secure` everywhere except plain-http localhost during development. */
export function isSecureOrigin(c: AppContext): boolean {
  const { protocol, hostname } = new URL(c.req.url);
  return protocol === "https:" || !(hostname === "localhost" || hostname === "127.0.0.1");
}
