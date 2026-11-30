// Small motion helpers (spec 015). Every animation is skipped when the device asks for reduced motion.
import { useLayoutEffect, useRef } from "react";
import { formatMoney } from "@shared/money";

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export function reducedMotion(): boolean {
  return reduceMotion.matches;
}

// The last value each amount showed, so an amount that remounts (after a reload or a month change)
// counts from where it was instead of jumping.
const lastShown = new Map<string, number>();

const COUNT_MS = 450;

/**
 * An amount that counts from its previous value to the new one. `id` names the amount across mounts;
 * the first time an id is shown its value appears directly. Screen readers only get the final value.
 */
export function AnimatedMoney({ id, value, format = formatMoney }: { id: string; value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);

  // The visible number is written straight to the DOM, so counting does not re-render React every frame.
  // A layout effect, so the starting number is in place before the first paint.
  useLayoutEffect(() => {
    const el = ref.current!;
    const from = lastShown.get(id) ?? value;
    let shown = from;
    const show = (n: number) => {
      shown = n;
      el.textContent = format(n);
    };
    if (from === value || reducedMotion()) {
      show(value);
      lastShown.set(id, value);
      return;
    }
    show(from);
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      show(Math.round(from + (value - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      // Interrupted by unmount or a newer value: the next count starts from what is on screen now.
      lastShown.set(id, shown);
    };
  }, [id, value, format]);

  return (
    <>
      <span ref={ref} className="counting" aria-hidden="true" />
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
