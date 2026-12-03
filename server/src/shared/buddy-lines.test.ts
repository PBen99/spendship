import { describe, expect, it } from "vitest";
import { CATEGORY_KEYS } from "./expense";
import {
  BANDS,
  BUDDY_EVENTS,
  BUDDY_ITEM_MAX,
  BUDDY_LINES,
  BUDDY_MAX_LENGTH,
  GENERAL_LINES,
  PERSONAS,
  PERSONA_IDS,
  bandOf,
  fillLine,
  linesFor,
  pickLine,
} from "./buddy-lines";

const ALL = [
  ...GENERAL_LINES,
  ...CATEGORY_KEYS.flatMap((c) => BANDS.flatMap((b) => BUDDY_LINES[c][b])),
  ...PERSONA_IDS.flatMap((id) => [
    ...PERSONAS[id].general,
    ...BANDS.flatMap((b) => PERSONAS[id].bands?.[b] ?? []),
    ...BUDDY_EVENTS.flatMap((ev) => PERSONAS[id].events[ev]),
    ...(PERSONAS[id].over?.lines ?? []),
    ...Object.values(PERSONAS[id].gentle ?? {}).flat(),
  ]),
];

describe("buddy lines (spec 016)", () => {
  it("has at least three lines per category and band, and five general lines", () => {
    expect(GENERAL_LINES.length).toBeGreaterThanOrEqual(5);
    for (const c of CATEGORY_KEYS) for (const b of BANDS) expect(BUDDY_LINES[c][b].length, `${c}/${b}`).toBeGreaterThanOrEqual(3);
  });

  it("gives every other personality three lines per band and three general lines", () => {
    for (const id of PERSONA_IDS) {
      const p = PERSONAS[id];
      expect(p.general.length, id).toBeGreaterThanOrEqual(3);
      for (const ev of BUDDY_EVENTS) {
        expect(p.events[ev].length, `${id}/${ev}`).toBeGreaterThanOrEqual(3);
        for (const line of p.events[ev]) expect(line, line).not.toMatch(/[{}]/);
      }
      if (p.bands) for (const b of BANDS) expect(p.bands[b].length, `${id}/${b}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("picks from the personality's own lines", () => {
    const e = { item: "Trà sữa", amount: 65_000, category: "food" as const };
    const sassy = [...PERSONAS.sassy.bands!.medium, ...PERSONAS.sassy.general];
    for (let i = 0; i < 20; i++) expect(sassy).toContain(pickLine(e, "sassy").template);
  });

  it("stays within the length limit even with the longest item and amount", () => {
    const longest = { item: "x".repeat(200), amount: 999_999_999_999, category: null, monthTotal: 999_999_999_999 };
    for (const line of ALL) expect(fillLine(line, longest).length, line).toBeLessThanOrEqual(BUDDY_MAX_LENGTH);
  });

  it("uses only known placeholders and at most one emoji", () => {
    for (const line of ALL) {
      expect(line.replace(/\{item\}|\{amount\}|\{total\}/g, "")).not.toMatch(/[{}]/);
      expect((line.match(/\p{Extended_Pictographic}/gu) ?? []).length).toBeLessThanOrEqual(1);
    }
  });

  it("keeps {total} to the lines for a month over the limit", () => {
    for (const id of PERSONA_IDS) {
      const p = PERSONAS[id];
      const elsewhere = [
        ...p.general,
        ...BANDS.flatMap((b) => p.bands?.[b] ?? []),
        ...Object.values(p.gentle ?? {}).flat(),
      ];
      for (const line of elsewhere) expect(line, line).not.toContain("{total}");
    }
    for (const line of [...GENERAL_LINES, ...CATEGORY_KEYS.flatMap((c) => BANDS.flatMap((b) => BUDDY_LINES[c][b]))]) {
      expect(line, line).not.toContain("{total}");
    }
  });

  describe("Mẹ đây (part D)", () => {
    const me = PERSONAS.meday;
    const shoes = { item: "Giày", amount: 65_000, category: "shopping" as const };

    it("has her own lines for a month over the limit and for health", () => {
      expect(me.over!.above).toBe(10_000_000);
      expect(me.over!.lines.length).toBeGreaterThanOrEqual(5);
      expect(me.gentle!.health!.length).toBeGreaterThanOrEqual(3);
    });

    it("is judged by the amount band up to the limit, or without a total", () => {
      const band = [...me.bands!.medium, ...me.general];
      expect(linesFor(shoes, "meday")).toEqual(band);
      expect(linesFor({ ...shoes, monthTotal: null }, "meday")).toEqual(band);
      expect(linesFor({ ...shoes, monthTotal: 10_000_000 }, "meday")).toEqual(band);
    });

    it("is at her harshest above the limit, whatever the amount", () => {
      expect(linesFor({ ...shoes, monthTotal: 10_000_001 }, "meday")).toEqual(me.over!.lines);
      expect(linesFor({ ...shoes, amount: 9_000, monthTotal: 30_000_000 }, "meday")).toEqual(me.over!.lines);
      expect(fillLine("{total} rồi, thêm {amount}", { ...shoes, monthTotal: 12_065_000 })).toBe("12.065.000 ₫ rồi, thêm 65.000 ₫");
    });

    it("spares health, even above the limit", () => {
      const pills = { item: "Thuốc", amount: 6_000_000, category: "health" as const, monthTotal: 30_000_000 };
      expect(linesFor(pills, "meday")).toEqual(me.gentle!.health);
    });

    it("leaves the other personalities alone", () => {
      const over = { ...shoes, monthTotal: 30_000_000 };
      expect(linesFor(over, "sassy")).toEqual([...PERSONAS.sassy.bands!.medium, ...PERSONAS.sassy.general]);
      expect(linesFor(over, "honho")).toEqual([...BUDDY_LINES.shopping.medium, ...GENERAL_LINES]);
    });
  });

  it("puts amounts in the right band", () => {
    expect(bandOf(49_999)).toBe("small");
    expect(bandOf(50_000)).toBe("medium");
    expect(bandOf(499_999)).toBe("medium");
    expect(bandOf(500_000)).toBe("large");
    expect(bandOf(4_999_999)).toBe("large");
    expect(bandOf(5_000_000)).toBe("huge");
  });

  it("fills placeholders and cuts a long item", () => {
    const text = fillLine("{item} {amount}", { item: "a".repeat(40), amount: 45_000, category: "food" });
    expect(text).toBe(`${"a".repeat(BUDDY_ITEM_MAX - 1)}… 45.000 ₫`);
  });

  it("picks a line of the category and band, never the previous one", () => {
    const e = { item: "Trà sữa", amount: 45_000, category: "food" as const };
    const fitting = [...BUDDY_LINES.food.small, ...GENERAL_LINES];
    let previous: string | null = null;
    for (let i = 0; i < 50; i++) {
      const { template } = pickLine(e, "honho", previous);
      expect(fitting).toContain(template);
      expect(template).not.toBe(previous);
      previous = template;
    }
  });
});
