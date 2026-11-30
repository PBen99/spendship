import { describe, expect, it } from "vitest";
import { fewestTransfers, paymentLimit, validatePaymentBody, type Transfer } from "../src/shared/balances";

const b = (...xs: number[]) => xs.map((balance, i) => ({ id: `p${i}`, balance }));

function settle(list: { id: string; balance: number }[], ts: Transfer[]): number[] {
  const m = new Map(list.map((x) => [x.id, x.balance]));
  for (const t of ts) {
    m.set(t.from, m.get(t.from)! + t.amount);
    m.set(t.to, m.get(t.to)! - t.amount);
  }
  return [...m.values()];
}

describe("fewestTransfers", () => {
  it("finds fewer transfers than paying the largest debt first", () => {
    const list = b(4, 3, -3, -2, -2);
    const ts = fewestTransfers(list);
    expect(ts).toHaveLength(3);
    expect(settle(list, ts).every((x) => x === 0)).toBe(true);
    expect(ts.every((t) => t.amount > 0)).toBe(true);
  });

  it("is deterministic and skips people at zero", () => {
    const list = b(0, 300, -100, -200);
    expect(fewestTransfers(list)).toEqual(fewestTransfers(list));
    expect(fewestTransfers(list).some((t) => t.from === "p0" || t.to === "p0")).toBe(false);
    expect(fewestTransfers(list)).toEqual([
      { from: "p3", to: "p1", amount: 200 },
      { from: "p2", to: "p1", amount: 100 },
    ]);
    expect(fewestTransfers(b(0, 0))).toEqual([]);
    expect(fewestTransfers([])).toEqual([]);
  });

  it("handles 20 people quickly", () => {
    const xs = Array.from({ length: 19 }, (_, i) => (i % 2 ? 1000 * (i + 1) : -700 * (i + 1)));
    const list = b(...xs, -xs.reduce((s, x) => s + x, 0));
    const t0 = performance.now();
    const ts = fewestTransfers(list);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(settle(list, ts).every((x) => x === 0)).toBe(true);
    expect(ts.length).toBeLessThanOrEqual(19);
  });

  it("refuses balances that do not add up", () => {
    expect(() => fewestTransfers(b(1, -2))).toThrow();
  });
});

describe("payments", () => {
  it("payment limit", () => {
    expect(paymentLimit(-300, 500)).toBe(300);
    expect(paymentLimit(-300, 100)).toBe(100);
    expect(paymentLimit(200, 100)).toBe(0);
    expect(paymentLimit(-200, -100)).toBe(0);
  });

  it("validates payment bodies", () => {
    const ok = { from: "a", to: "b", amount: 1000, method: "cash", paidOn: "2026-11-30" };
    expect(validatePaymentBody(ok)).toEqual({
      ok: true,
      value: { from: "a", to: "b", amount: 1000, method: "cash", paidOn: "2026-11-30", note: null },
    });
    expect(validatePaymentBody({ ...ok, note: "  tiền phòng " })).toMatchObject({ ok: true, value: { note: "tiền phòng" } });
    expect(validatePaymentBody({ ...ok, to: "a" })).toMatchObject({ ok: false, errors: { to: "Chọn người trong sổ." } });
    expect(validatePaymentBody({ ...ok, from: "" })).toMatchObject({ ok: false, errors: { to: "Chọn người trong sổ." } });
    expect(validatePaymentBody({ ...ok, amount: 0 })).toMatchObject({ ok: false, errors: { amount: "Nhập số tiền lớn hơn 0." } });
    expect(validatePaymentBody({ ...ok, amount: 1.5 })).toMatchObject({ ok: false, errors: { amount: "Nhập số tiền lớn hơn 0." } });
    expect(validatePaymentBody({ ...ok, method: "card" })).toMatchObject({ ok: false, errors: { method: "Chọn cách trả." } });
    expect(validatePaymentBody({ ...ok, paidOn: "2026-02-30" })).toMatchObject({ ok: false, errors: { paidOn: "Nhập ngày hợp lệ." } });
    expect(validatePaymentBody({ ...ok, note: "x".repeat(501) })).toMatchObject({ ok: false, errors: { note: "Tối đa 500 ký tự." } });
  });
});
