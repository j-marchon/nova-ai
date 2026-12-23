import { useEffect, useRef } from "react";
import { toLayout } from "../../lib/uiScale.js";

/* ---------- following a reply as it is written ----------

   The one time the chat scrolls by itself: while a reply is being written,
   if the reply is in sight when it starts (you just sent, or you are near
   the end). It glides after the text on an easing curve that does not
   depend on frame rate, so bursts of text read as one smooth scroll. Any
   scroll of yours (a finger down, even just holding it, the wheel, a mouse
   press, scroll keys) lets go for the rest of the reply and nothing moves
   after. If you never touched it, the finished reply's top glides back
   into view, so you read it from its start. */
const EASE_MS = 220;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/* glide `el` each frame by step(dt) (the distance still to go, or null when
   there); any scroll of yours ends it. Returns the stop function. */
function glide(el, step, onStop) {
  let raf = 0;
  let last = performance.now();
  const off = [];
  const on = (type, fn) => { el.addEventListener(type, fn, { passive: true }); off.push(() => el.removeEventListener(type, fn, { passive: true })); };
  const stop = () => { cancelAnimationFrame(raf); off.forEach((f) => f()); off.length = 0; };
  const tick = (now) => {
    const dt = Math.min(64, now - last);
    last = now;
    const d = step(now);
    if (d == null) return stop();
    raf = requestAnimationFrame(tick);
    if (Math.abs(d) >= 0.5) el.scrollTop += Math.sign(d) * Math.max(0.5, Math.abs(d) * (1 - Math.exp(-dt / EASE_MS)));
  };
  raf = requestAnimationFrame(tick);
  /* a finger or the mouse held on the list, even without moving, takes over */
  const yours = () => { stop(); onStop?.(); };
  on("pointerdown", yours);
  on("touchstart", yours);
  on("wheel", yours);
  on("keydown", (e) => { if (SCROLL_KEYS.has(e.key)) yours(); });
  return stop;
}

export function useFollow(ref, active) {
  /* still following when the reply ends: only then does the view go to its top */
  const following = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const gap = () => el.scrollHeight - el.clientHeight - el.scrollTop;
    /* the reply bubble lands after your message is scrolled to, so "at the end" is a screen's worth */
    if (gap() > el.clientHeight) return;
    following.current = true;
    return glide(el, gap, () => { following.current = false; });
  }, [ref, active]);

  useEffect(() => {
    if (active || !following.current) return;
    following.current = false;
    const el = ref.current;
    if (!el) return;
    /* measured every frame, not one smooth scrollTo: the finished row replacing
       the streaming one moves things, and setting scrollTop (the row holder in
       ChatPage) cancels a browser smooth scroll halfway */
    const start = performance.now();
    const to = () => {
      const rows = el.querySelectorAll("[data-chat-message]");
      const reply = rows[rows.length - 1];
      if (!reply || reply.dataset.role === "user") return null;
      return toLayout(reply.getBoundingClientRect().top - el.getBoundingClientRect().top) - 12;
    };
    const first = to();
    if (first == null || first >= 0) return;
    return glide(el, (now) => {
      const d = to();
      return d == null || Math.abs(d) < 0.5 || now - start > 1500 || el.scrollTop + d < 0 ? null : d;
    });
  }, [ref, active]);
}
