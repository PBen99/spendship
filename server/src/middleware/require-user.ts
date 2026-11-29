import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../env";
import { getSessionUser } from "../lib/session";

/** Answers 401 without a valid session; otherwise exposes the user as `c.var.user`. */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const user = await getSessionUser(c);
  if (!user) return c.json({ error: "unauthenticated" }, 401);
  c.set("user", user);
  await next();
});
