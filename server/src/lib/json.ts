import type { AppContext } from "../env";

/** The JSON body as an object; anything else (including invalid JSON) reads as `{}`. */
export async function readJson(c: AppContext): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const notFound = (c: AppContext) => c.json({ error: "not_found" }, 404);
export const badMonth = (c: AppContext) => c.json({ error: "bad_month" }, 400);
