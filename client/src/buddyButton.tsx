// "Trợ lý vui" (spec 016): a floating button that can be dragged anywhere, glides to the nearest side,
// and shows short comments in a speech bubble.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { BUDDY_NAME } from "@shared/buddy-lines";
import { buddyTap, closeBuddyBubble, setBuddyPosition, useBuddy, type BuddyPosition } from "./buddy";
import { useLocation } from "./router";

const SIZE = 52;
const GAP = 8;
const DRAG_THRESHOLD = 6;
const BUBBLE_MS = 8000;

type Point = { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** Where the button may rest: inside the safe area (measured by `.buddy-bounds`) and above the bottom navigation. */
function measure(probe: HTMLElement): Bounds {
  const r = probe.getBoundingClientRect();
  let bottom = r.bottom;
  const nav = document.querySelector(".bottom-nav");
  if (nav) bottom = Math.min(bottom, nav.getBoundingClientRect().top - GAP);
  return { left: r.left, right: r.right, top: r.top, bottom: Math.max(bottom, r.top + SIZE) };
}

function place(position: BuddyPosition, b: Bounds): Point {
  const x = position.side === "left" ? b.left : b.right - SIZE;
  let y = b.top + position.y * (b.bottom - SIZE - b.top);
  // Never rest on the floating "add" button: move up just above it.
  const fab = document.querySelector(".fab")?.getBoundingClientRect();
  if (fab && x < fab.right + GAP && x + SIZE > fab.left - GAP && y < fab.bottom + GAP && y + SIZE > fab.top - GAP) {
    y = Math.max(b.top, fab.top - GAP - SIZE);
  }
  return { x, y };
}

export function Buddy() {
  const { enabled, position, bubble, seq } = useBuddy();
  const { path } = useLocation();
  const probe = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Point | null>(null);
  const press = useRef<{ id: number; start: Point; offset: Point; dragging: boolean } | null>(null);
  const justDragged = useRef(false);

  const relayout = useCallback(() => {
    if (probe.current) setSpot(place(position, measure(probe.current)));
  }, [position]);

  // Again after a page change: the new page's navigation and "add" button appear during its transition.
  useLayoutEffect(() => {
    if (!enabled) return;
    relayout();
    const frame = requestAnimationFrame(relayout);
    const late = setTimeout(relayout, 400);
    addEventListener("resize", relayout);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
      removeEventListener("resize", relayout);
    };
  }, [enabled, relayout, path]);

  useEffect(() => {
    if (bubble === null) return;
    const timer = setTimeout(closeBuddyBubble, BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [bubble, seq]);

  if (!enabled) return null;

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (!spot || (e.pointerType === "mouse" && e.button !== 0)) return;
    // A drag does not always end with a click (touch never sends one after moving), so a flag left from
    // the last drag must not swallow this new press.
    justDragged.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = {
      id: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      offset: { x: e.clientX - spot.x, y: e.clientY - spot.y },
      dragging: false,
    };
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= DRAG_THRESHOLD) return;
      p.dragging = true;
      closeBuddyBubble();
    }
    setDrag({
      x: clamp(e.clientX - p.offset.x, 0, innerWidth - SIZE),
      y: clamp(e.clientY - p.offset.y, 0, innerHeight - SIZE),
    });
  }

  function onPointerEnd(e: PointerEvent<HTMLButtonElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (!p.dragging || !drag || !probe.current) {
      setDrag(null);
      return;
    }
    justDragged.current = true;
    const b = measure(probe.current);
    const side = drag.x + SIZE / 2 < (b.left + b.right) / 2 ? "left" : "right";
    const span = b.bottom - SIZE - b.top;
    setDrag(null);
    setBuddyPosition({ side, y: span > 0 ? clamp((drag.y - b.top) / span, 0, 1) : 0 });
  }

  function onClick() {
    // A drag ends with a click on the same button; it is not a tap.
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    buddyTap();
  }

  const at = drag ?? spot;
  const onLeft = at ? at.x + SIZE / 2 < innerWidth / 2 : false;
  const inUpperHalf = at ? at.y + SIZE / 2 < innerHeight / 2 : true;

  return (
    <>
      <div ref={probe} className="buddy-bounds" aria-hidden="true" />
      {at ? (
        <button
          type="button"
          className={drag ? "buddy dragging" : "buddy"}
          style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
          aria-label={`${BUDDY_NAME}. Kéo để di chuyển, chạm để xem lại bình luận.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClick={onClick}
        >
          <BuddyFace />
        </button>
      ) : null}
      {bubble !== null && at && !drag ? (
        <button
          type="button"
          className={`buddy-bubble ${onLeft ? "from-left" : "from-right"}`}
          style={{
            ...(onLeft ? { left: at.x + SIZE + GAP } : { right: innerWidth - at.x + GAP }),
            ...(inUpperHalf ? { top: at.y } : { bottom: innerHeight - at.y - SIZE }),
          }}
          aria-hidden="true"
          tabIndex={-1}
          onClick={closeBuddyBubble}
        >
          {bubble}
        </button>
      ) : null}
      <div className="sr-only" aria-live="polite">
        {bubble ?? ""}
      </div>
    </>
  );
}

/** A coin with a face, drawn in the app's icon style. */
function BuddyFace() {
  return (
    <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
      <circle cx="20" cy="20" r="16" fill="var(--primary-soft)" stroke="var(--primary)" strokeWidth="2.5" />
      <circle cx="20" cy="20" r="12" fill="none" stroke="var(--primary)" strokeOpacity=".35" strokeWidth="1.2" strokeDasharray="2 2.6" />
      <circle cx="15" cy="18" r="1.9" fill="var(--text)" />
      <circle cx="25" cy="18" r="1.9" fill="var(--text)" />
      <path d="M14.5 23.5q5.5 5 11 0" fill="none" stroke="var(--text)" strokeWidth="2" strokeLinecap="round" />
      <path d="M11 12.5a10 10 0 0 1 5-4" fill="none" stroke="var(--surface)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
