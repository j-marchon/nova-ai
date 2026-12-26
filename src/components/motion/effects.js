import { flushSync } from "react-dom";
import { layoutRect, toLayout } from "../../lib/uiScale.js";
import { enter, MOTION, motionMode } from "./runtime.js";

/* Nova's own moments (motion.md). Each does the right thing in Calm and Off
   by itself, costs nothing once it is over, and never delays what it goes
   with: callers change their state first, or right after calling. */

const full = () => motionMode() === "full" && document.visibilityState !== "hidden";
const weak = () => !!document.documentElement.dataset.weak;
const wide = () => !!window.matchMedia?.("(min-width: 1024px)").matches;

// One level deeper inside a panel or a phone page (Settings to a section,
// This chat to one of its rows): the new content slides in 24 px, from the
// left when `back`. Call it on the content once it has changed.
export function pageSlide(el, { back = false } = {}) {
  if (!el) return;
  enter(el, { x: back ? -24 : 24, y: 0, duration: back ? .2 : MOTION.transition, ease: MOTION.drawer });
  /* the short blur is for desktop panels: on a phone it repaints the page */
  if (full() && wide() && !weak()) el.animate?.([{ filter: "blur(4px)" }, { filter: "blur(0)" }], { duration: 120, easing: "ease-out" });
}

// A pop-up that belongs to a button grows out of it. `anchor` is the button's
// getBoundingClientRect(); without one it grows from its own middle, as a
// dialog does. The point stays set on the element, so closing it with
// tween(el, { opacity: 0, scale: .96, duration: .11 }) shrinks back there.
export function popFrom(el, anchor) {
  if (!el) return;
  let origin = "50% 50%";
  if (anchor) {
    const r = el.getBoundingClientRect();
    const at = (a, size, from, to) => Math.max(from, Math.min(to, a + size / 2)) - from;
    origin = `${toLayout(at(anchor.left, anchor.width, r.left, r.right))}px ${toLayout(at(anchor.top, anchor.height, r.top, r.bottom))}px`;
    el.style.transformOrigin = origin;
  }
  return enter(el, { y: 0, scale: .96, duration: anchor ? .16 : .22, origin });
}

// The tooltip (Tooltips.jsx) goes from one button to the next: from where it is
// drawn to its new place and width, and its words change on the way.
export function slideTip(el, from, to) {
  if (motionMode() === "off" || typeof el.animate !== "function") return null;
  for (const word of el.children) word.animate([{ opacity: 0 }, { opacity: 1 }], { duration: full() ? 160 : 100, easing: "ease-out" });
  if (!full()) return null;
  const at = ({ x, y, w }) => ({ translate: `${x}px ${y}px`, width: `${w}px` });
  return el.animate([at(from), at(to)], { duration: 180, easing: "cubic-bezier(.23, 1, .32, 1)" });
}

const passes = new WeakMap();
// Light runs once round the edge of a control: the main action was pressed, a
// chat opened, a reply has finished. The element must be able to hold a child
// and be positioned (relative, absolute or fixed).
export function lightPass(el) {
  if (!el?.isConnected || !full() || typeof el.animate !== "function") return;
  passes.get(el)?.();
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return;
  const layer = document.createElement("span"), light = document.createElement("i");
  /* a filled button is as bright as the light, so there it goes round outside */
  const out = el.matches("button, a");
  layer.className = "nv-pass"; if (out) { layer.dataset.out = "1"; layer.style.borderRadius = `calc(${getComputedStyle(el).borderTopLeftRadius} + 3px)`; }
  layer.setAttribute("aria-hidden", "true"); layer.dataset.motionGhost = "1";
  const size = Math.ceil(Math.hypot(w, h)) + 12;
  light.style.cssText = `width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px`;
  layer.append(light); el.append(layer);
  const turn = light.animate([{ transform: "rotate(-60deg)" }, { transform: "rotate(300deg)" }], { duration: 700, easing: "cubic-bezier(.45, .05, .35, 1)", fill: "both" });
  layer.animate([{ opacity: 0 }, { opacity: 1, offset: .18 }, { opacity: 1, offset: .65 }, { opacity: 0 }], { duration: 700, fill: "both" });
  const end = () => { layer.remove(); if (passes.get(el) === end) passes.delete(el); };
  turn.onfinish = end; turn.oncancel = end;
  passes.set(el, end);
}

// ---- the portrait travels ----
let armed = null;
let running = null;
const canMorph = () => typeof document.startViewTransition === "function" && full() && !running;

// The picture of the card or row being tapped: call it just before opening
// what it stands for. The next withMorph() carries it into the element marked
// data-morph-to.
export function morphFrom(el) { armed = el || null; }

