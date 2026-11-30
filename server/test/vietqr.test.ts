import { describe, expect, it } from "vitest";
import { BANKS, bankName } from "../src/shared/banks";
import { crc16, maskAccount, toAscii, validatePaymentInfo, vietqrPayload } from "../src/shared/vietqr";

describe("VietQR", () => {
  it("crc16 matches the CCITT-FALSE check value", () => {
    expect(crc16("123456789")).toBe("29B1");
  });

  it("strips accents", () => {
    expect(toAscii("Chuyến Đà Nẵng  An")).toBe("Chuyen Da Nang An");
    expect(toAscii("đường, phố!")).toBe("duong pho");
  });

  it("builds a static payload field by field", () => {
    const base =
      "000201" +
      "010211" +
      "3854" +
      "0010A000000727" +
      "0124" +
      "0006970436" +
      "01100123456789" +
      "0208QRIBFTTA" +
      "5303704" +
      "5802VN" +
      "6304";
    expect(vietqrPayload({ bin: "970436", accountNumber: "0123456789" })).toBe(base + crc16(base));
  });

  it("adds the amount and an ASCII note cut to 25 characters", () => {
    const p = vietqrPayload({ bin: "970436", accountNumber: "0123456789", amount: 300000, note: "Chuyến Đà Nẵng Huy" });
    expect(p).toContain("010212");
    expect(p).toContain("5406300000");
    expect(p).toContain("62220818Chuyen Da Nang Huy");
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
    const long = vietqrPayload({ bin: "970436", accountNumber: "0123456789", note: "Chuyến đi Đà Lạt cùng cả nhà Huy" });
    expect(long).toContain("62280824Chuyen di Da Lat cung ca6304");
  });

  it("knows the banks", () => {
    expect(bankName("970436")).toBe("Vietcombank");
    expect(bankName("000000")).toBeNull();
    expect(new Set(BANKS.map((b) => b.bin)).size).toBe(BANKS.length);
  });

  it("validates payment info", () => {
    expect(validatePaymentInfo({ bankBin: "970436", accountNumber: "0123 4567 89", accountName: "Trần Linh" })).toEqual({
      ok: true,
      value: { bankBin: "970436", accountNumber: "0123456789", accountName: "TRAN LINH" },
    });
    expect(validatePaymentInfo({ bankBin: "000000", accountNumber: "12 34", accountName: " " })).toEqual({
      ok: false,
      errors: { bankBin: "Chọn ngân hàng.", accountNumber: "Số tài khoản gồm 6–19 chữ số.", accountName: "Nhập tên chủ tài khoản." },
    });
    expect(validatePaymentInfo({ bankBin: "970436", accountNumber: "1".repeat(20), accountName: "A".repeat(51) })).toMatchObject({
      ok: false,
      errors: { accountNumber: "Số tài khoản gồm 6–19 chữ số.", accountName: "Tối đa 50 ký tự." },
    });
  });

  it("masks the account", () => {
    expect(maskAccount("0123456784821")).toBe("•••• 4821");
  });
});
