import { layoutRect, layoutViewport, toLayout } from "../lib/uiScale.js";
import { Children, createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { blurSwap, MOTION, motionMode, set, stop, tween } from "./motion/runtime.js";
import { popFrom } from "./motion/effects.js";
import { useMotionValue } from "./motion/hooks.js";
import { useSelectionMarker, useWheelScroll } from "./motion/navigation.js";
import { createPortal, flushSync } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Pencil, Trash2, X } from "lucide-react";
import { Media } from "./media.jsx";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
import { SEEN_KEY, modelsSeen } from "../lib/api.js";

/* ============================================================
   basic components
   ============================================================ */

/* Without a picture it is an empty circle, never initials: the name shown
   beside it already says who it is. */
export function Avatar({ src, name, size = "w-12 h-12" }) {
  return (
    <div className={`${size} rounded-full overflow-hidden flex items-center justify-center shrink-0 select-none nv-hair`} style={{ background: "var(--nv-control-base)" }}>
      {/* at most 56px on screen: a 160px copy covers it at any phone density */}
      {src && <Media src={src} alt={name} thumb={160} className="w-full h-full object-cover" />}
    </div>
  );
}

/* A picture where there is one, nothing where there isn't: for the small
   ones sitting next to a name, where even an empty circle is just clutter. */
export const Pic = (p) => (p.src ? <Avatar {...p} /> : null);

/* The photo's way between its small picture (0) and its place (1): one
   transform that bends back up to 6 degrees halfway, while the small one's
   crop and corners open up. Null when the small one is not on screen. */
const BEND = [0, .17, .33, .5, .67, .83, 1];
function bendFrames(frame, from) {
  if (!from?.isConnected) return null;
  const t = layoutRect(from.getBoundingClientRect()), f = layoutRect(frame.getBoundingClientRect()), view = layoutViewport();
  if (!t.width || !f.width || !f.height || t.top + t.height < 0 || t.top > view.height || t.left + t.width < 0 || t.left > view.width) return null;
  const s = Math.max(t.width / f.width, t.height / f.height);
  const dx = t.left + t.width / 2 - f.left - f.width / 2, dy = t.top + t.height / 2 - f.top - f.height / 2;
  const cutX = (f.width - t.width / s) / 2, cutY = (f.height - t.height / s) / 2;
  const r = getComputedStyle(from).borderTopLeftRadius;
  const round = Math.min((parseFloat(r) || 0) * (r.endsWith("%") ? t.width / 100 : 1), t.width / 2) / s;
  return BEND.map((p) => {
    const q = 1 - p;
    return {
      offset: p,
      transform: `perspective(900px) translate(${dx * q}px, ${dy * q}px) rotateX(${(dy > 0 ? 6 : -6) * Math.sin(Math.PI * p)}deg) scale(${p + s * q})`,
      clipPath: `inset(${cutY * q}px ${cutX * q}px round ${24 * p + round * q}px)`,
    };
  });
}

/* the picture can be drawn, or has had long enough to try */
const pictureReady = (frame) => {
  const img = frame.querySelector("img"), video = frame.querySelector("video");
  const ready = img ? img.decode?.() : video && video.readyState < 2 ? new Promise((ok) => video.addEventListener("loadeddata", ok, { once: true })) : null;
  return Promise.race([Promise.resolve(ready).catch(() => {}), new Promise((ok) => setTimeout(ok, 400))]);
};

/* Where a leaving surface goes. In Calm it only fades: tween() would put it
   there at once, a jump just before the fade. */
const away = (to) => (motionMode() === "full" ? to : {});

/* A picture shown big over a dimmed page, like a contact photo, its name under
   it. Close, a tap beside it, Escape or back closes it.
   { src, name, onClose, from }: `from` is the small picture's element; the
   photo bends out of it and back into it. Without it, it simply appears. */
export function PhotoPopup({ src, name, onClose, from }) {
  const root = useRef(null), frame = useRef(null), scrim = useRef(null), closeBtn = useRef(null);
  const flight = useRef(null);
  const closing = useRef(false);
  const around = () => [scrim.current, ...root.current.querySelectorAll("[data-photo-side]")];
  const close = ({ instant } = {}) => {
    if (closing.current) return;
    closing.current = true;
    const el = frame.current;
    if (instant || !el || motionMode() === "off" || document.visibilityState === "hidden" || !el.animate) { onClose(); return; }
    for (const side of around()) tween(side, { opacity: 0, duration: MOTION.exit });
    const going = flight.current?.playState === "running" ? flight.current : null;
    const frames = going || motionMode() !== "full" ? null : bendFrames(el, from);
    if (going) going.updatePlaybackRate(-1.45); // caught on its way in: back from where it is
    else if (frames) flight.current = el.animate(frames, { duration: 220, direction: "reverse", easing: "cubic-bezier(.77, 0, .175, 1)", fill: "forwards" });
    else { tween(el, { opacity: 0, ...away({ scale: .96 }), duration: MOTION.exit, onComplete: onClose }); return; }
    flight.current.onfinish = () => onClose();
  };
  useBackLayer(close, () => root.current);
  useLayoutEffect(() => {
    const el = frame.current;
    if (motionMode() === "off" || !el.animate) return;
    let gone = false;
    const seen = from?.style.visibility;
    el.style.visibility = "hidden";
    for (const side of around()) side.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMode() === "full" ? 220 : 100, easing: "ease-out" });
    pictureReady(el).then(() => {
      if (gone || closing.current) return;
      el.style.visibility = "";
      const frames = motionMode() === "full" ? bendFrames(el, from) : null;
      if (!frames) { popFrom(el); return; }
      from.style.visibility = "hidden"; // it is the one that flew out
      const fly = flight.current = el.animate(frames, { duration: 320, easing: "cubic-bezier(.77, 0, .175, 1)", fill: "both" });
      fly.onfinish = () => fly.cancel(); // it is in its place: nothing left running
    });
    return () => { gone = true; if (from) from.style.visibility = seen; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* after useBackLayer, so the page is no longer inert when focus goes back */
  useReturnFocus(() => closeBtn.current);
  return createPortal(
    <div className="fixed inset-0 z-[60]" data-motion-hold="" onClick={(e) => e.stopPropagation()}>
      <div ref={scrim} className="nv-photo-scrim absolute inset-0" />
      <div ref={root} role="dialog" aria-modal="true" aria-label={name || "Picture"} tabIndex={-1} data-testid="photo-popup" onClick={() => close()} className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 outline-none">
        <div ref={frame} className="nv-photo" onClick={(e) => e.stopPropagation()}>
          <Media src={src} alt={name || ""} lazy={false} className="block max-w-[min(92vw,34rem)] max-h-[min(72dvh,34rem)] object-contain" />
        </div>
        {name && <p data-photo-side="" className="nv-photo-name nv-wide text-[17px] text-center">{name}</p>}
        <div data-photo-side="" className="absolute right-3" style={{ top: "calc(var(--sa-t) + 12px)" }}>
          <Button ref={closeBtn} type="button" icon={X} onClick={() => close()} aria-label="Close" className="w-9 px-0" style={{ background: "var(--nv-s2)" }} />
        </div>
      </div>
    </div>,
    document.querySelector(".nv-root") || document.body,
  );
}

/* Focus moves to what `target` gives while this is up, and back where it was afterwards. */
function useReturnFocus(target) {
  useEffect(() => {
    const before = document.activeElement;
    target()?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if ((!now || now === document.body || !now.isConnected) && before?.isConnected) before.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/* An avatar that opens its picture big when tapped (nothing without a picture) */
export function ZoomAvatar({ src, name, size, className = "" }) {
  const [from, setFrom] = useState(null);
  if (!src) return null;
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setFrom(e.currentTarget.firstElementChild); }} aria-label={`${name || "Picture"}, enlarge`} className={`relative shrink-0 rounded-full after:absolute after:-inset-1.5 after:content-[''] ${className}`}>
        <Avatar src={src} name={name} size={size} />
      </button>
      {from && <PhotoPopup src={src} name={name} from={from} onClose={() => setFrom(null)} />}
    </>
  );
}

/* A labelled field: { label, hint, children }. `hint` is one short line under it. */
export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="nv-label block mb-1.5">{label}</span>
      {children}
      {hint && <span className="nv-meta block mt-1.5">{hint}</span>}
    </label>
  );
}

