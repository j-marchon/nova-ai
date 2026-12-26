import { dissolve } from "../../components/motion/effects.js";
import { motionMode, slideFrom, tween } from "../../components/motion/runtime.js";
import { toLayout } from "../../lib/uiScale.js";

const FADE = 150;

/* Messages leave the transcript: pictures fall apart, the rest fades,
   and only then `go` takes them out of the story. What is left on screen
   closes up; rows out of view are never touched. */
export function vanish(scroller, ids, go) {
  const box = scroller?.getBoundingClientRect();
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom > box.top && r.top < box.bottom; };
  const rows = box && motionMode() !== "off" ? [...scroller.querySelectorAll("[data-msg-id]")].filter(seen) : [];
  const gone = rows.filter((el) => ids.has(el.dataset.msgId));
  if (!gone.length) return go();
  for (const el of gone) {
    for (const pic of el.querySelectorAll(".nv-media-entry")) dissolve(pic);
    tween(el, { opacity: 0, duration: FADE / 1000 });
  }
  /* a timer, not the tween's end: the delete happens even when the chat is left meanwhile */
  setTimeout(() => {
    const tops = rows.filter((el) => !ids.has(el.dataset.msgId)).map((el) => [el, el.getBoundingClientRect().top]);
    go();
    if (motionMode() !== "full") return;
    requestAnimationFrame(() => tops.forEach(([el, top]) => {
      const dy = el.isConnected ? toLayout(top - el.getBoundingClientRect().top) : 0;
      if (Math.abs(dy) > 1) slideFrom(el, 0, dy);
    }));
  }, FADE);
}
