import { MOTION, gsap, motionMode, set, stop, tween } from "./motion/runtime.js";
import { useSwipeAway } from "./motion/useSwipeAway.js";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RotateCcw } from "lucide-react";
import { dismissToast, leaveToasts, toastHome, toasts } from "../lib/toast.js";
import { Button } from "./ui.jsx";
import "./activity.css";

/* ---------- the toast deck ----------

   At the bottom of the page: above the phone's bar, or in the middle of the
   page column on a wide window. The toasts never spread out: they pile up as
   one deck, the newest in front and the older ones peeking out above it,
   smaller. A card is solid from its first frame to its last, so nothing
   shows through its text. Every toast goes by itself, Undo offers included
   (only the activity island stays): a small ring shows the time left, then
   the card drops off the screen. A finger on the front toast, or the
   keyboard on one of its buttons, holds it; a swipe sideways or down sends
   it away, a pull up springs back.

   `scene` is the page App shows. When it changes (another tab, or into or
   out of a chat) the deck slides away, so it never covers another screen.
   While a chat is open the deck sits in its notices, above the message box
   (toast.js toastHome). */
export const DEPTH = 3; /* cards drawn in the deck; the rest wait unseen */

function useKeyboardUp() {
  const [up, setUp] = useState(() => typeof document !== "undefined" && document.documentElement.dataset.kb === "1");
  useEffect(() => {
    const html = document.documentElement;
    const read = () => setUp(html.dataset.kb === "1");
    read();
    if (typeof MutationObserver === "undefined") return undefined;
    const watch = new MutationObserver(read);
    watch.observe(html, { attributes: true, attributeFilter: ["data-kb"] });
    return () => watch.disconnect();
  }, []);
  return up;
}

export function Toasts({ scene }) {
  const list = useSyncExternalStore(toasts.subscribe, toasts.get, toasts.get);
  const kb = useKeyboardUp();
  const seen = useRef(scene);
  useEffect(() => {
    if (seen.current === scene) return;
    seen.current = scene;
    leaveToasts();
  }, [scene]);
  const dock = useSyncExternalStore(toastHome.subscribe, toastHome.get, toastHome.get);
  const newest = [...list].reverse();
  const drawn = kb ? 1 : DEPTH;
  if (dock && !list.length) return null;

  const deck = (
    <div className={`nv-toasts ${dock ? "nv-toasts-dock" : ""}`} role="status" aria-live="polite">
      <div className="nv-toast-deck">
        {newest.map((t, i) => (
          <Layer key={t.id} depth={i} hidden={i >= drawn} docked={!!dock}>
            <Toast t={t} top={i === 0} docked={!!dock} />
          </Layer>
        ))}
      </div>
    </div>
  );
  return dock ? createPortal(deck, dock) : deck;
}

/* One card's place in the deck. The front one sits in the flow and gives the
   deck its height; the ones behind fill that same box, pushed up a little
   and shrunk, so only their upper edge shows. A change of place (the front
   one went) moves it forward. */
const place = (d) => ({ y: d * -7, scale: 1 - d * .05 });
/* from under the edge of the screen, or a short way over the message box */
const BELOW = 140;

function Layer({ depth, hidden, docked, children }) {
  const el = useRef(null);
  const was = useRef(null);
  useLayoutEffect(() => {
    const node = el.current;
    const to = place(Math.min(depth, DEPTH - 1));
    if (was.current == null) {
      was.current = depth;
      if (depth === 0 && motionMode() === "full") {
        set(node, { y: docked ? 14 : BELOW, scale: docked ? .96 : 1 });
        tween(node, { ...to, duration: MOTION.transition });
      } else set(node, to);
      return;
    }
    if (was.current === depth) return;
    was.current = depth;
    tween(node, { ...to, duration: MOTION.transition });
  }, [depth]);
  useEffect(() => () => stop(el.current), []);

  const top = depth === 0;
  return (
    <div
      ref={el}
      className={`nv-toast-layer ${top ? "" : "nv-toast-under"}`}
      style={{ zIndex: 40 - depth, visibility: hidden ? "hidden" : undefined, transformOrigin: "50% 0" }}
      aria-hidden={top ? undefined : "true"}
      inert={top ? undefined : true}
    >
      {children}
    </div>
  );
}

