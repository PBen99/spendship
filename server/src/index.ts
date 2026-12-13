import { Hono } from "hono";
import type { AppEnv, Bindings } from "./env";
import { pushAfter } from "./lib/notify";
import { runRecurring } from "./lib/recurring";
import { originCheck } from "./middleware/origin";
import { auth } from "./routes/auth";
import { balances } from "./routes/balances";
import { buddy } from "./routes/buddy";
import { chat } from "./routes/chat";
import { friends } from "./routes/friends";
import { google } from "./routes/google";
import { invites } from "./routes/invites";
import { links } from "./routes/links";
import { notices } from "./routes/notices";
import { expenses } from "./routes/expenses";
import { participants } from "./routes/participants";
import { paymentInfo } from "./routes/payment-info";
import { profile } from "./routes/profile";
import { recurring } from "./routes/recurring";
import { sheets } from "./routes/sheets";
import { stats } from "./routes/stats";
import { view } from "./routes/view";

export type { Bindings } from "./env";

export const app = new Hono<AppEnv>();

app.use("/api/*", originCheck);

app.get("/api/health", async (c) => {
  const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({ status: "ok", db: row?.ok === 1 });
});

app.route("/api", auth);
app.route("/api/auth/google", google);
app.route("/api", sheets);
app.route("/api", stats);
app.route("/api", expenses);
app.route("/api", participants);
app.route("/api", balances);
app.route("/api", paymentInfo);
app.route("/api", profile);
app.route("/api", buddy);
app.route("/api", chat);
app.route("/api", links);
app.route("/api", view);
app.route("/api", invites);
app.route("/api", notices);
app.route("/api", friends);
app.route("/api", recurring);

/** The Cron Trigger of spec 020: adds the due recurring expenses once a day and pushes their notifications. */
export async function scheduled(controller: Pick<ScheduledController, "scheduledTime">, env: Bindings, ctx: Pick<ExecutionContext, "waitUntil">) {
  const told = await runRecurring(env.DB, controller.scheduledTime);
  pushAfter(ctx, env, env.APP_ORIGIN, told);
}

export default { fetch: app.fetch, scheduled } satisfies ExportedHandler<Bindings>;
