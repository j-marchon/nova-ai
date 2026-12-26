import { gsap } from "gsap";

// A CSS cubic-bezier as a function of time, so GSAP and the Web Animations
// API draw the very same curves.
const bezier = (x1, y1, x2, y2) => {
  const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  return (x) => {
    if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 18; i++) { if (at(x1, x2, t) < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return at(y1, y2, t);
  };
};
// The three curves of the app (--ease-out, --ease-in-out, --ease-drawer):
// arrivals and answers, moving across the screen, whole pages and panels.
const CURVES = { nvOut: [.23, 1, .32, 1], nvInOut: [.77, 0, .175, 1], nvDrawer: [.32, .72, 0, 1] };
for (const [name, c] of Object.entries(CURVES)) gsap.registerEase(name, bezier(...c));

// Seconds. Out is always faster than in, and nothing bounces: `spring`,
// `bounce` and `leave` stay as names for older callers and are all ease-out.
export const MOTION = Object.freeze({
  press: .12, release: .16, hover: .14, feedback: .16, transition: .26, exit: .15, move: .3, stagger: .03, staggerCap: .21,
  ease: "nvOut", spring: "nvOut", bounce: "nvOut", leave: "nvOut", inOut: "nvInOut", drawer: "nvDrawer",
});

// One policy for every animation, including effects created outside React.
let preference = "full";
const active = new Set();
const listeners = new Set();
export const motionMode = () => {
  if (preference === "off" || typeof window === "undefined" || !window.matchMedia) return "off";
  return preference === "calm" || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "calm" : "full";
};
export function settleMotion() {
  for (const a of [...running]) a.finish();
  for (const tween of [...active]) {
    if (tween.repeat() === -1) tween.kill();
    else tween.progress(1);
  }
  active.clear();
  for (const notify of listeners) notify();
}
export function setMotionPreference(value) {
  preference = ["full", "calm", "off"].includes(value) ? value : "full";
  settleMotion();
}
export const onMotionChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function track(tween) {
  active.add(tween);
  const done = tween.eventCallback("onComplete");
  tween.eventCallback("onComplete", () => { active.delete(tween); done?.(); });
  const interrupt = tween.eventCallback("onInterrupt");
  tween.eventCallback("onInterrupt", () => { active.delete(tween); interrupt?.(); });
  return tween;
}
export function stop(target) { gsap.killTweensOf(target); cancelEntries(target); }
export function set(target, vars) { if (target) gsap.set(target, vars); }
export function tween(target, vars) {
  if (!target) { vars.onComplete?.(); return null; }
  const mode = motionMode();
  const next = { overwrite: "auto", ease: MOTION.ease, ...vars };
  if (mode === "off" || document.visibilityState === "hidden" || vars.duration === 0) {
    const { onComplete, duration, delay, ease, overwrite, ...values } = next;
    stop(target); gsap.set(target, values); onComplete?.(); return null;
  }
  if ("opacity" in vars) for (const el of elementsOf(target)) settleInto(el);
  if (mode === "calm") {
    for (const key of ["x", "y", "xPercent", "yPercent", "scale", "scaleX", "scaleY", "rotation", "height", "width", "scrollTop"]) {
      if (key in next) { gsap.set(target, { [key]: next[key] }); delete next[key]; }
    }
    next.duration = Math.min(next.duration ?? .1, .1); next.delay = 0;
  }
  return track(gsap.to(target, next));
}
// Arrivals (pages, tiles, rows, sheets) run on the Web Animations API, not
// GSAP. A GSAP tween reads each element's computed style to find where to
// start; a page arriving with dozens of tiles did that once per tile, each
// read forcing the whole page's style to be worked out again after the last
// tile's write. On a weak phone that was over a second of frozen screen per
// tab switch. A WAAPI keyframe animation of transform and opacity reads
// nothing and runs on the compositor, off the main thread, and leaves no
// inline style behind when it ends.
const ENTER = "nv-enter";
const EASES = {
  "expo.out": "cubic-bezier(0.16, 1, 0.3, 1)",
  "power2.out": "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
  "power3.out": "cubic-bezier(0.215, 0.61, 0.355, 1)",
  "power4.out": "cubic-bezier(0.165, 0.84, 0.44, 1)",
  "power2.in": "cubic-bezier(0.55, 0.085, 0.68, 0.53)",
  "sine.inOut": "cubic-bezier(0.37, 0, 0.63, 1)",
  none: "linear",
  ...Object.fromEntries(Object.entries(CURVES).map(([name, c]) => [name, `cubic-bezier(${c.join(", ")})`])),
};
const easeOf = (name) => EASES[name] || (typeof name === "string" && name.startsWith("cubic-bezier(") ? name : EASES.nvOut);
// A skin (src/skins/effects.js) may give arrivals its own character: a function
// from (element, the standard arrival) to the arrival to use. Off and Calm
// still apply on top, in enter().
let skinEntry = null;
export function setSkinEntry(fn) { skinEntry = typeof fn === "function" ? fn : null; }
export const skinEntryOf = (el, base) => (skinEntry ? skinEntry(el, base) || base : base);
const elementsOf = (target) => (target instanceof Element ? [target] : Array.isArray(target) ? target.filter((t) => t instanceof Element) : []);
// Each element's running arrival, looked up without getAnimations(), which
// forces a style recalculation of its own.
const entries = new WeakMap();
const running = new Set();
function cancelEntries(target, how = "cancel") {
  for (const el of elementsOf(target)) {
    const a = entries.get(el);
    if (!a) continue;
    entries.delete(el); running.delete(a);
    a[how]();
  }
}
// Where an arrival cut short is drawn now, worked out from its own progress:
// asking the page would force a style pass.
function cutShort(el) {
  const a = entries.get(el), from = a?.nvFrom;
  const p = from ? a.effect?.getComputedTiming?.().progress : null;
  if (p == null) return null;
  return { opacity: from.opacity + (1 - from.opacity) * p, x: from.x * (1 - p), y: from.y * (1 - p), scale: from.scale + (1 - from.scale) * p };
}
// A tween taking over from an arrival starts from there.
function settleInto(el) {
  const now = cutShort(el);
  if (now) { cancelEntries(el); gsap.set(el, now); }
}
// The handle a caller gets back: ended settled (progress(1)) or dropped (kill).
const handle = (anim) => ({
  progress(p) { if (p >= 1) anim.finish(); return this; },
  kill() { anim.cancel(); return this; },
  repeat: () => 0,
  then: (fn) => anim.finished.then(fn, () => {}),
});
// Something arrives: from a small offset or scale and no opacity to its place.
// Called again (or over a running tween) it carries on from where it is.
export function enter(target, { x = 0, y = 14, scale = 1, opacity = 0, delay = 0, duration = MOTION.transition, ease = MOTION.ease, origin } = {}) {
  if (!target || motionMode() === "off" || document.visibilityState === "hidden") return;
  const full = motionMode() === "full";
  /* no WAAPI (jsdom, a very old WebView): the GSAP tween it used to be */
  if (typeof target.animate !== "function") {
    gsap.set(target, { opacity, x: full ? x : 0, y: full ? y : 0, scale: full ? scale : 1, ...(full && origin ? { transformOrigin: origin } : {}) });
    return tween(target, { opacity: 1, x: 0, y: 0, scale: 1, duration, delay, ease, clearProps: "opacity,transform,transformOrigin" });
  }
  let from = cutShort(target), again = !!from;
  if (gsap.isTweening(target)) {
    from = { opacity: Number(gsap.getProperty(target, "opacity")), x: Number(gsap.getProperty(target, "x")), y: Number(gsap.getProperty(target, "y")), scale: Number(gsap.getProperty(target, "scaleX")) };
    again = true;
    gsap.killTweensOf(target); gsap.set(target, { clearProps: "opacity,transform" });
  }
  cancelEntries(target);
  from ||= { opacity, x, y, scale };
  if (!full) from = { opacity: from.opacity, x: 0, y: 0, scale: 1 };
  const moves = from.x || from.y || from.scale !== 1;
  const at = full && origin ? { transformOrigin: origin } : {};
  const anim = target.animate(
    [{ opacity: from.opacity, transform: moves ? `translate(${from.x}px, ${from.y}px) scale(${from.scale})` : "none", ...at }, { opacity: 1, transform: "none", ...at }],
    { duration: (full ? duration : Math.min(duration, .1)) * 1000, delay: (full && !again ? delay : 0) * 1000, easing: easeOf(ease), fill: "backwards" },
  );
  anim.id = ENTER; anim.nvFrom = from;
  entries.set(target, anim); running.add(anim);
  const done = () => { running.delete(anim); if (entries.get(target) === anim) entries.delete(target); };
  anim.onfinish = done; anim.oncancel = done;
  return handle(anim);
}

// An element the layout has just moved is drawn where it was (dx, dy layout px
// away) and slides into its place. `opacity` carries on an arrival it cut.
export function slideFrom(el, dx, dy, { opacity = 1, duration = MOTION.move, ease = MOTION.inOut } = {}) {
  if (!el || motionMode() !== "full" || document.visibilityState === "hidden") return;
  if (typeof el.animate === "function") return enter(el, { x: dx, y: dy, opacity, duration, ease });
  gsap.set(el, { x: dx, y: dy });
  return tween(el, { x: 0, y: 0, duration, ease, clearProps: "transform" });
}
// Ends whatever is moving `el` and says how solid it was, for slideFrom.
export function settle(el) {
  const opacity = cutShort(el)?.opacity ?? 1;
  if (entries.has(el) || gsap.isTweening(el)) { stop(el); gsap.set(el, { clearProps: "transform,opacity" }); }
  return opacity;
}

// The marker behind the chosen tab: put at `box` ({ x, y, w, h }, layout px in
// its row), or travelling there from where it is drawn now. It uses the
// translate and scale properties, so a skin's own move (transform) lies on top.
const placed = new WeakMap();
export function travelTo(el, box, { animate = true, duration = MOTION.move, ease = MOTION.inOut } = {}) {
  if (!el) return;
  const was = placed.get(el);
  let from = was?.box;
  const p = was?.anim?.playState === "running" ? was.anim.effect.getComputedTiming().progress : null;
  if (p != null) from = Object.fromEntries(Object.entries(was.box).map(([k, v]) => [k, was.from[k] + (v - was.from[k]) * p]));
  else if (from && Object.keys(box).every((k) => box[k] === from[k])) return;
  was?.anim?.cancel();
  const now = { box, from };
  placed.set(el, now);
  Object.assign(el.style, { translate: `${box.x}px ${box.y}px`, transformOrigin: "0 0", width: `${box.w}px` }, box.h ? { height: `${box.h}px` } : null);
  if (!animate || !from?.w || !box.w || motionMode() !== "full" || document.visibilityState === "hidden" || typeof el.animate !== "function") return;
  const anim = now.anim = el.animate([
    { translate: `${from.x}px ${from.y}px`, scale: `${from.w / box.w} ${box.h ? from.h / box.h : 1}` },
    { translate: `${box.x}px ${box.y}px`, scale: "1 1" },
  ], { duration: duration * 1000, easing: easeOf(ease) });
  running.add(anim);
  const done = () => running.delete(anim);
  anim.onfinish = done; anim.oncancel = done;
}

// Android's own curve for the keyboard (InsetsController: 285ms on
// PathInterpolator(0.2, 0, 0, 1)). The chat's dock rides it in index.css
// (--nv-kb-ease); content moved for the keyboard glides on it as well, so
// the two travel together, on the compositor.
// Nova hears the keyboard is going a few frames after it starts to drop,
// so whatever rides it down takes a shorter ride and lands with it
// (hideMs; --nv-kb-hide-ms).
export const KEYBOARD = Object.freeze({ ms: 285, hideMs: 220, ease: "cubic-bezier(0.2, 0, 0, 1)" });
const glides = new WeakMap();
// `el` has just been scrolled `dy` layout px (positive: its content went up)
// for the keyboard. It is drawn where it was and glides into its new place.
// A glide still running is folded in, so a second change never jumps. Off
// moves it at once; Calm keeps it, since it only follows the keyboard,
// which moves anyway. `add` lays the glide over a transform the element
// already has (a sheet arriving, or being dragged) instead of replacing it.
export function keyboardGlide(el, dy, { add = false, ms = KEYBOARD.ms } = {}) {
  if (!el || typeof el.animate !== "function" || motionMode() === "off" || document.visibilityState === "hidden") return;
  const prev = glides.get(el);
  let from = dy;
  if (prev && prev.playState === "running") {
    /* where it is drawn now: what is left of the last glide's offset */
    const p = prev.effect?.getComputedTiming?.().progress ?? 1;
    from += (prev.nvFrom || 0) * (1 - p);
    prev.cancel();
  }
  if (Math.abs(from) < .5) return;
  const anim = el.animate([{ transform: `translateY(${from}px)` }, { transform: "none" }], { duration: ms, easing: KEYBOARD.ease, composite: add ? "add" : "replace" });
  anim.nvFrom = from;
  glides.set(el, anim); running.add(anim);
  const done = () => { running.delete(anim); if (glides.get(el) === anim) glides.delete(el); };
  anim.onfinish = done; anim.oncancel = done;
}

// A small mark that has just changed its meaning (a tick, a filled heart)
// grows into place; Calm keeps only the fade.
export function pop(target, { from = .8, rotation = 0, y = 0, duration = .2, ease = MOTION.ease } = {}) {
  if (!target || motionMode() === "off" || document.visibilityState === "hidden") return;
  stop(target);
  if (motionMode() === "full") set(target, { scale: from, rotation, y, opacity: .4 });
  else set(target, { opacity: .5 });
  return tween(target, { scale: 1, rotation: 0, y: 0, opacity: 1, duration, ease, clearProps: "opacity,transform" });
}

// An icon replacing another in the same button: a scale and fade, never a
// blur (slow to paint on a weak phone, and one stopped partway stayed
// blurred for good).
export function blurSwap(target, { duration = .16 } = {}) {
  if (!target || motionMode() === "off" || document.visibilityState === "hidden") return;
  stop(target);
  set(target, { clearProps: "filter" });
  if (motionMode() === "full") set(target, { opacity: 0, scale: .8 });
  else set(target, { opacity: .3 });
  const clear = () => set(target, { clearProps: "opacity,transform" });
  return tween(target, { opacity: 1, scale: 1, duration, clearProps: "opacity,transform", onInterrupt: clear });
}

// State feedback never moves readable text or subscribes to streamed content.
export function respond(target, { icon = false } = {}) {
  if (!target || motionMode() === "off" || document.visibilityState === "hidden") return;
  stop(target);
  set(target, { opacity: .5, ...(icon && motionMode() === "full" ? { scale: .9 } : {}) });
  return tween(target, { opacity: 1, ...(icon ? { scale: 1 } : {}), duration: MOTION.feedback, clearProps: icon ? "opacity,transform" : "opacity" });
}
export function shake(target, { duration = .3, distance = 5 } = {}) {
  const mode = motionMode();
  if (!target || mode === "off" || document.visibilityState === "hidden") return;
  stop(target);
  if (mode === "calm") {
    set(target, { opacity: .75 });
    return tween(target, { opacity: 1, duration: .1, clearProps: "opacity" });
  }
  const animation = gsap.timeline({ defaults: { duration: duration / 5, ease: "none" } });
  animation.to(target, { x: -distance }).to(target, { x: distance })
    .to(target, { x: -distance }).to(target, { x: distance })
    .to(target, { x: 0, clearProps: "transform" });
  return track(animation);
}
export { gsap };
