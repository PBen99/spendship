// A minimal History-API router: enough for a handful of pages without a dependency.
import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { reducedMotion } from "./motion";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

// How deep a page sits. An expense's pages live under its sheet, though their paths do not say so.
const depth = (path: string) => path.split("/").filter(Boolean).length + (path.startsWith("/expenses/") ? 1 : 0);
let shownPath = window.location.pathname;
let transitions = 0;

/**
 * Applies a location change (`change` updates the history, if needed) and re-renders, inside a view
 * transition when the path changes (spec 015): deeper slides forward, shallower slides back, same depth
 * (and top-level pages among themselves) cross-fades. Query-only changes and browsers without view transitions update at once.
 */
function update(to: string, change: () => void, animate: boolean) {
  const from = shownPath;
  const apply = () => {
    change();
    shownPath = window.location.pathname;
    notify();
  };
  if (!animate || to === from || !document.startViewTransition || reducedMotion()) return apply();
  const root = document.documentElement;
  // Top-level pages ("/", "/sheets", "/stats", …) are tabs of each other, so they cross-fade.
  const step = Math.max(depth(to), 1) - Math.max(depth(from), 1);
  root.dataset.nav = step > 0 ? "forward" : step < 0 ? "back" : "fade";
  const mine = ++transitions;
  document.startViewTransition(() => flushSync(apply)).finished.finally(() => {
    // A newer transition owns the direction now.
    if (mine === transitions) delete root.dataset.nav;
  });
}

window.addEventListener("popstate", (e) => {
  // iOS swipe-back already animated the change; do not add a second animation on top.
  update(window.location.pathname, () => {}, !(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition);
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function navigate(to: string, options: { replace?: boolean } = {}) {
  if (to === window.location.pathname + window.location.search) return;
  // The history changes inside the transition, so nothing renders the new page before the old one is captured.
  const path = new URL(to, window.location.href).pathname;
  update(path, () => window.history[options.replace ? "replaceState" : "pushState"](null, "", to), true);
}

export function useLocation(): { path: string; search: URLSearchParams } {
  const href = useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search);
  const url = new URL(href, window.location.origin);
  return { path: url.pathname, search: url.searchParams };
}

export function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  function handle(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  }
  return <a href={href} onClick={handle} {...rest} />;
}

/** Matches "/sheets/:id" style patterns against a path; returns the params or null. */
export function matchRoute(path: string, pattern: string): Record<string, string> | null {
  const have = path.split("/").filter(Boolean);
  const want = pattern.split("/").filter(Boolean);
  if (have.length !== want.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    const w = want[i]!;
    if (w.startsWith(":")) {
      try {
        params[w.slice(1)] = decodeURIComponent(have[i]!);
      } catch {
        return null;
      }
    } else if (w !== have[i]) return null;
  }
  return params;
}
