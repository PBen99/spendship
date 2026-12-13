// "Trợ lý vui vẻ" (spec 016): whether the buddy is on, where it sits, and what it last said. On/off and the
// position are kept in this browser only, like the theme (spec 012); comments last for the session.
import { useSyncExternalStore } from "react";
import {
  BUDDY_THINKING,
  DEFAULT_PERSONA,
  PERSONAS,
  isPersona,
  pickFrom,
  pickLine,
  type BuddyEvent,
  type BuddyExpense,
  type PersonaId,
} from "@shared/buddy-lines";
import { api } from "./api";
import { closeChat, toggleChat } from "./chat";

/**
 * Spec 024 pauses the comments (parts A–D) and the personalities: the button opens the chat instead.
 * Everything below stays; turning this back on brings them back.
 */
export const BUDDY_COMMENTS = false;

const ENABLED_KEY = "spendship-buddy";
const POSITION_KEY = "spendship-buddy-position";
const PERSONA_KEY = "spendship-buddy-persona";

export type BuddyPosition = { side: "left" | "right"; y: number };
const FIRST_POSITION: BuddyPosition = { side: "right", y: 0.6 };

export type BuddyState = {
  enabled: boolean;
  persona: PersonaId;
  position: BuddyPosition;
  /** The text in the speech bubble, or null when it is closed; BUDDY_THINKING while an AI comment is on its way. */
  bubble: string | null;
  /** Bumped every time the bubble opens, so it restarts its timer even with the same text. */
  seq: number;
  /** The last comment on an expense in this session (the greeting does not count). */
  lastComment: string | null;
};

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === "on";
  } catch {
    return false;
  }
}

function readPersona(): PersonaId {
  try {
    const v = localStorage.getItem(PERSONA_KEY);
    return isPersona(v) ? v : DEFAULT_PERSONA;
  } catch {
    return DEFAULT_PERSONA;
  }
}

function readPosition(): BuddyPosition {
  try {
    const raw = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null") as Partial<BuddyPosition> | null;
    if (raw && (raw.side === "left" || raw.side === "right") && typeof raw.y === "number" && raw.y >= 0 && raw.y <= 1) {
      return { side: raw.side, y: raw.y };
    }
  } catch {
    // Missing, malformed or blocked: start from the first position.
  }
  return FIRST_POSITION;
}

let state: BuddyState = { enabled: readEnabled(), persona: readPersona(), position: readPosition(), bubble: null, seq: 0, lastComment: null };

/** The bubble is showing "Đang nghĩ…" (part B). */
export const isThinking = (s: BuddyState) => s.bubble === BUDDY_THINKING;
let lastTemplate: string | null = null;
/** Bumped for every comment asked for, so an older answer arriving late is dropped. */
let ticket = 0;
/**
 * Comments on opening a sheet, an expense, Statistics or saving an edit are light extras. After any
 * comment the buddy waits a random 10–20 seconds before the next one, so it does not talk on a fixed beat.
 */
const NOTICE_COOLDOWN_MIN_MS = 10_000;
const NOTICE_COOLDOWN_MAX_MS = 20_000;
let quietUntil = 0;

function startCooldown() {
  quietUntil = Date.now() + NOTICE_COOLDOWN_MIN_MS + Math.random() * (NOTICE_COOLDOWN_MAX_MS - NOTICE_COOLDOWN_MIN_MS);
}
const listeners = new Set<() => void>();

function set(patch: Partial<BuddyState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the change lasts until the page reloads.
  }
}

// Another tab turned the buddy on or off, or moved it.
addEventListener("storage", (e) => {
  if (e.key === ENABLED_KEY) set({ enabled: readEnabled(), bubble: null });
  if (e.key === POSITION_KEY) set({ position: readPosition() });
  if (e.key === PERSONA_KEY) set({ persona: readPersona(), lastComment: null });
});

export function setBuddyEnabled(on: boolean) {
  store(ENABLED_KEY, on ? "on" : null);
  if (!on) closeChat();
  set({ enabled: on, bubble: on && BUDDY_COMMENTS ? greeting() : null, seq: state.seq + 1 });
}

/** The face on the button: the chosen personality, or Hớn Hở while personalities are paused. */
export const buddyFace = (s: BuddyState): PersonaId => (BUDDY_COMMENTS ? s.persona : DEFAULT_PERSONA);

const greeting = (persona: PersonaId = state.persona) => PERSONAS[persona].greeting;

/** Picks a personality; the new one greets at once, and the last comment (in the old voice) is forgotten. */
export function setBuddyPersona(persona: PersonaId) {
  store(PERSONA_KEY, persona === DEFAULT_PERSONA ? null : persona);
  lastTemplate = null;
  set({ persona, lastComment: null, bubble: state.enabled ? greeting(persona) : null, seq: state.seq + 1 });
}

export function setBuddyPosition(position: BuddyPosition) {
  store(POSITION_KEY, JSON.stringify(position));
  set({ position });
}

/** A tap on the button: closes an open bubble, otherwise shows the last comment again, or the greeting. */
export function buddyTap() {
  if (!BUDDY_COMMENTS) return toggleChat();
  if (state.bubble !== null) set({ bubble: null });
  else set({ bubble: state.lastComment ?? greeting(), seq: state.seq + 1 });
}

export function closeBuddyBubble() {
  if (state.bubble !== null) set({ bubble: null });
}

/**
 * Comment on an expense the user just created as "Đã chốt". Does nothing while the buddy is off.
 * The server answers with an AI comment or a line from the list; offline, the client picks from the list.
 */
export async function buddyReactTo(expense: BuddyExpense & { id: string }) {
  if (!state.enabled || !BUDDY_COMMENTS) return;
  const mine = ++ticket;
  const persona = state.persona;
  startCooldown();
  set({ bubble: BUDDY_THINKING, seq: state.seq + 1 });
  let text: string;
  try {
    text = (await api<{ text: string }>("/api/buddy/comment", { method: "POST", body: { expenseId: expense.id, persona } })).text;
  } catch {
    const line = pickLine(expense, persona, lastTemplate);
    lastTemplate = line.template;
    text = line.text;
  }
  if (mine !== ticket || !state.enabled || state.persona !== persona) return;
  // Closed while waiting: keep the comment for the next tap instead of opening the bubble again.
  if (isThinking(state)) set({ bubble: text, lastComment: text, seq: state.seq + 1 });
  else set({ lastComment: text });
}

/**
 * A short comment on something the user did (opened a sheet, an expense or Statistics, saved an edit). Skipped while
 * the buddy is off, while the bubble is open or waiting, and within the cooldown of the last comment.
 */
export function buddyNotice(event: BuddyEvent) {
  if (!state.enabled || !BUDDY_COMMENTS || state.bubble !== null || Date.now() < quietUntil) return;
  const text = pickFrom(PERSONAS[state.persona].events[event], lastTemplate);
  lastTemplate = text;
  startCooldown();
  set({ bubble: text, lastComment: text, seq: state.seq + 1 });
}

export function useBuddy(): BuddyState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
