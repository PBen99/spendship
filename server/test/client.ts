// A tiny browser-like client for route tests: same-origin requests and a cookie jar.
import { app } from "../src/index";
import type { Bindings } from "../src/env";
import { freshDb } from "./d1-sqlite";

export const ORIGIN = "http://localhost";

export type Client = ReturnType<typeof makeClient>;

export function makeClient(extraEnv: Partial<Bindings> = {}, origin = ORIGIN, db: ReturnType<typeof freshDb> = freshDb()) {
  const { d1, sqlite } = db;
  const env: Bindings = { DB: d1, ...extraEnv };
  const jar = new Map<string, string>();
  // Work the routes hand to `waitUntil` (pushes, spec 010), so tests can wait for it.
  const waiting: Promise<unknown>[] = [];
  const executionCtx = { waitUntil: (p: Promise<unknown>) => void waiting.push(p), passThroughOnException() {}, props: {} };

  function storeCookies(res: Response) {
    for (const header of res.headers.getSetCookie()) {
      const [pair, ...attrs] = header.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /max-age=0\b/i.test(a.trim()) || /expires=Thu, 01 Jan 1970/i.test(a));
      if (expired || value === "") jar.delete(name);
      else jar.set(name, value);
    }
  }

  async function request(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...init.headers };
    const method = init.method ?? "GET";
    if (method !== "GET" && headers.origin === undefined) headers.origin = origin;
    const raw = init.body instanceof Uint8Array;
    if (init.body !== undefined && !raw) headers["content-type"] = "application/json";
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await app.request(
      `${origin}${path}`,
      {
        method,
        headers,
        body: init.body === undefined ? undefined : raw ? (init.body as Uint8Array) : JSON.stringify(init.body),
      },
      env,
      executionCtx as unknown as ExecutionContext,
    );
    storeCookies(res);
    return res;
  }

  return {
    env,
    sqlite,
    jar,
    request,
    /** Waits for the work requests left running after their response. */
    settle: () => Promise.all(waiting.splice(0)),
    get: (path: string) => request(path),
    post: (path: string, body?: unknown, headers?: Record<string, string>) =>
      request(path, { method: "POST", body, headers }),
    patch: (path: string, body?: unknown) => request(path, { method: "PATCH", body }),
    delete: (path: string) => request(path, { method: "DELETE" }),
  };
}

export const validSignup = {
  displayName: "Linh Tran",
  username: "linh.tran",
  email: "linh@example.com",
  password: "correct horse",
};

/** A client already signed up (no email) and holding a session; pass `db` to share a database. */
export async function signedIn(username = "linh.tran", db?: ReturnType<typeof freshDb>): Promise<Client> {
  const client = makeClient({}, ORIGIN, db);
  const { email: _email, ...rest } = validSignup;
  const res = await client.post("/api/auth/signup", { ...rest, username });
  if (res.status !== 201 && res.status !== 200) throw new Error(`signup failed: ${res.status}`);
  return client;
}

/** Writes an expense row straight into the database (bypassing the API), created by the sheet's owner. */
export function insertExpense(
  client: Client,
  sheetId: string,
  e: { status: string; amount: number | null; item?: string; category?: string | null; spentOn?: string; currency?: string },
): string {
  const owner = client.sqlite.db.prepare("SELECT owner_id FROM sheets WHERE id = ?").get(sheetId) as { owner_id: string };
  // Sheets created through the API have no owner participant until spec 005 task 3; paid_by is NULL then.
  const payer = client.sqlite.db
    .prepare("SELECT id FROM participants WHERE sheet_id = ? AND user_id IS NOT NULL")
    .get(sheetId) as { id: string } | undefined;
  const id = crypto.randomUUID();
  client.sqlite.db
    .prepare(
      `INSERT INTO expenses (id, sheet_id, created_by, status, amount, currency, item, category, spent_on, paid_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
    )
    .run(id, sheetId, owner.owner_id, e.status, e.amount, e.currency ?? "VND", e.item ?? "x", e.category ?? null, e.spentOn ?? "2026-11-10", payer?.id ?? null);
  // The owner's participant carries the whole amount, as for a private expense (spec 006).
  if (payer && e.amount !== null) {
    client.sqlite.db
      .prepare("INSERT INTO expense_shares (expense_id, participant_id, amount) VALUES (?, ?, ?)")
      .run(id, payer.id, e.amount);
  }
  return id;
}

/** Writes a payment row straight into the database (bypassing the API), recorded by the sheet's owner. */
export function insertPayment(
  client: Client,
  sheetId: string,
  p: { from: string; to: string; amount: number; method?: "bank" | "cash"; paidOn?: string },
): string {
  const owner = client.sqlite.db.prepare("SELECT owner_id FROM sheets WHERE id = ?").get(sheetId) as { owner_id: string };
  const id = crypto.randomUUID();
  client.sqlite.db
    .prepare(
      `INSERT INTO payments (id, sheet_id, from_participant, to_participant, amount, method, paid_on, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, sheetId, p.from, p.to, p.amount, p.method ?? "bank", p.paidOn ?? "2026-11-20", owner.owner_id, Date.now());
  return id;
}

/** A shared sheet "Trip" created through the API with "An" and "Huy"; returns the sheet and participant ids. */
export async function sharedSheet(client: Client): Promise<{ sheet: string; owner: string; an: string; huy: string }> {
  const res = await client.post("/api/sheets", { name: "Trip", currency: "VND", participants: ["An", "Huy"] });
  const sheet = ((await res.json()) as { sheet: { id: string } }).sheet.id;
  const people = ((await (await client.get(`/api/sheets/${sheet}/participants`)).json()) as { participants: { id: string }[] })
    .participants;
  const [owner, an, huy] = people.map((p) => p.id) as [string, string, string];
  return { sheet, owner, an, huy };
}

/** An equal split between the given participant ids. */
export const equal = (...participants: string[]) => ({ method: "equal", participants });