/* the look of a text field (base.css paints its fill, edge and focus ring) */
export const inputCls = "nv-field ";

export function TextInput(props) {
  return <span className="relative block min-w-0 flex-1"><input {...props} className={inputCls + (props.className || "")} /></span>;
}

export function TextArea(props) {
  return <span className="relative block min-w-0"><textarea {...props} className={inputCls + "resize-y " + (props.className || "")} /></span>;
}

/* ---------- buttons ----------

   One button for the whole app, so heights, padding, radius, gaps and the
   icon/label centre line match everywhere. Looks come from the .nv-btn
   classes (styles/parts.css) and the --nv-btn-* tokens.

   variant: primary (the key colour, one per screen) | secondary (a raised
            fill) | ghost (no fill) | icon (square, icon only) |
            danger (red letters, no red block)
   size:    sm | md | lg  (32 / 36 / 44px tall; on touch 44px can be pressed)
   icon, iconRight: lucide components drawn before / after the label
   selected: the app's inverted state (selStyle + data-inverted="1")
   nudge:   optical x offset in px for the icon (lopsided glyphs)
   title, data-key: the tooltip's words and its key (components/Tooltips.jsx).
            An icon-only button takes its words from title or aria-label by
            itself, and its name from title when it has no aria-label.
   Everything else goes to the <button>; className can still add layout
   (w-full, flex-1, px-*). */
const BTN_VARIANTS = { primary: "nv-btn--primary nv-primary", secondary: "nv-btn--secondary", ghost: "nv-btn--ghost", icon: "nv-btn--icon", danger: "nv-btn--danger" };
const BTN_SIZES = { sm: "nv-btn--sm", md: "", lg: "nv-btn--lg" };
/* Runs of text become one trimmed label span ("Show more (" 3 " left)" stays
   one label); elements (icons, badges) pass through untouched. */
function btnLabels(children) {
  const out = [];
  let run = null;
  for (const c of Children.toArray(children)) {
    if (typeof c === "string" || typeof c === "number") {
      if (run) run.push(c);
      else out.push(run = [c]);
    } else { run = null; out.push(c); }
  }
  return out.map((c, i) => (Array.isArray(c) ? <span key={`l${i}`} className="nv-btn-label">{c.join("")}</span> : c));
}

export function btnCls(variant = "secondary", size = "md", className = "") {
  return ["nv-btn", BTN_VARIANTS[variant] || BTN_VARIANTS.secondary, BTN_SIZES[size] || "", className].filter(Boolean).join(" ");
}

export function Button({ variant = "secondary", size = "md", icon: Icon, iconRight: IconRight, selected = false, nudge, title, className = "", style, children, ...props }) {
  const empty = children == null || children === false || children === "";
  const iconOnly = empty || variant === "icon";
  if (import.meta.env?.DEV && empty && !props["aria-label"] && !props["aria-labelledby"] && !title) {
    console.warn("Button: an icon-only button needs an aria-label.");
  }
  const s = selected || nudge ? { ...style, ...(nudge ? { "--nv-btn-nudge": `${nudge}px` } : null), ...selStyle(selected) } : style;
  return (
    <button
      {...props}
      aria-label={props["aria-label"] || (iconOnly && !props["aria-labelledby"] ? title : undefined)}
      data-tip={props["data-tip"] ?? (title || (iconOnly ? props["aria-label"] : undefined))}
      data-inverted={selected ? "1" : props["data-inverted"]}
      data-nudge={nudge ? "" : undefined}
      style={s}
      className={btnCls(variant, size, className)}
    >
      {Icon && <SwapIcon icon={Icon} aria-hidden="true" className="nv-btn-icon" />}
      {btnLabels(children)}
      {IconRight && <SwapIcon icon={IconRight} aria-hidden="true" className="nv-btn-icon" />}
    </button>
  );
}

/* An icon that blurs into its replacement when it changes (copy → check,
   play → stop), instead of cutting. The first icon just appears. */
export function SwapIcon({ icon: Icon, ...props }) {
  const ref = useRef(null);
  const was = useRef(Icon);
  useLayoutEffect(() => {
    if (was.current === Icon) return;
    was.current = Icon;
    blurSwap(ref.current);
  }, [Icon]);
  return <Icon ref={ref} {...props} />;
}

/* Solid primary action. */
export function AccBtn(props) {
  return <Button variant="primary" {...props} />;
}

/* Inverted monochrome selection. */
export const selStyle = (on) => on ? { borderColor: "var(--nv-ink)", background: "var(--nv-ink)", color: "var(--nv-bg)", "--acc": "var(--nv-bg)" } : {};

/* ---------- sheets ----------

   Open sheets, newest last. Escape closes only the top one: a sheet opened
   from another (a lorebook from the character form) must not take the one
   underneath, and its unsaved edits, with it.

   A sheet opened from inside another is drawn into the app root rather than
   inside its parent. Inside, it was positioned against the parent's
   scrolling panel (frosted glass makes a containing block), so a picture
   editor opened halfway down a form appeared at the top of the form, off
   screen. */
const openModals = [];
const Dismiss = createContext(null);
const ModalParent = createContext(null);
const modalInert = new Map();

