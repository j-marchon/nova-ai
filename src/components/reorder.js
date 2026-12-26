import { toLayout } from "../lib/uiScale.js";
import { gsap, MOTION, motionMode, set, settle, slideFrom, stop, tween } from "./motion/runtime.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/* ---------- putting a list or a grid in order by dragging ----------

   Hold a card still for a moment (or press its handle) and it lifts under
   the finger; the others make room; let go and it settles into the gap. A
   quick swipe never lifts anything, so the page still scrolls.

   The places are measured once, when the card lifts. After that everything
   moves by transform alone, and the real order changes once, on the drop. */

let lifting = false;
/* read by the tab swipe in App.jsx, so dragging a card sideways does not
   also change tabs */
export const isReordering = () => lifting;

const HOLD_MS = 380;
const SLOP = 10; // px a finger may wander before the hold counts as a scroll
const EDGE = 80; // px from the top or bottom of the view that scrolls it

const move = (list, from, to) => {
  const next = list.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

// Where each card sits when they stand in `order`. Cards of a grid take each
// other's places; rows of a list, which may differ in height, are stacked.
export function placesFor(ids, slots, order) {
  if (!slots.every((s) => s.left === slots[0].left)) return new Map(order.map((id, i) => [id, slots[i]]));
  const gap = slots[1] ? slots[1].top - slots[0].top - slots[0].h : 0;
  let top = slots[0].top;
  return new Map(order.map((id) => {
    const slot = slots[ids.indexOf(id)], place = { ...slot, top };
    top += slot.h + gap;
    return [id, place];
  }));
}

// The place in the order for the card lifted from `from`, or -1 to stay put:
// in a grid the slot under the finger, in a list past the middle of the next
// row. `at` is the finger and `top` the card's upper edge.
export function targetOf(slots, from, at, top) {
  if (!slots.every((s) => s.left === slots[0].left)) return slots.findIndex((r) => at.x >= r.left && at.x <= r.left + r.w && at.y >= r.top && at.y <= r.top + r.h);
  const bottom = top + slots[from].h;
  let to = from;
  slots.forEach((r, i) => {
    const middle = r.top + r.h / 2;
    if (i < from && top < middle) to = Math.min(to, i);
    if (i > from && bottom > middle) to = i;
  });
  return to;
}

const scrollerOf = (el) => {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement || document.documentElement;
};

export function useReorder({ ids, onReorder, enabled = true }) {
  const [liftedId, setLifted] = useState(null);
  const els = useRef(new Map());
  const g = useRef(null);
  const drop = useRef(null);

  /* the finger, as if the view had not scrolled since the lift */
  const finger = (s) => ({ x: s.x - s.shift.x, y: s.y - s.shift.y });
  /* the card under the finger, relative to the place it left */
  const place = (s) => {
    const at = finger(s);
    s.dx = at.x - s.grab.x;
    s.dy = at.y - s.grab.y;
    set(s.el, { x: toLayout(s.dx), y: toLayout(s.dy) });
  };

  const retarget = (s) => {
    const to = targetOf(s.slots, s.from, finger(s), s.slots[s.from].top + s.dy);
    if (to < 0 || to === s.to) return;
    s.to = to;
    s.order = move(s.ids, s.from, to);
    const places = placesFor(s.ids, s.slots, s.order);
    s.ids.forEach((id, i) => {
      if (id === s.id) return;
      const at = places.get(id), x = toLayout(at.left - s.slots[i].left), y = toLayout(at.top - s.slots[i].top);
      const was = s.gone.get(id) || { x: 0, y: 0 };
      if (was.x === x && was.y === y) return;
      s.gone.set(id, { x, y });
      tween(els.current.get(id), { x, y, duration: .22 });
    });
  };

  /* the drop: the new order is in the page, so each card is drawn where the
     drag left it and slides the rest of the way */
  useLayoutEffect(() => {
    const s = drop.current;
    if (!s) return;
    drop.current = null;
    els.current.forEach((el, id) => { if (s.seen.has(id)) { stop(el); set(el, { clearProps: "transform" }); } });
    const now = new Map([...els.current].filter(([id]) => s.seen.has(id)).map(([id, el]) => [id, el.getBoundingClientRect()]));
    now.forEach((r, id) => {
      const el = els.current.get(id), was = s.seen.get(id);
      const x = toLayout(was.left - r.left), y = toLayout(was.top - r.top);
      if (id !== s.id) { if (Math.abs(x) + Math.abs(y) >= .5) slideFrom(el, x, y, { duration: .22, ease: MOTION.ease }); return; }
      const down = () => { el.style.zIndex = ""; el.style.boxShadow = ""; };
      if (motionMode() !== "full") { down(); return; }
      set(el, { x, y, rotation: 1, scale: 1.02 });
      tween(el, { x: 0, y: 0, rotation: 0, scale: 1, duration: .22, clearProps: "transform", onComplete: down });
    });
  });

  const end = (commit) => {
    const s = g.current;
    if (!s) return;
    clearTimeout(s.timer);
    if (s.tick) gsap.ticker.remove(s.tick);
    window.removeEventListener("pointermove", s.onMove);
    window.removeEventListener("pointerup", s.onUp);
    window.removeEventListener("pointercancel", s.onCancel);
    document.removeEventListener("touchmove", s.onTouch);
    g.current = null;
    if (!s.active) return;
    lifting = false;
    /* the press that lifted the card must not also tap the button under it */
    if (s.moved || !s.handle) {
      const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener("click", eat, true);
      setTimeout(() => window.removeEventListener("click", eat, true), 350);
    }
    const seen = new Map();
    els.current.forEach((el, id) => { if (s.ids.includes(id)) seen.set(id, el.getBoundingClientRect()); });
    const slot = s.slots[s.from];
    seen.set(s.id, { left: slot.left + s.dx + s.shift.x, top: slot.top + s.dy + s.shift.y });
    drop.current = { id: s.id, seen };
    if (commit && s.to !== s.from) onReorder(s.order);
    setLifted(null);
  };

  useEffect(() => () => { end(false); els.current.forEach(stop); }, []);

  const lift = () => {
    const s = g.current;
    s.el = els.current.get(s.id);
    if (!s.el || ids.some((id) => !els.current.get(id))) { end(false); return; }
    s.active = true;
    lifting = true;
    s.ids = s.order = ids.slice();
    s.from = s.to = ids.indexOf(s.id);
    s.box = scrollerOf(s.el);
    for (const id of ids) settle(els.current.get(id));
    s.slots = ids.map((id) => {
      const r = els.current.get(id).getBoundingClientRect();
      return { left: Math.round(r.left), top: r.top, w: r.width, h: r.height };
    });
    const root = s.box === (document.scrollingElement || document.documentElement);
    const view = root ? { top: 0, bottom: window.innerHeight } : s.box.getBoundingClientRect();
    /* how far the view has scrolled since, read off the card's own container */
    const home = s.el.parentElement.getBoundingClientRect();
    let scrolled = s.box.scrollTop;
    s.shift = { x: 0, y: 0 };
    s.gone = new Map();
    s.grab = { x: s.x, y: s.y };
    s.dx = s.dy = 0;
    s.el.style.zIndex = "30";
    s.el.style.boxShadow = "none";
    if (motionMode() === "full") tween(s.el, { scale: 1.02, rotation: 1, duration: MOTION.feedback, overwrite: false });
    navigator.vibrate?.(12);
    setLifted(s.id);
    /* a finger resting near an edge scrolls the view */
    s.tick = () => {
      const by = !s.moved ? 0 : s.y < view.top + EDGE ? -(view.top + EDGE - s.y) / 4 : s.y > view.bottom - EDGE ? (s.y - (view.bottom - EDGE)) / 4 : 0;
      if (by) s.box.scrollTop += by;
      if (s.box.scrollTop === scrolled) return;
      scrolled = s.box.scrollTop;
      const now = s.el.parentElement.getBoundingClientRect();
      s.shift = { x: now.left - home.left, y: now.top - home.top };
      place(s);
      retarget(s);
    };
    gsap.ticker.add(s.tick);
  };

  const press = (id, handle) => (e) => {
    if (!enabled || g.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const s = { id, handle, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, active: false };
    s.onMove = (ev) => {
      s.x = ev.clientX;
      s.y = ev.clientY;
      if (!s.active) {
        if (Math.hypot(s.x - s.x0, s.y - s.y0) > SLOP) end(false);
        return;
      }
      s.moved = true;
      place(s);
      retarget(s);
    };
    s.onUp = () => end(true);
    s.onCancel = () => end(false);
    /* once lifted, the finger drags the card instead of the page */
    s.onTouch = (ev) => s.active && ev.cancelable && ev.preventDefault();
    g.current = s;
    window.addEventListener("pointermove", s.onMove);
    window.addEventListener("pointerup", s.onUp);
    window.addEventListener("pointercancel", s.onCancel);
    document.addEventListener("touchmove", s.onTouch, { passive: false });
    if (handle) lift();
    else s.timer = setTimeout(lift, HOLD_MS);
  };

  /* spread onto each card's wrapper: hold it to lift it */
  const item = (id) => ({
    ref: (el) => (el ? els.current.set(id, el) : els.current.delete(id)),
    onPointerDown: press(id, false),
    onContextMenu: (e) => enabled && e.preventDefault(),
    className: "nv-reorder relative",
    "data-lifted": liftedId === id ? "1" : undefined,
  });

  /* spread onto a grip inside the wrapper: it lifts at once */
  const handle = (id) => ({ onPointerDown: press(id, true), style: { touchAction: "none" } });

  return { order: ids, item, handle, lifted: liftedId != null };
}
