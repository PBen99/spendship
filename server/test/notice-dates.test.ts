import { describe, expect, it } from "vitest";
import { noticeGroup, noticeTime } from "../src/shared/dates";

describe("notification times (spec 010)", () => {
  const now = new Date(2026, 10, 20, 15, 0); // Friday 20/11, local time
  const at = (d: number, h = 9, m = 5) => new Date(2026, 10, d, h, m).getTime();

  it("groups by local day", () => {
    expect(noticeGroup(at(20, 0, 1), now)).toBe("Hôm nay");
    expect(noticeGroup(at(19, 23, 59), now)).toBe("Hôm qua");
    expect(noticeGroup(at(18), now)).toBe("Trước đó");
  });

  it("shows the time today, the weekday this week, otherwise the date", () => {
    expect(noticeTime(at(20), now)).toBe("9:05");
    expect(noticeTime(at(19), now)).toBe("T5");
    expect(noticeTime(at(14, 0, 0), now)).toBe("T7");
    expect(noticeTime(at(13, 23, 0), now)).toBe("13/11");
  });
});
