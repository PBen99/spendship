// "Trợ lý vui vẻ" (spec 016): a floating button that can be dragged anywhere, glides to the nearest side,
// and shows short comments in a speech bubble.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { BUDDY_NAME } from "@shared/buddy-lines";
import { BUDDY_THINKING_WORD, type BuddyEvent } from "@shared/buddy-lines";
import {
  BUDDY_COMMENTS,
  buddyFace,
  buddyNotice,
  buddyTap,
  closeBuddyBubble,
  isThinking,
  setBuddyPosition,
  useBuddy,
  type BuddyPosition,
} from "./buddy";
import { PERSONA_FACES } from "./buddyFaces";
import { useChatOpen } from "./chat";
import { ChatPanel } from "./chatPanel";
import { useLocation } from "./router";

const SIZE = 52;
const GAP = 8;
const DRAG_THRESHOLD = 6;
const BUBBLE_MS = 8000;
/** How long the user has to stay on a page before the buddy says something about it. */
const DWELL_MS = 2000;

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

function place(position: BuddyPosition, b: Bounds, chatOpen: boolean): Point {
  const x = position.side === "left" ? b.left : b.right - SIZE;
  let y = b.top + position.y * (b.bottom - SIZE - b.top);
  // While the chat is open (spec 024) the button waits just above it instead of covering its messages.
  const panel = chatOpen ? document.querySelector<HTMLElement>(".chat-panel") : null;
  if (panel) return { x, y: Math.max(b.top, Math.min(y, innerHeight - panel.offsetHeight - GAP - SIZE)) };
  // Never rest on the floating "add" button: move up just above it.
  const fab = document.querySelector(".fab")?.getBoundingClientRect();
  if (fab && x < fab.right + GAP && x + SIZE > fab.left - GAP && y < fab.bottom + GAP && y + SIZE > fab.top - GAP) {
    y = Math.max(b.top, fab.top - GAP - SIZE);
  }
  return { x, y };
}

/** `event` is what the buddy may comment on for the current page (from the route table), if anything. */
export function Buddy({ event }: { event: BuddyEvent | null }) {
  const buddy = useBuddy();
  const { enabled, position, bubble, seq } = buddy;
  const persona = buddyFace(buddy);
  const thinking = isThinking(buddy);
  const { path } = useLocation();
  const chatOpen = useChatOpen();
  const probe = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Point | null>(null);
  const press = useRef<{ id: number; start: Point; offset: Point; dragging: boolean } | null>(null);
  const justDragged = useRef(false);

  const relayout = useCallback(() => {
    if (probe.current) setSpot(place(position, measure(probe.current), chatOpen));
  }, [position, chatOpen]);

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

  // The 8 seconds start when the comment arrives, not while "Đang nghĩ…" waits for it.
  // Only after the user stays on the page a moment; leaving earlier cancels it.
  useEffect(() => {
    if (!enabled || !event) return;
    const timer = setTimeout(() => buddyNotice(event), DWELL_MS);
    return () => clearTimeout(timer);
  }, [enabled, event, path]);

  useEffect(() => {
    if (bubble === null || thinking) return;
    const timer = setTimeout(closeBuddyBubble, BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [bubble, thinking, seq]);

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
      {BUDDY_COMMENTS ? null : <ChatPanel />}
      {at ? (
        <button
          type="button"
          className={drag ? "buddy dragging" : "buddy"}
          style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
          aria-label={`${BUDDY_NAME}. Kéo để di chuyển, ${BUDDY_COMMENTS ? "chạm để xem lại bình luận" : "chạm để thêm khoản chi bằng chat"}.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClick={onClick}
        >
          <img src={PERSONA_FACES[persona]} alt="" width={44} height={44} />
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
          {thinking ? (
            <>
              {BUDDY_THINKING_WORD}
              <span className="buddy-dots">
                <i>.</i>
                <i>.</i>
                <i>.</i>
              </span>
            </>
          ) : (
            bubble
          )}
        </button>
      ) : null}
      <div className="sr-only" aria-live="polite">
        {bubble ?? ""}
      </div>
    </>
  );
}