/* The countdown ring: one GSAP tween over t.ms is both the clock and the
   picture. It drains the ring; when it ends the toast drops away. Holding
   pauses it. Only Full motion drains; Calm, Off and reduced motion keep the
   ring still, and the clock runs all the same. The tween is not tracked, so a change of motion setting
   (which completes tracked tweens) does not end the toast. */
const R = 8;
const C = 2 * Math.PI * R;

function Countdown({ arc, size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r={R} stroke="currentColor" strokeOpacity=".2" strokeWidth="2" />
      <circle ref={arc} cx="10" cy="10" r={R} stroke="currentColor" strokeWidth="2" strokeLinecap="round"
        strokeDasharray={C} strokeDashoffset="0" transform="rotate(-90 10 10)" />
    </svg>
  );
}

function Toast({ t, top, docked }) {
  const el = useRef(null);
  const arc = useRef(null);
  const clock = useRef(null);
  const gone = useRef(false);

  /* down and away, then out of the store */
  const leave = () => {
    if (gone.current) return;
    gone.current = true;
    clock.current?.kill(); clock.current = null;
    tween(el.current, { ...(docked || motionMode() !== "full" ? { y: 8, opacity: 0 } : { y: BELOW }), duration: MOTION.exit, ease: MOTION.leave, onComplete: () => dismissToast(t.id) });
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  useEffect(() => {
    const left = { p: 0 };
    const draw = () => arc.current?.setAttribute("stroke-dashoffset", String(motionMode() === "full" ? C * left.p : 0));
    clock.current = gsap.to(left, { p: 1, duration: t.ms / 1000, ease: "none", data: "toast-clock", onUpdate: draw, onComplete: () => leaveRef.current() });
    const target = el.current;
    return () => { clock.current?.kill(); clock.current = null; stop(target); };
  }, [t.id, t.ms]);

  useEffect(() => { if (t.leaving) leaveRef.current(); }, [t.leaving]);

  const swipe = useSwipeAway(el, {
    left: true, right: true, up: true, down: true,
    ignore: "button",
    enabled: top,
    onHold: (held) => { if (held) clock.current?.pause(); else clock.current?.resume(); },
    onDismiss: () => { gone.current = true; clock.current?.kill(); clock.current = null; dismissToast(t.id); },
  });

  return (
    <div
      ref={el}
      {...swipe}
      /* a keyboard reaching for Undo is not raced by the clock */
      onFocus={(e) => { if (e.target.matches(":focus-visible")) clock.current?.pause(); }}
      onBlur={() => clock.current?.resume()}
      className={`nv-frost nv-toast pointer-events-auto flex items-center gap-1 pl-4 pr-1.5 py-1.5 min-h-[48px] touch-none select-none ${t.tone === "warn" ? "border-l-2" : ""}`}
      style={t.tone === "warn" ? { borderLeftColor: "var(--nv-ink)" } : undefined}
      data-noswipe
    >
      <p className="flex-1 min-w-0 text-sm text-zinc-200 py-1.5">{t.text}</p>
      {t.undo && (
        <Button
          variant="ghost"
          size="sm"
          icon={RotateCcw}
          onClick={() => { t.undo(); gone.current = true; clock.current?.kill(); dismissToast(t.id); }}
          data-motion="spin"
          className="shrink-0"
          style={{ color: "var(--acc)" }}
        >
          Undo
        </Button>
      )}
      {t.action && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => { t.action.run(); gone.current = true; clock.current?.kill(); dismissToast(t.id); }}
          className="shrink-0"
          style={{ color: "var(--acc)" }}
        >
          {t.action.label}
        </Button>
      )}
      <span className="shrink-0 grid place-items-center w-6 h-6 mr-1 text-zinc-400"><Countdown arc={arc} size={18} /></span>
    </div>
  );
}
