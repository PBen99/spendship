// A minimal History-API router: enough for a handful of pages without a dependency.
import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { reducedMotion } from "./motion";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

// How deep a page sits in the app, for the direction of page transitions. App supplies it from its routes.
let levelOf: (path: string) => number = () => 0;
export function setPageLevels(resolve: (path: string) => number) {
  levelOf = resolve;
}
let shownPath = window.location.pathname;

/**
 * Applies a location change (`change` updates the history, if needed) and re-renders, inside a view
 * transition when the path changes (spec 015): deeper slides forward, shallower slides back, same level
 * cross-fades. Query-only changes and browsers without view transitions update at once.
 */
function update(to: string, change: () => void, animate: boolean) {
  const from = shownPath;
  const apply = () => {
    change();
    shownPath = window.location.pathname;
    notify();
  };
  if (!animate || to === from || !document.startViewTransition || reducedMotion()) return apply();
  // Read only by the ::view-transition-* rules, which exist only while a transition runs.
  const step = levelOf(to) - levelOf(from);
  document.documentElement.dataset.nav = step > 0 ? "forward" : step < 0 ? "back" : "fade";
  const transition = document.startViewTransition(() => flushSync(apply));
  // The page slides or fades in as a whole, so the list rows it brings arrive with it instead of rising
  // again. iOS Safari would otherwise start their entrance only after the transition: a visible flash.
  transition.updateCallbackDone.then(() => {
    for (const a of document.getAnimations()) if (a instanceof CSSAnimation && a.animationName === "row-in") a.finish();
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

/** Goes to `to`; `state` travels with that history entry (read it with `history.state`). */
export function navigate(to: string, options: { replace?: boolean; state?: unknown } = {}) {
  if (to === window.location.pathname + window.location.search) return;
  // The history changes inside the transition, so nothing renders the new page before the old one is captured.
  const path = new URL(to, window.location.href).pathname;
  update(path, () => window.history[options.replace ? "replaceState" : "pushState"](options.state ?? null, "", to), true);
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
