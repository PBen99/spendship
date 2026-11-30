import { describe, expect, it } from "vitest";
import { checkParticipantName, sheetKindLabel } from "../src/shared/participants";

describe("participant rules", () => {
  it("names clash without regard to case", () => {
    expect(checkParticipantName(" huy ", ["Huy"], 2)).toBe("huy đã có trong danh sách. Thêm họ hoặc biệt danh để phân biệt.");
    expect(checkParticipantName("HUY", ["Huy"], 2)).not.toBeNull();
    expect(checkParticipantName("Hùng", ["Hung"], 2)).toBeNull();
    expect(checkParticipantName("  ", [], 1)).toBe("Nhập tên thành viên.");
    expect(checkParticipantName("a".repeat(31), [], 1)).toBe("Tối đa 30 ký tự.");
    expect(checkParticipantName("An", [], 20)).toBe("Một sổ có tối đa 20 thành viên.");
  });
  it("kind label", () => {
    expect(sheetKindLabel(1)).toBe("Riêng tư");
    expect(sheetKindLabel(4)).toBe("Chung · 4 thành viên");
  });
});
