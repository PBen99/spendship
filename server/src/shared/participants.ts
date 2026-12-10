export const MAX_PARTICIPANTS = 20;
export const MAX_PARTICIPANTS_MESSAGE = "Một sổ có tối đa 20 thành viên.";
export const MAX_NAME_LENGTH = 30;
export const PAYER_MESSAGE = "Chọn người trả.";

const length = (s: string) => [...s].length;

/** Two names clash when they match ignoring case and surrounding spaces; diacritics count. */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** `taken` holds the active participants' names, `count` the active participants including the owner. */
export function checkParticipantName(name: string, taken: readonly string[], count: number): string | null {
  const t = name.trim();
  if (t === "") return "Nhập tên thành viên.";
  if (length(t) > MAX_NAME_LENGTH) return "Tối đa 30 ký tự.";
  if (taken.some((n) => sameName(n, t))) return `${t} đã có trong danh sách. Thêm họ hoặc biệt danh để phân biệt.`;
  if (count >= MAX_PARTICIPANTS) return MAX_PARTICIPANTS_MESSAGE;
  return null;
}

export function sheetKindLabel(members: number): string {
  return members <= 1 ? "Riêng tư" : `Chung · ${members} thành viên`;
}