// The shell wraps the state change of every navigation in this. With nothing
// to carry (or in Calm, Off, or an old WebView) `fn` simply runs, now.
// Otherwise it runs a frame later, once the picture has been taken, so what
// depends on the new page belongs inside `fn`. A new navigation ends one that
// is still running.
export function withMorph(fn) {
  const from = armed;
  armed = null;
  running?.skipTransition();
  running = null;
  if (!from?.isConnected || !from.getClientRects().length || !canMorph()) { fn(); return; }
  const root = document.documentElement;
  const radius = (el) => getComputedStyle(el).borderTopLeftRadius;
  const round = [radius(from)];
  root.dataset.morph = "1";
  from.style.viewTransitionName = "nv-morph";
  let to = null, ran = false, corners = null;
  const vt = document.startViewTransition(() => {
    ran = true;
    from.style.viewTransitionName = "";
    flushSync(fn);
    const marked = [...document.querySelectorAll("[data-morph-to]")].filter((el) => el.getClientRects().length);
    to = marked.find((el) => el !== from) || marked[0]; // React may have reused the very element
    if (!to) { vt.skipTransition(); return; }
    round[1] = radius(to);
    to.style.viewTransitionName = "nv-morph";
  });
  running = vt;
  const clean = () => {
    if (!ran) from.style.viewTransitionName = "";
    if (to) to.style.viewTransitionName = "";
    corners?.cancel();
    if (running && running !== vt) return;
    running = null;
    delete root.dataset.morph;
  };
  /* not custom properties on the root: those restyle every element of the page */
  vt.ready.then(() => { if (round[1]) corners = root.animate({ borderRadius: round }, { duration: 300, easing: "cubic-bezier(.32, .72, 0, 1)", fill: "both", pseudoElement: "::view-transition-image-pair(nv-morph)" }); }).catch(() => {});
  vt.finished.then(clean, clean);
}

// A deleted picture breaks into grains that fall faster and faster (the
// attached photo, a gallery photo, a background's preview; nothing else).
// `el` is the image, or a box holding it. Resolves when it is over, at once
// where it does not play; remove the picture then, or right after calling.
export function dissolve(el) {
  const img = el?.matches?.("img") ? el : el?.querySelector?.("img");
  if (!img || !full() || weak() || !img.complete || !img.naturalWidth) return Promise.resolve();
  const box = layoutRect(img.getBoundingClientRect());
  const { width: w, height: h } = box;
  if (w < 24 || h < 24) return Promise.resolve();
  const dpr = Math.min(2, devicePixelRatio || 1);
  const cell = Math.max(5, Math.sqrt((w * h) / 900) + .05);
  const cols = Math.floor(w / cell), rows = Math.floor(h / cell);
  const cw = Math.ceil((w / cols) * dpr) / dpr, ch = Math.ceil((h / rows) * dpr) / dpr; // whole pixels, or the seams show before anything falls
  const fall = Math.min(260, h * .6 + 90), side = 24;
  const photo = document.createElement("canvas"), stage = document.createElement("canvas");
  photo.width = w * dpr; photo.height = h * dpr;
  stage.width = (w + side * 2) * dpr; stage.height = (h + fall) * dpr;
  const ink = photo.getContext("2d"), ctx = stage.getContext("2d");
  if (!ink || !ctx) return Promise.resolve();
  /* the picture as it is framed: covering its box, its corners rounded */
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight) * dpr;
  const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
  const radius = parseFloat(getComputedStyle(img).borderTopLeftRadius) || parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  ink.beginPath(); ink.roundRect?.(0, 0, photo.width, photo.height, radius * dpr); if (ink.roundRect) ink.clip();
  try { ink.drawImage(img, (photo.width - iw) / 2, (photo.height - ih) / 2, iw, ih); } catch { return Promise.resolve(); }
  Object.assign(stage.style, { position: "fixed", left: `${box.left - side}px`, top: `${box.top}px`, width: `${w + side * 2}px`, height: `${h + fall}px`, pointerEvents: "none", zIndex: "90" });
  stage.setAttribute("aria-hidden", "true"); stage.dataset.motionGhost = "1";
  /* each grain lets go a little after the ones under it, and falls on its own */
  const grains = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) grains.push({ x: c * cw, y: r * ch, at: (1 - r / rows) * .28 + Math.random() * .16, drift: (Math.random() - .5) * 34, drop: .75 + Math.random() * .5, size: .35 + Math.random() * .35 });
  const draw = (t) => {
    ctx.clearRect(0, 0, stage.width, stage.height);
    for (const g of grains) {
      const p = Math.max(0, Math.min(1, (t - g.at) / (1 - g.at)));
      if (p >= 1) continue;
      const size = 1 - (1 - g.size) * Math.min(1, p * 2.2);
      ctx.globalAlpha = p < .45 ? 1 : 1 - (p - .45) / .55;
      ctx.drawImage(photo, g.x * dpr, g.y * dpr, cw * dpr, ch * dpr,
        (side + g.x + g.drift * p + cw * (1 - size) / 2) * dpr, (g.y + fall * g.drop * p * p + ch * (1 - size) / 2) * dpr, cw * size * dpr, ch * size * dpr);
    }
  };
  draw(0);
  document.body.append(stage);
  const was = el.style.visibility;
  el.style.visibility = "hidden";
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => {
      const t = (now - start) / 450;
      if (t < 1 && full()) { draw(Math.max(0, t)); requestAnimationFrame(step); return; }
      stage.remove();
      /* a picture that is still there afterwards (Undo) shows again */
      setTimeout(() => { el.style.visibility = was; }, 400);
      resolve();
    };
    requestAnimationFrame(step);
  });
}
