import { Hono } from "hono";
import type { AppEnv } from "../env";
import { readJson } from "../lib/json";
import { requireUser } from "../middleware/require-user";
import type { PaymentInfo } from "../shared/types";
import { bankName, validatePaymentInfo } from "../shared/vietqr";

type InfoRow = { bank_bin: string; account_number: string; account_name: string };

function toInfo(r: InfoRow): PaymentInfo {
  return { bankBin: r.bank_bin, bankName: bankName(r.bank_bin) ?? r.bank_bin, accountNumber: r.account_number, accountName: r.account_name };
}

/** The signed-in user's own bank account for VietQR (spec 007); nobody else can read it. */
export const paymentInfo = new Hono<AppEnv>();

paymentInfo.use("/me/payment-info", requireUser);

paymentInfo.get("/me/payment-info", async (c) => {
  const row = await c.env.DB.prepare("SELECT bank_bin, account_number, account_name FROM payment_info WHERE user_id = ?")
    .bind(c.var.user.id)
    .first<InfoRow>();
  return c.json({ paymentInfo: row ? toInfo(row) : null });
});

paymentInfo.put("/me/payment-info", async (c) => {
  const parsed = validatePaymentInfo(await readJson(c));
  if (!parsed.ok) return c.json({ errors: parsed.errors }, 400);
  const { bankBin, accountNumber, accountName } = parsed.value;
  await c.env.DB.prepare(
    `INSERT INTO payment_info (user_id, bank_bin, account_number, account_name, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET bank_bin = excluded.bank_bin, account_number = excluded.account_number,
       account_name = excluded.account_name, updated_at = excluded.updated_at`,
  )
    .bind(c.var.user.id, bankBin, accountNumber, accountName, Date.now())
    .run();
  return c.json({ paymentInfo: toInfo({ bank_bin: bankBin, account_number: accountNumber, account_name: accountName }) });
});

paymentInfo.delete("/me/payment-info", async (c) => {
  await c.env.DB.prepare("DELETE FROM payment_info WHERE user_id = ?").bind(c.var.user.id).run();
  return c.body(null, 204);
});
