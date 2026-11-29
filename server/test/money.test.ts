import { describe, expect, it } from "vitest";
import {
  MAX_MINOR,
  formatAmount,
  formatMoney,
  isCurrency,
  parseAmount,
  percentChange,
  sumReady,
} from "../src/shared/money";

describe("money", () => {
  it("parses whole dong with or without grouping", () => {
    expect(parseAmount("48.000")).toEqual({ ok: true, minor: 48000 });
    expect(parseAmount("48000")).toEqual({ ok: true, minor: 48000 });
    expect(parseAmount(" 4.280.000 ")).toEqual({ ok: true, minor: 4280000 });
    expect(parseAmount("4 280 000")).toEqual({ ok: true, minor: 4280000 });
  });
  it("refuses decimals", () => {
    const error = "Số tiền không có phần lẻ.";
    expect(parseAmount("1,5")).toEqual({ ok: false, error });
    expect(parseAmount("1.5")).toEqual({ ok: false, error });
    expect(parseAmount("1.234,5")).toEqual({ ok: false, error });
  });
  it("refuses bad amounts", () => {
    expect(parseAmount("0")).toEqual({ ok: false, error: "Nhập số tiền lớn hơn 0." });
    expect(parseAmount("")).toEqual({ ok: false, error: "Nhập số tiền lớn hơn 0." });
    expect(parseAmount("1.2.3")).toEqual({ ok: false, error: "Nhập số tiền hợp lệ." });
    expect(parseAmount("abc")).toEqual({ ok: false, error: "Nhập số tiền hợp lệ." });
    expect(parseAmount("-5")).toEqual({ ok: false, error: "Nhập số tiền hợp lệ." });
  });
  it("respects the maximum", () => {
    expect(parseAmount(String(MAX_MINOR))).toEqual({ ok: true, minor: MAX_MINOR });
    expect(parseAmount(String(MAX_MINOR + 1))).toEqual({ ok: false, error: "Số tiền quá lớn." });
    expect(parseAmount("10000000000000")).toEqual({ ok: false, error: "Số tiền quá lớn." });
  });
  it("formats", () => {
    expect(formatAmount(4280000)).toBe("4.280.000");
    expect(formatMoney(4280000)).toBe("4.280.000 ₫");
    expect(formatMoney(0)).toBe("0 ₫");
    expect(formatMoney(999)).toBe("999 ₫");
  });
  it("knows only VND", () => {
    expect(isCurrency("VND")).toBe(true);
    expect(isCurrency("EUR")).toBe(false);
  });
  it("sums only ready", () => {
    expect(
      sumReady([
        { status: "ready", amount: 100, currency: "VND" },
        { status: "draft", amount: 50, currency: "VND" },
        { status: "void", amount: 70, currency: "VND" },
        { status: "ready", amount: 3650, currency: "VND" },
      ]),
    ).toEqual({ VND: 3750 });
  });
  it("computes percent change", () => {
    expect(percentChange(92, 100)).toBe("−8%");
    expect(percentChange(5, 0)).toBe("—");
    expect(percentChange(112, 100)).toBe("+12%");
    expect(percentChange(100, 100)).toBe("0%");
  });
});