function modalChanged() {
  for (const [el, value] of modalInert) {
    if (value === null) el.removeAttribute("inert");
    else el.setAttribute("inert", value);
  }
  modalInert.clear();
  const target = topModal()?.el?.();
  if (target?.isConnected && target.getAttribute("role") === "dialog") {
    // Keep the sheet's scrim interactive; nested sheets live in separate portals.
    let layer = target.classList.contains("nv-screen") ? target : target.parentElement;
    while (layer && layer !== document.body) {
      for (const sibling of layer.parentElement?.children || []) {
        if (sibling === layer) continue;
        modalInert.set(sibling, sibling.getAttribute("inert"));
        sibling.setAttribute("inert", "");
      }
      layer = layer.parentElement;
    }
  }
  window.dispatchEvent(new Event("nova-modals"));
}

/* The sheet or editor on top, if any; back closes it before anything else.
   Opening or closing one fires "nova-modals" on window. */
export const topModal = () => openModals[openModals.length - 1] || null;

/* Something else is about to take a form's place: the one holding edits asks first. */
export const leaveForms = (go) => {
  const m = openModals.findLast((x) => x.dirty?.());
  if (m) m.leave(go);
  else go();
};

/* Whether a form's state has changed since it opened (Modal `dirty`). */
export function useEdited(f) {
  const first = useRef(f);
  return f !== first.current;
}

/* A screen with its own navigation joins the same stack: while
   it is on top, hardware back, the back gesture and Escape all go to
   `onBack`, which pops its own page or closes it. `el` is what the
   predictive gesture moves. */
export function useBackLayer(onBack, el) {
  const fns = useRef({});
  fns.current = { onBack, el };
  useEffect(() => {
    const me = {
      screen: true,
      el: () => fns.current.el?.(),
      dismiss: () => fns.current.onBack({ instant: false }),
      close: () => fns.current.onBack({ instant: true }),
    };
    openModals.push(me);
    modalChanged();
    const onKey = (e) => { if (e.key === "Escape" && openModals[openModals.length - 1] === me) fns.current.onBack({}); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const i = openModals.indexOf(me);
      if (i >= 0) openModals.splice(i, 1);
      modalChanged();
    };
  }, []);
}

/* A dialog in the middle of the window, on a phone too: 480 wide, `wide` 720.
   Escape, a tap beside it, the close button and back leave it; focus stays in it.
   { title, onClose, children, wide, screen, fill, fixed, action, scrimCloses, footer, head, dirty }
   (`popup` is an old name for the normal width; `menu` is ActionMenu's own) */
/* screen: a full-screen page with a top bar instead of a sheet, for the
   bigger editors. action: an optional button on the right of that bar. */
/* `fixed`: one size whatever is in it, for a sheet with tabs, so switching
   tabs never resizes or moves it (the content scrolls inside). */
/* `fill`: a full-screen form that uses a desktop's width (its content lays
   itself out in columns from lg up); otherwise it keeps a reading measure. */
/* `scrimCloses` false: a tap beside the sheet does nothing (the update
   dialog, which a stray tap used to dismiss before it was even read) */
/* `dirty`: it holds something typed and not saved. Every way out but its own
   buttons (arrow, X, scrim, Escape, back, edge swipe) then asks first. */
