import { MOTION, motionMode, onMotionChange, set, stop, tween } from "./runtime.js";

const big = '.nv-hold,[data-chat-card],.nv-tile';
/* a finger resting this long is a press; a shorter touch may still be the
   start of a scroll, and answers on its click */
const TOUCH_MS = 70;

// Send: the arrow leaves the way it points and the next one is there.
function iconReact(el) {
  if (motionMode() !== "full" || el.dataset.motion !== "launch") return;
  const icon = el.querySelector(":scope svg:not(.nv-spin)");
  if (!icon) return;
  stop(icon);
  tween(icon, { x: 10, y: -10, opacity: 0, duration: .12, onComplete: () => {
    set(icon, { x: -6, y: 6 });
    tween(icon, { x: 0, y: 0, opacity: 1, duration: .2, clearProps: "opacity,transform" });
  } });
}

// Delegation covers lazy screens, nested/portaled sheets, and new controls.
// Feedback starts before handlers run; actions never wait for an animation.
export function installActionFeedback(root, own) {
  const selector = 'button,a[href],summary,[role="button"],[role="switch"],[role="radio"],.nv-hold,[data-chat-card],.cursor-pointer,.nv-msg,input[type="range"]';
  const touched = new Set();
  const remember = el => { own(el); touched.add(el); };
  let pressed = null;
  let touchTimer = 0;
  let pointerAction = null;
  let origin = null;
  const targetOf = event => {
    const el = event.target.closest?.(selector);
    if (!el || !root.contains(el) || el.matches(':disabled,[aria-disabled="true"]') || el.closest('[data-motion-ghost],[data-lifted="1"]')) return null;
    // An invisible control laid over a label (a <select> styled opacity-0) must stay invisible.
    if (getComputedStyle(el).opacity === "0") return null;
    // Message text must remain fixed for selection and double-tap editing.
    if (el.closest('.nv-msg-edit,[contenteditable="true"]') && !el.matches('button,a[href]')) return null;
    return el;
  };
  const release = el => {
    if (!el?.isConnected) return;
    if (el.matches('input[type="range"]')) { tween(el, { "--nv-thumb-scale": 1, duration: MOTION.release }); return; }
    if (motionMode() === "full" && !el.matches(".nv-msg")) tween(el, { scale: 1, duration: MOTION.release, clearProps: "transform" });
    else if (motionMode() !== "off") tween(el, { opacity: 1, duration: .08, clearProps: "opacity" });
    else set(el, { clearProps: "transform,opacity" });
  };
  const press = el => {
    const mode = motionMode();
    if (mode === "off") return;
    remember(el);
    if (el.matches('input[type="range"]')) { if (mode === "full") tween(el, { "--nv-thumb-scale": 1.2, duration: MOTION.press }); return; }
    if (mode === "full" && !el.matches(".nv-msg")) tween(el, { scale: el.matches(big) ? .985 : .97, duration: MOTION.press });
    else tween(el, { opacity: .75, duration: .06 });
  };
  const pulse = el => {
    if (motionMode() === "off") return;
    remember(el);
    if (el.matches('input[type="range"]')) return;
    // Completion handles a quick tap or a click made by code, with no press to let go of.
    tween(el, motionMode() === "full" && !el.matches(".nv-msg")
      ? { scale: el.matches(big) ? .985 : .97, duration: MOTION.press, onComplete: () => release(el) }
      : { opacity: .75, duration: .05, onComplete: () => release(el) });
  };
  const down = event => {
    if (event.button > 0) return;
    const el = targetOf(event);
    if (!el) return;
    if (pressed && pressed !== el) release(pressed);
    clearTimeout(touchTimer);
    pressed = el; pointerAction = null; origin = { x: event.clientX, y: event.clientY };
    const feel = () => { pointerAction = el; press(el); };
    if (event.pointerType === "touch") touchTimer = setTimeout(feel, TOUCH_MS);
    else feel();
  };
  const up = () => { clearTimeout(touchTimer); if (pressed && pressed === pointerAction) release(pressed); pressed = null; };
  const cancel = () => { up(); pointerAction = null; origin = null; };
  const move = event => {
    if (pressed && !pressed.matches('input[type="range"]') && origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancel();
  };
  const click = event => {
    const el = targetOf(event);
    if (!el) return;
    /* a key press (a trusted click with no pointer) acts, it does not animate */
    const key = event.isTrusted && event.detail === 0;
    if (el !== pointerAction && !key) pulse(el);
    pointerAction = null;
    if (!key) iconReact(el);
  };
  const change = event => {
    const el = event.target;
    if (!el.matches?.('select,input[type="range"],input[type="checkbox"],input[type="radio"]') || el.disabled || motionMode() === "off" || getComputedStyle(el).opacity === "0") return;
    remember(el);
    // Changes keep geometry stable, including range dragging and keyboard arrows.
    const check = el.matches('input[type="checkbox"],input[type="radio"]') && motionMode() === "full";
    set(el, { opacity: .72, ...(check ? { scale: .9 } : {}) });
    tween(el, { opacity: 1, ...(check ? { scale: 1 } : {}), duration: MOTION.feedback, clearProps: check ? "opacity,transform" : "opacity" });
  };
  const out = event => { if (pressed && !pressed.contains(event.relatedTarget) && pressed.contains(event.target)) cancel(); };
  const unsubscribe = onMotionChange(() => {
    for (const el of touched) { stop(el); set(el, { clearProps: "transform,opacity,--nv-thumb-scale" }); }
    touched.clear(); pressed = null; pointerAction = null;
  });
  root.addEventListener("pointerdown", down, true);
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("scroll", cancel, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", cancel, true);
  window.addEventListener("blur", cancel);
  root.addEventListener("click", click, true);
  root.addEventListener("change", change, true);
  root.addEventListener("input", change, true);
  root.addEventListener("pointerout", out, true);
  const cleanup = () => {
    clearTimeout(touchTimer); pressed = null; pointerAction = null; unsubscribe();
    for (const el of touched) { stop(el); set(el, { clearProps: "transform,opacity,--nv-thumb-scale" }); }
    root.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("scroll", cancel, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", cancel, true);
    window.removeEventListener("blur", cancel);
    root.removeEventListener("click", click, true);
    root.removeEventListener("change", change, true);
    root.removeEventListener("input", change, true);
    root.removeEventListener("pointerout", out, true);
  };
  cleanup.forget = el => { touched.delete(el); if (pressed === el) pressed = null; if (pointerAction === el) pointerAction = null; };
  return cleanup;
}
