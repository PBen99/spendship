// Small motion helpers (spec 015). Every animation is skipped when the device asks for reduced motion.
import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@shared/money";

export function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  const [shown, setShown] = useState(() => lastShown.get(id) ?? value);
  const shownRef = useRef(shown);

  useEffect(() => {
    const from = shownRef.current;
    const set = (v: number) => {
      shownRef.current = v;
      lastShown.set(id, v);
      setShown(v);
    };
    if (from === value || reducedMotion()) {
      set(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      const eased = 1 - (1 - t) ** 3;
      set(t === 1 ? value : Math.round(from + (value - from) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      // Interrupted (unmount or a newer value): remember the target, not a half-way number.
      lastShown.set(id, value);
    };
  }, [id, value]);

  return (
    <>
      <span className="counting" aria-hidden="true">
        {format(shown)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
