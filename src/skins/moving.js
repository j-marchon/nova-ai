import { motionMode, onMotionChange } from "../components/motion/runtime.js";

/* When a skin's background moves, for both ways of drawing one
   (LayeredScene.jsx, Scene.jsx): on a computer, in Full motion, while Nova is
   the window in use and nothing covers it, and until 20 seconds have passed
   without a key or the pointer. On a phone it is always one still picture. */
const COVER = ".nv-screen, .nv-sheet";
const IDLE_MS = 20000;
const INPUT = ["pointermove", "pointerdown", "keydown", "wheel"];

export const sceneLives = () => typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches;

// apply({ moving, reading }) at once and at every change; `reading` is a chat
// being open. Returns the way to stop.
export function watchScene(apply) {
  const lives = sceneLives();
  let last = performance.now(), poll = 0, was = "";
  const look = () => {
    const hidden = document.visibilityState === "hidden", awake = performance.now() - last < IDLE_MS;
    if (hidden || !awake) { clearInterval(poll); poll = 0; }
    const moving = lives && awake && !hidden && document.hasFocus() && motionMode() === "full" && !document.querySelector(COVER);
    const reading = !!document.querySelector(".nv-chat-root");
    if (was === (was = `${moving} ${reading}`)) return;
    apply({ moving, reading });
  };
  /* a look twice a second while somebody is there, rather than watching every
     change to the page (a streamed reply changes it every frame) */
  const input = () => { last = performance.now(); if (!poll) { poll = setInterval(look, 500); look(); } };
  input();
  const unsub = onMotionChange(look);
  for (const e of INPUT) addEventListener(e, input, { passive: true, capture: true });
  for (const e of ["focus", "blur"]) addEventListener(e, look);
  document.addEventListener("visibilitychange", look);
  return () => {
    clearInterval(poll); unsub();
    for (const e of INPUT) removeEventListener(e, input, { capture: true });
    for (const e of ["focus", "blur"]) removeEventListener(e, look);
    document.removeEventListener("visibilitychange", look);
  };
}
