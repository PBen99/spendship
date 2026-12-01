// "Trợ lý vui" (spec 016): whether the buddy is on, where it sits, and what it last said. On/off and the
// position are kept in this browser only, like the theme (spec 012); comments last for the session.
import { useSyncExternalStore } from "react";
import { BUDDY_GREETING, pickLine, type BuddyExpense } from "@shared/buddy-lines";

const ENABLED_KEY = "spendship-buddy";
const POSITION_KEY = "spendship-buddy-position";

export type BuddyPosition = { side: "left" | "right"; y: number };
const FIRST_POSITION: BuddyPosition = { side: "right", y: 0.6 };

export type BuddyState = {
  enabled: boolean;
  position: BuddyPosition;
  /** The text in the speech bubble, or null when it is closed. */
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

let state: BuddyState = { enabled: readEnabled(), position: readPosition(), bubble: null, seq: 0, lastComment: null };
let lastTemplate: string | null = null;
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
});

export function setBuddyEnabled(on: boolean) {
  store(ENABLED_KEY, on ? "on" : null);
  set({ enabled: on, bubble: on ? BUDDY_GREETING : null, seq: state.seq + 1 });
}

export function setBuddyPosition(position: BuddyPosition) {
  store(POSITION_KEY, JSON.stringify(position));
  set({ position });
}

/** A tap on the button: closes an open bubble, otherwise shows the last comment again, or the greeting. */
export function buddyTap() {
  if (state.bubble !== null) set({ bubble: null });
  else set({ bubble: state.lastComment ?? BUDDY_GREETING, seq: state.seq + 1 });
}

export function closeBuddyBubble() {
  if (state.bubble !== null) set({ bubble: null });
}

/** Comment on an expense the user just created as "Đã chốt". Does nothing while the buddy is off. */
export function buddyReactTo(expense: BuddyExpense) {
  if (!state.enabled) return;
  const { template, text } = pickLine(expense, lastTemplate);
  lastTemplate = template;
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