export function Modal({ title, onClose, children, wide = false, screen = false, fill = false, fixed = false, action, scrimCloses = true, popup = false, menu = false, footer, head, dirty = false }) {
  const self = useRef({});
  const previousFocus = useRef(null);
  const parent = useContext(ModalParent);
  const close = useRef(onClose);
  close.current = onClose;
  const [closing, setClosing] = useState(false);
  const dismissing = useRef(false);
  const [nested] = useState(() => !!parent || openModals.length > 0);

  /* Slides out, then closes. `after` runs once it is gone. */
  const dismiss = useRef(null);
  dismiss.current = (after) => {
    if (dismissing.current) return;
    dismissing.current = true;
    const done = () => { close.current?.(); after?.(); };
    const target = screen ? screenRef.current : sheetRef.current;
    setClosing(true);
    const scrim = target?.parentElement?.querySelector(".nv-scrim");
    if (scrim) tween(scrim, { opacity: 0, duration: MOTION.exit });
    tween(target, { opacity: 0, ...away(screen ? { x: 40, scale: .98 } : { scale: .96 }), duration: MOTION.exit, onComplete: done });
  };

  const edits = useRef(dirty);
  edits.current = dirty;
  const [asking, setAsking] = useState(null); // { go }: what happens if the edits are given up
  const leave = (go) => { if (edits.current) setAsking({ go }); else go(); };

  useEffect(() => {
    const me = self.current;
    previousFocus.current = document.activeElement;
    /* what back (App.jsx) needs of the sheet on top: its element, to move
       with the gesture, and a way to close it with or without its own
       slide-out */
    me.screen = screen;
    me.el = () => (screen ? screenRef.current : sheetRef.current);
    me.dismiss = () => leave(() => dismiss.current());
    me.close = () => leave(() => close.current?.());
    me.dirty = () => edits.current;
    me.leave = leave;
    me.parent = parent;
    /* a full page under a dialog stays solid (the scrim dims it): faded, the page below it would show through */
    const under = parent?.screen ? null : parent?.el?.();
    if (under) tween(under, { opacity: .6, ...away({ scale: .96 }), duration: MOTION.transition });
    const childIndex = openModals.findIndex(entry => entry.parent === me);
    openModals.splice(childIndex < 0 ? openModals.length : childIndex, 0, me);
    modalChanged();
    const onKey = (e) => e.key === "Escape" && openModals[openModals.length - 1] === me && me.dismiss();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (under?.isConnected) tween(under, { opacity: 1, scale: 1, duration: MOTION.transition, clearProps: "opacity,transform" });
      const i = openModals.indexOf(me);
      if (i >= 0) openModals.splice(i, 1);
      modalChanged();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shut = () => self.current.dismiss();
  const c = closing ? "1" : undefined;

  const sheetRef = useRef(null);

  /* A full-screen editor goes back the way Android pages do: a swipe in
     from the left edge slides it off to the right. */
  const screenRef = useRef(null);
  useEffect(() => {
    const el = screenRef.current;
    if (!screen || !el) return;
    let s = null;
    const start = (e) => {
      const t = e.touches[0];
      s = e.touches.length === 1 && t.clientX < 24 ? { x: t.clientX, y: t.clientY, dx: 0, t: e.timeStamp, v: 0, on: false } : null;
    };
    const move = (e) => {
      if (!s) return;
      const t = e.touches[0];
      const dx = toLayout(t.clientX - s.x);
      if (!s.on) {
        if (Math.abs(t.clientY - s.y) > Math.max(10, dx)) { s = null; return; }
        if (dx < 10) return;
        s.on = true;
        stop(el);
      }
      if (e.cancelable) e.preventDefault();
      s.v = (dx - s.dx) / Math.max(1, e.timeStamp - s.t);
      s.dx = dx;
      s.t = e.timeStamp;
      set(el, { x: Math.max(0, dx) });
    };
    const end = () => {
      if (!s?.on) { s = null; return; }
      const far = s.dx > layoutViewport().width / 3 || s.v > 0.6;
      const go = far && !edits.current;
      if (far && !go) self.current.dismiss();
      tween(el, { x: go ? layoutViewport().width : 0, duration: .22, onComplete: () => {
        if (go) close.current?.();
        else set(el, { clearProps: "transform" });
      } });
      s = null;
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [screen]);

  useEffect(() => {
    const previous = previousFocus.current;
    const target = screen ? screenRef.current : sheetRef.current;
    const fields = () => [...(target?.querySelectorAll('button,input,textarea,select,a[href],[tabindex],[contenteditable="true"]') || [])];
    const canFocus = (el) => {
      const style = getComputedStyle(el);
      return el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest('[hidden],[inert],[aria-hidden="true"]') && style.display !== "none" && style.visibility !== "hidden";
    };
    const focusables = () => fields().filter(canFocus);
    const focus = () => (fields().find(canFocus) || target)?.focus({ preventScroll: true });
    if (topModal() === self.current) focus();
    const contain = (e) => {
      if (topModal() === self.current && !target?.contains(e.target)) focus();
    };
    const trap = (e) => {
      if (e.key !== "Tab" || topModal() !== self.current) return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); target?.focus({ preventScroll: true }); }
      else if (!items.includes(document.activeElement)) { e.preventDefault(); (e.shiftKey ? items.at(-1) : items[0]).focus(); }
      else if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener("keydown", trap);
    document.addEventListener("focusin", contain);
    return () => {
      stop(target);
      document.removeEventListener("keydown", trap);
      document.removeEventListener("focusin", contain);
      if (previous?.isConnected && !previous.closest?.("[inert]") && (!topModal() || topModal().el?.()?.contains(previous))) previous.focus?.({ preventScroll: true });
    };
  }, [screen]);

  const body = screen ? (
    <div ref={screenRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="nv-screen nv-safe-x fixed inset-0 z-50 flex flex-col isolate" data-closing={c} style={{ background: "var(--nv-bg)" }}>
      <div className="shrink-0 z-10" style={{ paddingTop: "var(--sa-t)" }}>
        <div className="nv-hair-b">
          <div className={`${fill ? "max-w-3xl lg:max-w-[1360px] lg:px-8" : "max-w-3xl"} mx-auto flex items-center gap-2 px-3 sm:px-5 h-14`}>
            <Button variant="icon" onClick={shut} className="-ml-1" aria-label="Close">
              <ChevronLeft size={22} />
            </Button>
            <h3 className="flex-1 min-w-0 nv-wide text-[17px] truncate">{title}</h3>
            {action}
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className={`${fill ? "max-w-3xl lg:max-w-[1360px] lg:px-8" : "max-w-3xl"} mx-auto px-4 sm:px-6 pt-5`} style={{ paddingBottom: "calc(2rem + var(--sa-b))" }}><ErrorBoundary inline>{children}</ErrorBoundary></div>
      </div>
    </div>
  ) : (
    /* Every sheet is a centred pop-up, on a phone too: no bottom sheet, no
       drag handle. Its body is the only scroller; `footer` stays in view. */
    <div className="nv-kb nv-safe-x fixed inset-0 z-50 flex items-center justify-center p-4" style={{ paddingTop: "max(1rem, var(--sa-t))", paddingBottom: "max(1rem, var(--sa-b), calc(var(--kb, 0px) / var(--nv-ui-scale)))" }}>
      <div className="nv-scrim nv-fade absolute inset-0" data-closing={c} style={{ background: "var(--nv-scrim)" }} onClick={scrimCloses ? shut : undefined} />
      <div
        ref={sheetRef}
        role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        className={`nv-panel nv-frost nv-sheet relative w-[calc(100%-2rem)] ${menu ? "max-w-[480px] lg:max-w-[260px]" : wide ? "max-w-[720px]" : "max-w-[480px]"} flex flex-col overflow-hidden`}
        data-closing={c}
        data-fixed={fixed ? "1" : undefined}
      >
        <div className="shrink-0 select-none">
          <div className="flex items-center pl-5 pr-14 h-14">
            <h3 className="nv-wide text-[17px] truncate">{title}</h3>
          </div>
          {/* `head`: a row that stays put above the scrolling body (a tab bar) */}
          {head && <div className="px-5 pb-3">{head}</div>}
        </div>
        <Button variant="icon" icon={X} onClick={shut} className="absolute right-2.5 top-2.5 z-20" aria-label="Close" />
        <div className="nv-sheet-body flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain">
          <div className={`px-5 pb-5 ${head ? "pt-1" : ""}`}><ErrorBoundary inline>{children}</ErrorBoundary></div>
        </div>
        {footer && <div className="shrink-0 px-5 pt-3 pb-5 nv-hair-t max-h-[40%] overflow-y-auto">{footer}</div>}
      </div>
    </div>
  );

  const out = <ModalParent.Provider value={self.current}><Dismiss.Provider value={(after) => dismiss.current(after)}>
    {body}
    {asking && (
      <Modal title="Leave this form?" popup onClose={() => setAsking(null)}>
        <p className="text-sm text-zinc-300 leading-relaxed">Its unsaved changes will be lost.</p>
        <div className="flex items-center gap-2 mt-5">
          <AccBtn onClick={() => setAsking(null)} className="flex-1">Keep editing</AccBtn>
          {/* the question is gone before the form moves: closing it puts the form back to full size */}
          <Button onClick={() => { flushSync(() => setAsking(null)); asking.go(); }} className="flex-1">Leave</Button>
        </div>
      </Modal>
    )}
  </Dismiss.Provider></ModalParent.Provider>;
  if (nested && typeof document !== "undefined") {
    return createPortal(out, document.querySelector(".nv-root") || document.body);
  }
  return out;
}

/* ---------- menus and other small surfaces ---------- */

/* The place a surface opens at, or null where it has to be a centred pop-up:
   on a phone, or when the anchor is gone or hidden. `anchor` is an element or
   a pointer's place { x, y } (clientX, clientY). */
function placeOf(anchor) {
  if (!anchor || !window.matchMedia?.("(min-width: 1024px) and (hover: hover)").matches) return null;
  if (!anchor.getBoundingClientRect) return { left: anchor.x, top: anchor.y, width: 0, height: 0 };
  const { left, top, width, height } = anchor.getBoundingClientRect();
  return width && height ? { left, top, width, height } : null;
}

/* { anchor, onClose, children, width, title }: `anchor` is an element or
   { x, y }. In a wide window with a mouse it opens there without a scrim (under
   it, or above when there is no room); otherwise it is a centred pop-up.
   A press beside it, Escape and back close it. `title` names it (and heads the
   pop-up); `width` is the anchored one's, 260 by default. */
export function Popover({ anchor, onClose, children, width = 260, title }) {
  const [place] = useState(() => placeOf(anchor));
  return place
    ? <Anchored place={place} onClose={onClose} width={width} title={title}><div className="p-3.5">{children}</div></Anchored>
    : <Modal title={title} onClose={onClose}>{children}</Modal>;
}

function Anchored({ place, onClose, children, width, title, menu = false }) {
  const catcher = useRef(null), box = useRef(null);
  /* opened by a key: nothing animates, and the first item has the focus */
  const [byKey] = useState(() => !!document.activeElement?.matches?.(":focus-visible:not(input, textarea, select, [contenteditable])"));
  const gone = useRef(false);
  const close = (after, instant) => {
    if (gone.current) return;
    gone.current = true;
    const done = () => { onClose?.(); after?.(); };
    if (instant) done();
    else tween(box.current, { opacity: 0, ...away({ scale: .96 }), duration: .11, onComplete: done });
  };
  useBackLayer(({ instant } = {}) => close(null, instant), () => box.current);
  useLayoutEffect(() => {
    const el = box.current, a = layoutRect(place), gap = a.width ? 6 : 2;
    const put = () => {
      const view = layoutViewport(), w = el.offsetWidth, h = el.offsetHeight;
      const x = a.left + w > view.width - 8 ? a.left + a.width - w : a.left;
      const under = a.top + a.height + gap, over = a.top - gap - h;
      const y = under + h > view.height - 8 && over >= 8 ? over : under;
      el.style.left = `${Math.max(8, Math.min(x, view.width - w - 8))}px`;
      el.style.top = `${Math.max(8, Math.min(y, view.height - h - 8))}px`;
    };
    put();
    if (!byKey) popFrom(el, place);
    /* the page stays where it is while this floats over it */
    const wheel = (e) => { if (!el.contains(e.target)) e.preventDefault(); };
    const resized = () => close(null, true);
    const grown = typeof ResizeObserver === "function" ? new ResizeObserver(put) : null;
    grown?.observe(el);
    const outer = catcher.current;
    outer.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", resized);
    return () => { grown?.disconnect(); outer.removeEventListener("wheel", wheel); window.removeEventListener("resize", resized); stop(el); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* after useBackLayer, so the page is no longer inert when focus goes back */
  useReturnFocus(() => (byKey && box.current.querySelector('[role="menuitem"],button,a[href],input,select,textarea')) || box.current);
  const keys = (e) => {
    if (!menu) return;
    if (e.key === "Tab") { e.preventDefault(); close(); return; }
    const items = [...box.current.querySelectorAll('[role="menuitem"]')], at = items.indexOf(document.activeElement);
    const next = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items.at(next % items.length)?.focus();
  };
  return createPortal(
    <Dismiss.Provider value={(after) => close(after)}>
      <div
        ref={catcher} className="fixed inset-0 z-50" data-motion-hold=""
        onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) close(); }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (e.target === e.currentTarget) close(); }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={box} role={menu ? "menu" : "dialog"} aria-label={title} tabIndex={-1} onKeyDown={keys}
          className={`nv-popup ${menu ? "nv-menu" : ""} absolute max-w-[calc(100%-16px)] max-h-[calc(100%-16px)] overflow-y-auto overscroll-contain outline-none`}
          style={{ width }}
        >{children}</div>
      </div>
    </Dismiss.Provider>,
    document.querySelector(".nv-root") || document.body,
  );
}

/* What can be done with a message, a card, a chat.
   { title, preview, actions, onClose, anchor }: with an `anchor` (an element or
   { x, y }) a wide window with a mouse shows a menu there, without scrim or
   preview. Otherwise it is a centred pop-up built for a thumb: the quick
   actions as tiles, the rest as rows. Deleting is always last, in red.
   actions: [{ icon, label, sub?, run, danger?, primary?, compact?, lead? }];
   `lead` marks the main ones of the menu, in the key light. */
export function ActionMenu({ title, preview, actions, onClose, anchor }) {
  const [place] = useState(() => placeOf(anchor));
  if (place) return <Anchored menu place={place} onClose={onClose} title={title} width={240}><MenuList actions={actions} back={anchor} /></Anchored>;
  return (
    <Modal title={title} onClose={onClose} menu footer={actions.some((a) => a.danger) ? <MenuDanger actions={actions} /> : undefined}>
      <MenuBody preview={preview} actions={actions} />
    </Modal>
  );
}

/* the menu at a button or the pointer: one quiet list */
function MenuList({ actions, back }) {
  const dismiss = useContext(Dismiss);
  /* focus first goes back to the button: what `run` opens returns it there */
  const go = (a) => { back?.focus?.({ preventScroll: true }); a.run?.(); dismiss(); };
  const danger = actions.filter((a) => a.danger), rest = actions.filter((a) => !a.danger);
  const item = (a) => (
    <button key={a.label} type="button" role="menuitem" tabIndex={-1} onClick={() => go(a)} data-danger={a.danger ? "1" : undefined} data-lead={a.lead ? "1" : undefined} className="nv-menu-item">
      <a.icon aria-hidden="true" />
      <span className="min-w-0"><span className="block">{a.label}</span>{a.sub && <span className="nv-menu-sub">{a.sub}</span>}</span>
    </button>
  );
  return <>{rest.map(item)}{danger.length > 0 && rest.length > 0 && <div role="separator" className="nv-menu-line" />}{danger.map(item)}</>;
}

function MenuBody({ preview, actions }) {
  const dismiss = useContext(Dismiss);
  /* tiles are for a thumb: in a wide window it is one narrow list */
  const [flat] = useState(() => !!window.matchMedia?.("(min-width: 1024px)").matches);
  const safe = actions.filter((a) => !a.danger);
  const small = flat ? [] : safe.filter((a) => a.compact);
  const tiles = flat ? [] : safe.filter((a) => a.primary && !a.compact);
  const rows = flat ? safe : safe.filter((a) => !a.primary && !a.compact);
  const go = (a) => { a.run?.(); dismiss(); };
  const cols = tiles.length === 1 ? "grid-cols-1" : tiles.length === 4 ? "grid-cols-2 min-[380px]:grid-cols-4" : tiles.length % 3 === 0 ? "grid-cols-3" : "grid-cols-2";
  let i = 0;
  return (
    <div className="grid gap-2">
      {preview && <div className="nv-rise mb-2" style={{ "--i": 0 }}>{preview}</div>}

      {/* the quick ones, small: the same actions sit under the newest message */}
      {small.length > 0 && (
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(76px, 1fr))" }}>
          {small.map((a) => (
            <button key={a.label} type="button" onClick={() => go(a)} className="nv-tile nv-menu-tile" style={{ "--i": ++i }}>
              <a.icon size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      )}

      {tiles.length > 0 && (
        <div className={`grid ${cols} gap-2`}>
          {tiles.map((a) => (
            <button key={a.label} type="button" onClick={() => go(a)} className="nv-tile nv-menu-tile nv-menu-tile--big" style={{ "--i": ++i }}>
              <a.icon size={20} strokeWidth={1.6} aria-hidden="true" />
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      )}

      {rows.length > 0 && <Block>{rows.map((a) => <Row key={a.label} icon={a.icon} label={a.label} sub={a.sub} chevron={false} data-lead={a.lead ? "1" : undefined} onClick={() => go(a)} />)}</Block>}
    </div>
  );
}

/* deleting: red letters, pinned under the scrolling list so it is always in
   view, each saying exactly what goes */
function MenuDanger({ actions }) {
  const dismiss = useContext(Dismiss);
  const go = (a) => { a.run?.(); dismiss(); };
  return actions.filter((a) => a.danger).map((a) => (
    <Row key={a.label} danger icon={a.icon} label={a.label} sub={a.sub} onClick={() => go(a)} />
  ));
}

/* the "..." button of a card or a row; onClick gets the event, whose
   currentTarget is the `anchor` for ActionMenu */
export function MoreBtn({ onClick, label = "More options", className = "", children }) {
  return (
    <Button variant="icon" onClick={(e) => { e.stopPropagation(); onClick(e); }} aria-label={label} className={className}>
      {children}
    </Button>
  );
}

/* ---------- rows, frames and heads ---------- */

/* One line of a list or a settings frame.
   { icon, pic, label, sub, value, onClick, trailing, danger, chevron }
   icon: a lucide component; pic: a picture's address, "" for an empty place, or
   a node; sub: a second line; value: the current setting, faint, at the right;
   trailing: a control of its own (Button, Slider bare, a time);
   chevron: shown by itself when the row opens something (false hides it).
   data-on="1" or aria-current marks the chosen one; other props go to the
   button (or the box, when nothing opens). A switch is a ToggleRow. */
export function Row({ icon: Icon, pic, label, sub, value, onClick, trailing, danger = false, chevron, className = "", ...props }) {
  const Main = onClick ? "button" : "div";
  const press = onClick ? { type: "button", onClick } : null;
  const inner = (
    <>
      {Icon && <Icon className="nv-row-icon" strokeWidth={1.7} aria-hidden="true" />}
      {pic != null && <span className="nv-row-pic">{typeof pic === "string" ? pic && <Media src={pic} alt="" thumb={160} /> : pic}</span>}
      <span className="nv-row-text">
        <span className="nv-row-label">{label}</span>
        {sub && <span className="nv-row-sub">{sub}</span>}
      </span>
      {value != null && value !== "" && <span className="nv-row-value">{value}</span>}
      {(chevron ?? (!!onClick && !trailing && !danger)) && <ChevronRight className="nv-row-chevron" aria-hidden="true" />}
    </>
  );
  const cls = `nv-row nv-row--ui ${danger ? "nv-row--danger" : ""} ${className}`;
  if (!trailing) return <Main {...press} {...props} className={cls}>{inner}</Main>;
  /* the row and its control are two buttons side by side, never one in the other */
  const { "data-on": on, ...rest } = props;
  return (
    <div className={cls} data-on={on}>
      <Main {...press} {...rest} className="nv-row-main">{inner}</Main>
      <span className="nv-row-end">{trailing}</span>
    </div>
  );
}

/* A frame of rows split by lines, with an optional small heading above it.
   { title, children }: Row, ToggleRow or any block of its own per child. */
export function Block({ title, children, className = "" }) {
  return (
    <section className={className} aria-label={typeof title === "string" ? title : undefined}>
      {title && <h3 className="nv-label nv-block-title">{title}</h3>}
      <div className="nv-block nv-rows">{children}</div>
    </section>
  );
}

/* The head of a page.
   { title, actions, children }: actions sit at the right of the title;
   children are the row under it (tabs, a search field). `mark` puts the Nova
   mark before the title on a phone. It scrolls away with the page. */
export function PageHead({ title, actions, children, mark = false }) {
  return (
    <header className="nv-topbar">
      <div className="nv-topbar-row">
        {mark && <span className="nv-mark-mobile"><NovaMark size={26} /></span>}
        <h1 className="flex-1 min-w-0 nv-title truncate">{title}</h1>
        {actions}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </header>
  );
}

/* the head of a tab, with the mark (older callers' names for PageHead) */
export function TopBar({ title, right, below }) {
  return <PageHead mark title={title} actions={right}>{below}</PageHead>;
}

/* Nothing here yet: { icon, title, subtitle, action }. One line and what to do about it. */
export function EmptyState({ icon: Icon, title, subtitle, action }) {
  return (
    <div className="nv-rise flex flex-col items-center py-12 px-4 text-center">
      {Icon && <Icon size={20} strokeWidth={1.6} className="mb-3" style={{ color: "var(--nv-faint)" }} aria-hidden="true" />}
      <p className="text-[15px] font-medium">{title}</p>
      {subtitle && <p className="nv-sub mt-1 max-w-xs">{subtitle}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* Tap once to arm (red), tap again to delete: { label, onConfirm, inverted }.
   Pass `inverted` on a selected (inverted) row so the icon takes the row's
   background colour instead of vanishing into it. */
export function ConfirmDelete({ label, onConfirm, inverted = false }) {
  const [arm, setArm] = useState(false);
  useEffect(() => {
    if (!arm) return;
    const t = setTimeout(() => setArm(false), 2500);
    return () => clearTimeout(t);
  }, [arm]);
  let style, cls;
  if (inverted) {
    // On an ink-filled row: icon in the page colour; armed flips to a page-coloured chip with ink icon.
    style = arm ? { background: "var(--nv-bg)", color: "var(--nv-ink)" } : { color: "var(--nv-bg)" };
    cls = arm ? "" : INVERTED_ACTION;
  } else {
    style = arm ? { background: "var(--nv-control)", color: "var(--nv-danger)" } : undefined;
    cls = "";
  }
  return (
    <Button
      type="button"
      variant="icon"
      onClick={(e) => {
        e.stopPropagation();
        if (arm) onConfirm();
        else setArm(true);
      }}
      aria-label={arm ? `Confirm delete ${label}` : `Delete ${label}`}
      aria-pressed={arm}
      data-on={arm ? "1" : undefined}
      style={style}
      className={cls}
      title={arm ? "Tap again to delete" : `Delete ${label}`}
      icon={arm ? Check : Trash2}
    />
  );
}

const INVERTED_ACTION = "hover:bg-[color-mix(in_srgb,var(--nv-bg)_22%,transparent)] active:bg-[color-mix(in_srgb,var(--nv-bg)_34%,transparent)]";

/* A selectable list row (reply styles, and meant for personas / note presets too).
   Tapping the main area picks it. The selected row is the app's inverted state (ink fill, page-coloured text), and the
   optional Edit / Remove buttons are siblings of the pick button (never nested) that switch to the inverted colour
   when selected, so they stay visible in dark and light themes.
   Props: on, onPick, title (node), sub (node, small text under the title), leading (node, e.g. avatar or dot),
   onEdit, onRemove (each shows its button only when given), editLabel / removeLabel (names for aria-labels),
   children (extra content under the sub text inside the pick area), className. */
/* `glow`: a built-in row; when on it keeps its look and glows at the border instead of filling, with no tick */
export function PickRow({ on = false, glow = false, onPick, title, sub, leading, onEdit, onRemove, editLabel = "item", removeLabel = editLabel, children, className = "", compact = false }) {
  const inv = on && !glow;
  return (
    <div
      style={inv ? selStyle(true) : undefined}
      data-inverted={inv ? "1" : undefined}
      className={`flex items-center gap-1 pr-1 rounded-xl ${inv ? "" : "nv-glass nv-glass-hover"} ${on && glow ? "nv-pick-glow" : ""} ${className}`}
    >
      <button
        type="button"
        onClick={onPick}
        aria-pressed={on}
        className={`flex-1 min-w-0 flex items-center gap-2.5 text-left px-3.5 rounded-xl ${compact ? "py-2" : "py-3"}`}
      >
        {leading}
        <span className="flex-1 min-w-0 block">
          <span className={`flex items-center gap-2 ${compact ? "text-[13px]" : "text-sm"}`} style={{ color: inv ? "var(--nv-bg)" : "var(--nv-ink)" }}>{title}</span>
          {sub && <span className="text-xs leading-snug mt-0.5 line-clamp-2" style={{ color: inv ? "var(--nv-bg)" : "var(--nv-muted)", opacity: inv ? 0.8 : 1 }}>{sub}</span>}
          {children}
        </span>
        {inv && <Check size={15} className="shrink-0" aria-hidden="true" />}
      </button>
      {onEdit && (
        <Button
          type="button"
          variant="icon"
          icon={Pencil}
          onClick={(e) => { e.stopPropagation(); onEdit(); }}
          aria-label={`Edit ${editLabel}`}
          title={`Edit ${editLabel}`}
          style={inv ? { color: "var(--nv-bg)" } : undefined}
          className={inv ? INVERTED_ACTION : ""}
        />
      )}
      {onRemove && <ConfirmDelete label={removeLabel} onConfirm={onRemove} inverted={inv} />}
    </div>
  );
}


/* A value along a line.
   { label, value, min, max, step, onChange, fmt }: any value in a range.
   { label, value, stops, onChange }: with stops ([{ value, label }]) the knob
   goes to the nearest dot, wherever the track is pressed; arrow keys step, and
   the stop's word stands at the right. `bare` leaves out the line of words,
   for a Row's `trailing` (260 wide there; show the word as the row's `sub`). */
export function Slider({ label, value, min, max, step, onChange, fmt = (v) => v, stops, bare = false }) {
  const at = stops ? nearestStop(stops, value) : 0;
  const p = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={stops ? "nv-stops-field" : undefined}>
      {!bare && (
        <div className={`flex items-baseline justify-between gap-3 ${stops ? "mb-2" : "mb-0.5"}`}>
          <span className="nv-label">{label}</span>
          <span className="text-xs nv-num font-medium">{stops ? stops[at].label : fmt(value)}</span>
        </div>
      )}
      {stops ? (
        <div className="nv-stops" style={{ "--p": stops.length > 1 ? at / (stops.length - 1) : 0 }}>
          <span aria-hidden className="nv-stops-fill" />
          {stops.map((s, i) => <span key={i} aria-hidden className="nv-stops-dot" data-on={i < at ? "1" : undefined} style={{ "--at": stops.length > 1 ? i / (stops.length - 1) : 0 }} />)}
          <span aria-hidden className="nv-stops-knob" />
          <input
            type="range" min={0} max={stops.length - 1} step={1} value={at} aria-label={label} aria-valuetext={String(stops[at].label)}
            onChange={(e) => { const next = stops[Number(e.target.value)]; if (next && next !== stops[at]) onChange(next.value); }}
          />
        </div>
      ) : (
        <input
          type="range" min={min} max={max} step={step} value={value} aria-label={label}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="nv-range" style={{ "--p": `${p}%`, accentColor: "var(--nv-key)" }}
        />
      )}
    </div>
  );
}
/* the stop a saved value belongs to: itself, else the closest number, else the first */
function nearestStop(stops, value) {
  const same = stops.findIndex((s) => s.value === value);
  if (same >= 0) return same;
  const far = stops.map((s) => Math.abs(s.value - value));
  return Math.max(0, far.indexOf(Math.min(...far)));
}

/* ---------- switches and segmented controls ---------- */

/* The drawing of a switch, { on }: ToggleRow, or a button with role="switch"
   of your own, is the control around it. */
export function Toggle({ on }) {
  const thumb = useRef(null);
  const fill = useRef(null);
  const thumbInk = useRef(null);
  const was = useRef(on);
  useMotionValue(thumb, { x: on ? 20 : 0, duration: .2 }, [on]);
  useMotionValue(fill, { opacity: on ? 1 : 0 }, [on]);
  useMotionValue(thumbInk, { opacity: on ? 1 : 0 }, [on]);
  /* the knob is a little longer on its way */
  useLayoutEffect(() => {
    if (was.current === on) return;
    was.current = on;
    if (motionMode() !== "full" || !thumb.current) return;
    set(thumb.current, { scaleX: 1.12, transformOrigin: on ? "0% 50%" : "100% 50%" });
    tween(thumb.current, { scaleX: 1, duration: .24, overwrite: false });
  }, [on]);
  return <span aria-hidden className="nv-toggle">
    <span ref={fill} className="nv-toggle-fill" />
    <span ref={thumb} className="nv-toggle-thumb"><span ref={thumbInk} /></span>
  </span>;
}

/* An on/off row: { on, onClick, title, sub, icon }. `sub` is a short state, not
   an explanation. In a Block it is one of its rows; alone it has its own edge. */
export function ToggleRow({ on, onClick, title, sub, icon: Icon }) {
  return (
    <button type="button" onClick={onClick} role="switch" aria-checked={on} className="nv-row nv-row--ui nv-toggle-row">
      {Icon && <Icon className="nv-row-icon" strokeWidth={1.7} aria-hidden="true" />}
      <span className="nv-row-text">
        <span className="nv-row-label">{title}</span>
        {sub && <span className="nv-row-sub">{sub}</span>}
      </span>
      <Toggle on={on} />
    </button>
  );
}

/* A row of tabs that scrolls sideways when it does not fit.
   { children, value, look, className }: children are buttons with
   aria-pressed (or role="tab" and aria-selected), value is the chosen id.
   look "line": a line in the key colour under the chosen one; "pill": a raised
   fill behind it. Without a look, bring your own [data-selection-marker]. */
export function ScrollTabs({ children, className = "", value, look, ...props }) {
  const row = useRef(null);
  useWheelScroll(row);
  /* a [data-selection-marker] child slides to the pressed tab */
  useSelectionMarker(row, value);
  const kind = { line: "nv-tabs", pill: "nv-pill-tabs" }[look] || "";
  return (
    <nav ref={row} className={`nv-settings-tabs relative ${kind} ${className}`} data-noswipe {...props}>
      {kind && <span aria-hidden data-selection-marker="" className={look === "line" ? "nv-tabs-marker" : "nv-seg-marker"} />}
      {children}
    </nav>
  );
}

/* Mutually exclusive options with a marker that slides to the chosen one.
   { options: [{ id, label, icon?, aria? }], value, onChange, size, disabled, describedBy }
   size "lg" puts the icon over the word. `disabled`: shown but not changeable
   (the chosen option stays readable, the others fade). */
export function Segmented({ options, value, onChange, size = "md", disabled = false, describedBy }) {
  const idx = Math.max(0, options.findIndex((o) => o.id === value));
  const tall = size === "lg";
  const group = useRef(null);
  useSelectionMarker(group, value);
  return (
    <div
      ref={group}
      className="nv-group relative grid"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      role="radiogroup"
      aria-disabled={disabled || undefined}
      aria-describedby={describedBy}
      data-disabled={disabled ? "1" : undefined}
      onKeyDown={(event) => {
        if (disabled) return;
        const direction = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!direction && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (idx + direction + options.length) % options.length;
        onChange(options[next].id);
        event.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
      }}
    >
      <span aria-hidden data-selection-marker="" className="nv-seg-marker" />
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            role="radio"
            aria-checked={on}
            aria-pressed={on}
            data-on={on ? "1" : undefined}
            tabIndex={on ? 0 : -1}
            aria-label={o.aria}
            /* held: the chosen one stays reachable by keyboard (and says
               why through aria-describedby), the others are off */
            disabled={disabled && !on}
            aria-disabled={disabled && on ? true : undefined}
            onClick={() => { if (!disabled) onChange(o.id); }}
            className={`relative z-[1] flex ${tall ? "flex-col gap-1.5 py-3" : "gap-1.5 min-h-8 px-2"} items-center justify-center text-[13px] font-medium min-w-0`}
            style={{ color: on ? "var(--nv-seg-ink)" : "var(--nv-muted)", ...(disabled && on ? { opacity: 1, cursor: "default" } : {}) }}
          >
            {o.icon && <o.icon size={tall ? 19 : 14} />}
            {o.label && <span className="truncate">{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* The Nova mark, in the ink of the theme (a skin may paint it): { size, light }.
   `light`: a light turns behind it, for a wait such as a model thinking. */
export function NovaMark({ size = 26, light = false }) {
  return <span aria-label="Nova" role="img" className="nv-mark" data-light={light ? "1" : undefined} style={{ width: size, height: size }}>{light && <i />}</span>;
}

/* A small heading in a page: { title, icon, aside }. Only for a real group. */
export function SectionHead({ title, icon: Icon, aside, index }) {
  return (
    <div className="flex items-center gap-2.5 mb-3 px-0.5">
      {index && <span className="nv-label nv-label--ink">{index}</span>}
      {Icon && !index && <Icon size={14} strokeWidth={1.6} />}
      <h2 className="nv-label">{title}</h2>
      <span aria-hidden className="nv-kicker-rule nv-draw" />
      {aside}
    </div>
  );
}

/* ---------- skeletons ----------

   The shape of what is loading, in place of a blank screen or a spinner.
   The shimmer is a gradient moved by transform on a layer of its own, so it
   costs no repaints; with motion turned down it holds still. */
export function Skeleton({ className = "", style }) {
  return <div aria-hidden className={`nv-skel ${className}`} style={style}><span className="nv-skel-bar" /></div>;
}

/* A page that has not loaded yet: its title and rows with a picture. */
export function PageSkeleton() {
  return (
    <div className="max-w-[960px] mx-auto px-4" style={{ paddingTop: "calc(1rem + var(--sa-t))" }} aria-busy="true">
      <Skeleton className="h-6 w-28 rounded-lg mb-7" />
      {[44, 58, 36, 50, 40].map((w, i) => (
        <div key={i} className="flex items-center gap-3 min-h-[68px]">
          <Skeleton className="w-[52px] h-[52px] shrink-0 rounded-[15px]" />
          <div className="flex-1">
            <Skeleton className="h-3.5 rounded-md mb-2.5" style={{ width: `${w - 14}%` }} />
            <Skeleton className="h-3 rounded-md" style={{ width: `${w + 24}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* A chat that has not loaded yet: its header, a few bubbles, the box. */
export function ChatSkeleton() {
  return (
    <div className="nv-safe-x fixed inset-0 z-40 flex flex-col bg-[var(--nv-bg)]" aria-busy="true">
      <div className="flex items-center gap-3 px-4 pb-2" style={{ paddingTop: "calc(0.5rem + var(--sa-t))" }}>
        <Skeleton className="w-11 h-11 rounded-xl" />
        <Skeleton className="h-4 w-28 rounded-lg" />
      </div>
      <div className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 space-y-5 overflow-hidden">
        {[70, 45, 82, 38, 64].map((w, i) => (
          <Skeleton key={i} className={`h-14 rounded-[20px] ${i % 2 ? "ml-auto" : ""}`} style={{ width: `${w}%` }} />
        ))}
      </div>
      <div className="px-4 pt-2" style={{ paddingBottom: "calc(0.75rem + var(--sa-b))" }}>
        <Skeleton className="max-w-3xl mx-auto h-[52px] rounded-[22px]" />
      </div>
    </div>
  );
}

/* A full-screen editor that has not loaded yet: its bar and fields. */
export function ScreenSkeleton() {
  return (
    <div className="fixed inset-0 z-50 bg-[var(--nv-bg)]" style={{ paddingTop: "var(--sa-t)" }} aria-busy="true">
      <div className="nv-hair-b h-14 flex items-center px-4"><Skeleton className="h-5 w-36 rounded-lg" /></div>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-5">
        {[24, 16, 28, 20].map((w, i) => (
          <div key={i} className="mb-5">
            <Skeleton className="h-3 rounded-md mb-2" style={{ width: `${w}%` }} />
            <Skeleton className="h-9 w-full rounded-[10px]" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* The setup marker (Settings, its Model tab): until a provider other than
   Nova Bridge has a key or address, or any provider (the Bridge too) has
   answered with its model list. Re-renders when that first list arrives. */
export function useNeedsSetup(settings) {
  const seen = useModelsSeen();
  return !seen && !(settings?.providers || []).some((p) => p.preset !== "nova-bridge" && (p.preset === "custom" ? !!p.base : !!p.key));
}
function useModelsSeen() {
  const [seen, setSeen] = useState(modelsSeen);
  useEffect(() => {
    if (seen) return;
    const on = () => setSeen(true);
    window.addEventListener(SEEN_KEY, on);
    return () => window.removeEventListener(SEEN_KEY, on);
  }, [seen]);
  return seen;
}
