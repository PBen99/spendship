// Shared by server and client: VietQR (NAPAS) payloads and the owner's bank account rules.
// The payload is an EMVCo merchant-presented QR string; the client draws it, nothing is sent out.
import { BANKS, bankName } from "./banks";

/** Vietnamese text as plain ASCII letters, digits and single spaces ("Chuyến Đà Nẵng" → "Chuyen Da Nang"). */
export function toAscii(s: string): string {
  return s
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) as 4 upper-case hex digits. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

export const NOTE_MAX = 25;

export function vietqrPayload({
  bin,
  accountNumber,
  amount,
  note,
}: {
  bin: string;
  accountNumber: string;
  amount?: number;
  note?: string;
}): string {
  const account = tlv("00", bin) + tlv("01", accountNumber);
  const merchant = tlv("00", "A000000727") + tlv("01", account) + tlv("02", "QRIBFTTA");
  const text = note ? toAscii(note).slice(0, NOTE_MAX).trim() : "";
  const body =
    tlv("00", "01") +
    tlv("01", amount ? "12" : "11") +
    tlv("38", merchant) +
    tlv("53", "704") +
    (amount ? tlv("54", String(amount)) : "") +
    tlv("58", "VN") +
    (text ? tlv("62", tlv("08", text)) : "") +
    "6304";
  return body + crc16(body);
}

export function normalizeAccountName(s: string): string {
  return toAscii(s).toUpperCase();
}

export function maskAccount(accountNumber: string): string {
  return `•••• ${accountNumber.slice(-4)}`;
}

export const PAYMENT_INFO_MESSAGES = {
  bank: "Chọn ngân hàng.",
  account: "Số tài khoản gồm 6–19 chữ số.",
  name: "Nhập tên chủ tài khoản.",
  nameLength: "Tối đa 50 ký tự.",
} as const;

export type PaymentInfoFields = { bankBin: string; accountNumber: string; accountName: string };

export function validatePaymentInfo(
  body: Record<string, unknown>,
): { ok: true; value: PaymentInfoFields } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const bankBin = typeof body.bankBin === "string" ? body.bankBin : "";
  if (bankName(bankBin) === null) errors.bankBin = PAYMENT_INFO_MESSAGES.bank;
  const accountNumber = typeof body.accountNumber === "string" ? body.accountNumber.replace(/\s+/g, "") : "";
  if (!/^\d{6,19}$/.test(accountNumber)) errors.accountNumber = PAYMENT_INFO_MESSAGES.account;
  const accountName = typeof body.accountName === "string" ? normalizeAccountName(body.accountName) : "";
  if (accountName === "") errors.accountName = PAYMENT_INFO_MESSAGES.name;
  else if (accountName.length > 50) errors.accountName = PAYMENT_INFO_MESSAGES.nameLength;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { bankBin, accountNumber, accountName } };
}

export { BANKS, bankName };
