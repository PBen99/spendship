import { describe, expect, it } from "vitest";
import { amountWritten, matchMember, matchName, parseChatAmount, sheetNamed } from "../src/shared/chat";

describe("parseChatAmount", () => {
  it.each([
    ["50k", 50_000],
    ["50K", 50_000],
    ["50.000", 50_000],
    ["50000", 50_000],
    ["50 nghìn", 50_000],
    ["50 ngàn", 50_000],
    ["80 nghin", 80_000],
    ["50.000đ", 50_000],
    ["50.000 ₫", 50_000],
    ["45k vnd", 45_000],
    ["1tr2", 1_200_000],
    ["1 triệu 2", 1_200_000],
    ["1tr250", 1_250_000],
    ["1,5tr", 1_500_000],
    ["1.5 triệu", 1_500_000],
    ["2.5k", 2_500],
    ["2k5", 2_500],
    ["2 củ", 2_000_000],
    ["3 lít", 3_000_000],
  ])("reads %s as %d", (text, amount) => {
    expect(parseChatAmount(text)).toBe(amount);
  });

  it.each(["abc", "0", "0k", "1,2345k", "50,000", "5 đô", "1.5tr2", "", "k", "-5k", "50.00"])("refuses %j", (text) => {
    expect(parseChatAmount(text)).toBeNull();
  });

  it("refuses an amount above the largest one", () => {
    expect(parseChatAmount("999999999999")).toBe(999_999_999_999);
    expect(parseChatAmount("1000000tr")).toBeNull();
  });
});

describe("names", () => {
  const members = [
    { id: "me", name: "Linh Trần" },
    { id: "nam", name: "Nam" },
    { id: "an1", name: "An" },
    { id: "huy", name: "Huy Lê" },
    { id: "huy2", name: "huy le" },
  ];

  it("matches a member ignoring case and diacritics", () => {
    expect(matchMember("nam", members, "me")).toEqual({ ok: true, value: "nam" });
    expect(matchMember("LINH TRAN", members, "me")).toEqual({ ok: true, value: "me" });
  });

  it("reads tôi, mình and Bạn as the user", () => {
    for (const w of ["tôi", "Mình", "Bạn", "ban"]) expect(matchMember(w, members, "me")).toEqual({ ok: true, value: "me" });
  });

  it("refuses an unknown or ambiguous name", () => {
    expect(matchMember("Lan", members, "me")).toEqual({ ok: false, reason: "none" });
    expect(matchMember("Huy Le", members, "me")).toEqual({ ok: false, reason: "many" });
  });

  it("matches a sheet with or without “sổ” in front", () => {
    const sheets = [
      { id: "s1", name: "Chuyến Đà Nẵng" },
      { id: "s2", name: "Chi tiêu cá nhân" },
    ];
    expect(matchName("chuyen da nang", sheets, { sheet: true })).toEqual({ ok: true, value: sheets[0] });
    expect(matchName("sổ Chi tiêu cá nhân", sheets, { sheet: true })).toEqual({ ok: true, value: sheets[1] });
    expect(matchName("Đà Lạt", sheets, { sheet: true }).ok).toBe(false);
  });
});

describe("what the user wrote", () => {
  it("knows whether the amount's number came from the user", () => {
    expect(amountWritten("50k", "trưa nay ăn phở 50k")).toBe(true);
    expect(amountWritten("1tr2", "tiền điện 1tr2")).toBe(true);
    expect(amountWritten("50.000", "phở 50.000")).toBe(true);
    expect(amountWritten("50k", "ăn sáng")).toBe(false);
    expect(amountWritten("500k", "phở 50k")).toBe(false);
    expect(amountWritten("", "phở 50k")).toBe(false);
  });

  it("knows whether the user named a sheet", () => {
    expect(sheetNamed("Chuyến Đà Nẵng", "vào sổ Đà Nẵng: vé 300k")).toBe(true);
    expect(sheetNamed("Chuyến Đà Nẵng", "chuyen da nang taxi 150k")).toBe(true);
    expect(sheetNamed("Cá nhân", "sổ cá nhân: gửi xe 5k")).toBe(true);
    expect(sheetNamed("Cá nhân", "phở 40k")).toBe(false);
    expect(sheetNamed("Chuyến Đà Nẵng", "chuyến này vui")).toBe(false);
    expect(sheetNamed("Chi tiêu chung", "chi tiêu hôm nay 50k")).toBe(false);
  });
});
