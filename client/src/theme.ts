// The user's theme choice (spec 012), kept in this browser only. index.html applies it before the
// first paint with the same key and rules; this module changes it and follows the device for "system".
import { useSyncExternalStore } from "react";

export type ThemeChoice = "light" | "dark" | "system";

const KEY = "spendship-theme";
const ORDER: ThemeChoice[] = ["light", "dark", "system"];
export const THEME_LABELS: Record<ThemeChoice, string> = { light: "Sáng", dark: "Tối", system: "Theo hệ thống" };

const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function read(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

let choice = read();

function apply() {
  const dark = choice === "dark" || (choice === "system" && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

darkQuery.addEventListener("change", apply);
// Another tab changed the choice.
addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  choice = read();
  apply();
  listeners.forEach((l) => l());
});

export function nextTheme(current: ThemeChoice): ThemeChoice {
  return ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
}

export function setTheme(next: ThemeChoice) {
  choice = next;
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
  apply();
  listeners.forEach((l) => l());
}

export function useTheme(): ThemeChoice {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => choice,
  );
}
