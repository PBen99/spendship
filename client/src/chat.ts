// Adding expenses by chat (spec 024): the conversation, kept in memory only while the app is open,
// and the requests behind it. The floating buddy button opens and closes the panel.
import { useSyncExternalStore } from "react";
import { CHAT_MAX_LENGTH, CHAT_MAX_MESSAGES, PROPOSED_MAX, type ChatDraft, type Proposed, type ProposedState } from "@shared/chat";
import { formatMoney } from "@shared/money";
import type { Expense } from "@shared/types";
import { ApiError, api, failureText, fieldErrors, refreshAll } from "./api";
import { navigate } from "./router";

export type DraftState = "pending" | "saving" | "saved" | "dropped" | "edited" | "expired" | "failed";

export type ChatItem =
  | { key: number; kind: "user"; text: string }
  /** `local`: written by the app ("Đã lưu …", a network error), never sent back to the model. */
  | { key: number; kind: "assistant"; text: string; local?: boolean }
  | { key: number; kind: "draft"; draft: ChatDraft; state: DraftState; error: string | null; expense: Expense | null };

type ChatState = { open: boolean; busy: boolean; items: ChatItem[]; owner: string | null };

let state: ChatState = { open: false, busy: false, items: [], owner: null };
let nextKey = 1;
const listeners = new Set<() => void>();

function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

const add = (...items: ChatItem[]) => set({ items: [...state.items, ...items] });

function patchDraft(id: string, patch: Partial<Extract<ChatItem, { kind: "draft" }>>) {
  set({ items: state.items.map((it) => (it.kind === "draft" && it.draft.id === id ? { ...it, ...patch } : it)) });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const useChat = () => useSyncExternalStore(subscribe, () => state);
/** Only whether the panel is open, for the buddy button, which need not re-render on every message. */
export const useChatOpen = () => useSyncExternalStore(subscribe, () => state.open);

export const toggleChat = () => set({ open: !state.open });
export const closeChat = () => state.open && set({ open: false });

/** The conversation belongs to one signed-in user; another user (or none) starts over. */
export function chatOwner(userId: string | null) {
  if (state.owner !== userId) set({ owner: userId, items: [], open: false, busy: false });
}

type Turn = { role: "user" | "assistant"; content: string; proposed?: Proposed[] };

const OUTCOME: Record<DraftState, ProposedState> = {
  pending: "pending",
  saving: "pending",
  failed: "pending",
  saved: "saved",
  dropped: "dropped",
  edited: "dropped",
  expired: "dropped",
};

/**
 * The last turns as the server takes them. Cards go as `proposed` on the assistant's turn, with what
 * the user did with each, so the server can replay them as tool calls (written out as text, the
 * model copied the text instead of calling the tool). The app's own lines stay out.
 */
function history(): Turn[] {
  const out: Turn[] = [];
  for (const it of state.items) {
    if (it.kind === "assistant" && it.local) continue;
    const last = out[out.length - 1];
    if (it.kind === "user") out.push({ role: "user", content: cut(it.text) });
    else if (it.kind === "assistant") {
      if (last?.role === "assistant" && !last.proposed) last.content = cut(`${last.content} ${it.text}`);
      else out.push({ role: "assistant", content: cut(it.text) });
    } else {
      const card: Proposed = { sheet: it.draft.sheetName, item: it.draft.item, amount: formatMoney(it.draft.amount), state: OUTCOME[it.state] };
      if (last?.role === "assistant" && (last.proposed?.length ?? 0) < PROPOSED_MAX) last.proposed = [...(last.proposed ?? []), card];
      else out.push({ role: "assistant", content: "", proposed: [card] });
    }
  }
  return out.slice(-CHAT_MAX_MESSAGES);
}

const cut = (text: string) => [...text].slice(0, CHAT_MAX_LENGTH).join("");

export async function sendChat(text: string, currentSheetId: string | null) {
  const message = text.trim();
  if (message === "" || state.busy) return;
  add({ key: nextKey++, kind: "user", text: message });
  set({ busy: true });
  try {
    const res = await api<{ reply: string; drafts: ChatDraft[] }>("/api/chat", {
      method: "POST",
      body: { messages: history(), ...(currentSheetId ? { currentSheetId } : {}) },
    });
    const items: ChatItem[] = [];
    if (res.reply) items.push({ key: nextKey++, kind: "assistant", text: res.reply });
    for (const draft of res.drafts) items.push({ key: nextKey++, kind: "draft", draft, state: "pending", error: null, expense: null });
    add(...items);
  } catch (err) {
    add({ key: nextKey++, kind: "assistant", text: failureText(err), local: true });
  } finally {
    set({ busy: false });
  }
}

/** The server's reason for refusing a save: its field messages, its message, or the general one. */
function refusal(err: unknown): string {
  const fields = fieldErrors(err);
  if (fields) return Object.values(fields).join(" ");
  const message = err instanceof ApiError ? err.data?.message : undefined;
  return typeof message === "string" ? message : failureText(err);
}

export async function saveDraft(draft: ChatDraft) {
  patchDraft(draft.id, { state: "saving", error: null });
  try {
    const res = await api<{ expense: Expense }>(`/api/chat/drafts/${encodeURIComponent(draft.id)}/save`, { method: "POST" });
    patchDraft(draft.id, { state: "saved", expense: res.expense });
    add({ key: nextKey++, kind: "assistant", text: `Đã lưu ${draft.item} · ${formatMoney(draft.amount)}.`, local: true });
    refreshAll();
  } catch (err) {
    if (err instanceof ApiError && err.status === 410) patchDraft(draft.id, { state: "expired", error: null });
    else patchDraft(draft.id, { state: "failed", error: refusal(err) });
  }
}

/** "Hủy" and "Sửa" both drop the draft on the server; the card stays, greyed. */
export function dropDraft(draft: ChatDraft, as: "dropped" | "edited") {
  patchDraft(draft.id, { state: as, error: null });
  void api(`/api/chat/drafts/${encodeURIComponent(draft.id)}/drop`, { method: "POST" }).catch(() => {});
}

/** "Sửa": drops the draft, closes the chat and opens that sheet's expense form, which starts from the draft. */
export function editDraft(draft: ChatDraft) {
  dropDraft(draft, "edited");
  closeChat();
  navigate(`/sheets/${encodeURIComponent(draft.sheetId)}/expenses/new`, { state: { chatDraft: draft } });
}

/** The draft "Sửa" opened the current expense form with, if any (it travels in the history entry). */
export function draftInHistory(sheetId: string): ChatDraft | null {
  const draft = (window.history.state as { chatDraft?: ChatDraft } | null)?.chatDraft;
  return draft?.sheetId === sheetId ? draft : null;
}
