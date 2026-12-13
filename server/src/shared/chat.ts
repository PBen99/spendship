// Adding expenses by chat (spec 024): the facts the server decides itself instead of trusting the model.
// Pure TypeScript, no runtime-specific imports.
import type { Category } from "./expense";
import { searchKey } from "./friends";
import { MAX_AMOUNT } from "./money";

/** Limits of `POST /api/chat`, shared so the client never sends what the server refuses. */
export const CHAT_MAX_LENGTH = 500;
export const CHAT_MAX_MESSAGES = 10;
/** Cards one assistant turn may carry back as `proposed`. */
export const PROPOSED_MAX = 5;

export type Member = { id: string; name: string };

/** What the user did with a card: still waiting, saved, or dropped ("Hủy", "Sửa", expired). */
export type ProposedState = "pending" | "saved" | "dropped";

/** A card shown earlier, sent back with the assistant's turn so the model sees it as the tool call it was. */
export type Proposed = { sheet: string; item: string; amount: string; state: ProposedState };

const UNITS: Record<string, number> = {
  k: 1_000,
  nghin: 1_000,
  ngan: 1_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  cu: 1_000_000,
  lit: 1_000_000,
};

const CURRENCY_SUFFIX = /\s*(₫|đ|d|vnd|vnđ|dong|đồng)$/;

/** Lower case, no diacritics, single spaces, punctuation kept (amounts need "." and ","). */
function fold(s: string): string {
  return s
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * An amount as people type it in a chat, in whole đồng, or null when it is not one:
 * "50000", "50.000", "50k", "80 nghìn", "2 củ", "1tr2" (1.200.000), "1,5tr", "2.5k", with an optional
 * "đ" / "₫" / "vnd" after it. Before a unit "," and "." are a decimal point, and digits after the unit
 * continue it ("1tr2" = 1.2 triệu); without a unit "." only groups thousands.
 */
export function parseChatAmount(text: string): number | null {
  const s = fold(text).replace(CURRENCY_SUFFIX, "");
  const plain = /^(\d+|\d{1,3}(?:\.\d{3})+)$/.exec(s);
  if (plain) return checked(BigInt(plain[1].replace(/\./g, "")));

  const m = /^(\d+)(?:[.,](\d+))?\s*([a-z]+)\s*(\d+)?$/.exec(s);
  if (!m) return null;
  const [, whole, decimals, unit, after] = m;
  const multiplier = UNITS[unit];
  if (multiplier === undefined || (decimals !== undefined && after !== undefined)) return null;
  const fraction = decimals ?? after ?? "";
  const scale = 10n ** BigInt(fraction.length);
  const scaled = (BigInt(whole) * scale + BigInt(fraction || "0")) * BigInt(multiplier);
  if (scaled % scale !== 0n) return null;
  return checked(scaled / scale);
}

function checked(amount: bigint): number | null {
  return amount > 0n && amount <= BigInt(MAX_AMOUNT) ? Number(amount) : null;
}

/** Whether the number in an amount ("50" of "50k", "1" of "1tr2") is one the user wrote, so the model did not make it up. */
export function amountWritten(amount: string, userText: string): boolean {
  const lead = /\d+/.exec(amount)?.[0];
  if (!lead) return false;
  const numbers = searchKey(userText).match(/\d+/g) ?? [];
  return numbers.some((n) => n.replace(/^0+(?=\d)/, "") === lead.replace(/^0+(?=\d)/, ""));
}

const SHEET_WORDS_IGNORED = new Set(["so", "chuyen", "chi", "tieu", "cua", "toi", "minh", "nha", "cac", "va"]);

/**
 * Whether the user named a sheet: its whole name, or one of its words of three letters or more that
 * is not a common word ("sổ", "chuyến", "chi tiêu" …), appears in what the user wrote.
 */
export function sheetNamed(name: string, userText: string): boolean {
  const text = ` ${searchKey(userText)} `;
  const folded = searchKey(name);
  if (folded !== "" && text.includes(` ${folded} `)) return true;
  return folded.split(" ").some((w) => w.length >= 3 && !SHEET_WORDS_IGNORED.has(w) && text.includes(` ${w} `));
}

/**
 * Words that mean the user themself when naming who paid or who shares. Kinship words ("anh", "chị",
 * "em") are left out: they are also common names.
 */
const SELF = new Set(["toi", "minh", "ban"]);


export type Match<T> = { ok: true; value: T } | { ok: false; reason: "none" | "many" };

/** The one entry whose name folds to the same text; a "sổ" in front of a sheet name is ignored. */
export function matchName<T extends Member>(asked: string, entries: readonly T[], opts: { sheet?: boolean } = {}): Match<T> {
  const strip = (s: string) => (opts.sheet ? searchKey(s).replace(/^so /, "") : searchKey(s));
  const wanted = strip(asked);
  const found = entries.filter((e) => strip(e.name) === wanted);
  if (found.length === 1) return { ok: true, value: found[0] };
  return { ok: false, reason: found.length === 0 ? "none" : "many" };
}

/**
 * A member named in a chat: the user themself for "tôi", "mình", "Bạn" and the like, otherwise the
 * one member whose name matches. `members` are the sheet's active participants; `me` is the user's.
 */
export function matchMember(asked: string, members: readonly Member[], me: string): Match<string> {
  if (SELF.has(searchKey(asked))) return { ok: true, value: me };
  const found = matchName(asked, members);
  return found.ok ? { ok: true, value: found.value.id } : found;
}

/** An expense the chat proposes, as `POST /api/chat` returns it and the draft card shows it. */
export type ChatDraft = {
  id: string;
  sheetId: string;
  sheetName: string;
  item: string;
  amount: number;
  category: Category;
  spentOn: string;
  /** Shared sheets only (null on a personal one); the user's own participant is named "Bạn". */
  paidBy: Member | null;
  splitWith: Member[];
};
