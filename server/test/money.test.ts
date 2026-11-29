import { describe, expect, it } from "vitest";
import {
  formatAmount,
  formatMoney,
  headlineCurrency,
  otherCurrencies,
  otherCurrenciesLine,
  parseAmount,
  percentChange,
  sumReady,
} from "../src/shared/money";

describe("money", () => {
  it("parses both decimal conventions", () => {
    expect(parseAmount("36.5", "EUR")).toEqual({ ok: true, minor: 3650 });
    expect(parseAmount("36,5", "EUR")).toEqual({ ok: true, minor: 3650 });
    expect(parseAmount("1,234", "EUR")).toEqual({ ok: true, minor: 123400 });
    expect(parseAmount("1.234,56", "EUR")).toEqual({ ok: true, minor: 123456 });
    expect(parseAmount("1,234.56", "USD")).toEqual({ ok: true, minor: 123456 });
    expect(parseAmount(" 4.280.000 ", "VND")).toEqual({ ok: true, minor: 4280000 });
  });
  it("refuses bad amounts", () => {
    expect(parseAmount("1.5", "VND")).toEqual({ ok: false, error: "VND has no decimals." });
    expect(parseAmount("0", "EUR")).toEqual({ ok: false, error: "Enter an amount above 0." });
    expect(parseAmount("", "VND")).toEqual({ ok: false, error: "Enter an amount above 0." });
    expect(parseAmount("1.234", "USD")).toEqual({ ok: true, minor: 123400 }); // 3 digits = grouping
    expect(parseAmount("1.2.3", "USD").ok).toBe(false);
    expect(parseAmount("abc", "USD").ok).toBe(false);
    expect(parseAmount("10000000000000", "VND")).toEqual({ ok: false, error: "Amount is too large." });
  });
  it("formats", () => {
    expect(formatMoney(4280000, "VND")).toBe("VND 4,280,000");
    expect(formatMoney(3650, "EUR")).toBe("EUR 36.50");
    expect(formatAmount(5, "USD")).toBe("0.05");
  });
  it("sums only ready, per currency", () => {
    expect(
      sumReady([
        { status: "ready", amount: 100, currency: "VND" },
        { status: "draft", amount: 50, currency: "VND" },
        { status: "void", amount: 70, currency: "EUR" },
        { status: "ready", amount: 3650, currency: "EUR" },
      ]),
    ).toEqual({ VND: 100, EUR: 3650 });
  });
  it("picks the headline and the rest", () => {
    expect(headlineCurrency({ EUR: 2, VND: 2 })).toBe("VND");
    expect(headlineCurrency({})).toBeNull();
    expect(otherCurrenciesLine(otherCurrencies({ VND: 1, EUR: 3650 }, "VND"))).toBe(
      "+ EUR 36.50 in another currency",
    );
    expect(otherCurrenciesLine(otherCurrencies({ VND: 1, EUR: 3650, USD: 1200 }, "VND"))).toBe(
      "+ EUR 36.50, USD 12.00 in other currencies",
    );
    expect(otherCurrenciesLine([])).toBe("");
    expect(percentChange(92, 100)).toBe("−8%");
    expect(percentChange(5, 0)).toBe("—");
    expect(percentChange(112, 100)).toBe("+12%");
    expect(percentChange(100, 100)).toBe("0%");
  });
});
