import { describe, expect, it } from "vitest";
import { updatedTime } from "./dates";
import { expiresAt, isToken, linkActive, newToken, vietnamDayStart } from "./share-links";

const DAY = 24 * 60 * 60 * 1000;

describe("read-only links (spec 008)", () => {
  it("counts expiry from now", () => {
    expect(expiresAt("7d", 1000)).toBe(1000 + 7 * DAY);
    expect(expiresAt("30d", 1000)).toBe(1000 + 30 * DAY);
    expect(expiresAt("settled", 1000)).toBeNull();
  });

  it("knows when a link works", () => {
    const open = { expires_at: 2000, expires_settled: 0, revoked_at: null };
    expect(linkActive(open, 1999, false)).toBe(true);
    expect(linkActive(open, 2000, false)).toBe(false);
    expect(linkActive({ ...open, revoked_at: 5 }, 10, false)).toBe(false);
    const settle = { expires_at: null, expires_settled: 1, revoked_at: null };
    expect(linkActive(settle, 10, false)).toBe(true);
    expect(linkActive(settle, 10, true)).toBe(false);
  });

  it("starts the Vietnam day at 17:00 UTC", () => {
    expect(vietnamDayStart(Date.UTC(2026, 11, 1, 16, 59))).toBe(Date.UTC(2026, 10, 30, 17, 0));
    expect(vietnamDayStart(Date.UTC(2026, 11, 1, 17, 0))).toBe(Date.UTC(2026, 11, 1, 17, 0));
  });

  it("makes unguessable url-safe tokens", () => {
    const a = newToken();
    expect(isToken(a)).toBe(true);
    expect(newToken()).not.toBe(a);
    expect(isToken("short")).toBe(false);
    expect(isToken("a".repeat(21) + "/")).toBe(false);
  });

  it("says when a sheet was last updated", () => {
    const now = new Date(2026, 11, 2, 10, 0);
    expect(updatedTime(new Date(2026, 11, 2, 9, 12).getTime(), now)).toBe("hôm nay 9:12");
    expect(updatedTime(new Date(2026, 11, 1, 18, 20).getTime(), now)).toBe("hôm qua 18:20");
    expect(updatedTime(new Date(2026, 10, 3, 18, 5).getTime(), now)).toBe("3/11 18:05");
  });
});
