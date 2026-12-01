import type { Context } from "hono";

export type Bindings = {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

export type UserRow = {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  password_hash: string | null;
  google_sub: string | null;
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
};

export function publicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    hasPassword: row.password_hash !== null,
    hasGoogle: row.google_sub !== null,
  };
}

/** Cookies are `Secure` everywhere except plain-http localhost during development. */
export function isSecureOrigin(c: AppContext): boolean {
  const { protocol, hostname } = new URL(c.req.url);
  return protocol === "https:" || !(hostname === "localhost" || hostname === "127.0.0.1");
}
