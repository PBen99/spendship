import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../env";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Requests that change data must come from the app's own origin. Together with SameSite=Lax
 * session cookies this blocks cross-site request forgery for JSON endpoints, which Hono's
 * built-in csrf middleware does not check.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method)) {
    const origin = c.req.header("origin");
    if (!origin || origin !== new URL(c.req.url).origin) {
      return c.json({ error: "forbidden_origin" }, 403);
    }
  }
  await next();
});
