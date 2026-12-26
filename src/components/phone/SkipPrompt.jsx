import { useEffect, useRef, useState } from "react";
import { FastForward } from "lucide-react";
import { useSwipeAway } from "../motion/useSwipeAway.js";
import { enter, MOTION } from "../motion/runtime.js";

/* ---------- "Skip forward?" ----------

   After the persona posts, replies, quotes, comments or sends a DM, a pill
   rises at the bottom of the phone. Tapping it moves the phone's clock on
   to when the answer or the reactions are due (phoneJob.js skipForward)
   and asks for them at once, so nobody has to play the story forward just
   to hear back. When nothing is coming (they will never answer) it shakes,
   glows red and says "No response queued", then leaves by itself. It also
   leaves after a few seconds untouched, or when swiped away.

   what: { kind, key, n } (n: a new action, a new pill); onSkip(what) →
   { queued, minutes }; onDone() clears it. */
const IDLE_MS = 7000;
const NOPE_MS = 2200;
const DONE_MS = 1400;

const spanOf = (min) => (min >= 90 ? `${Math.round(min / 60)} hours` : min >= 60 ? "an hour" : `${Math.max(5, Math.round(min / 5) * 5)} minutes`);

export function SkipPrompt({ what, onSkip, onDone }) {
  const el = useRef(null);
  const [state, setState] = useState("ask"); // ask | done | nope
  const [note, setNote] = useState("");
  useEffect(() => {
    setState("ask");
    if (el.current) enter(el.current, { y: 18, duration: MOTION.feedback });
  }, [what?.n]);
  useEffect(() => {
    const t = setTimeout(onDone, state === "nope" ? NOPE_MS : state === "done" ? DONE_MS : IDLE_MS);
    return () => clearTimeout(t);
  }, [state, what?.n, onDone]);
  const swipe = useSwipeAway(el, { left: true, right: true, down: true, up: true, onDismiss: onDone });
  if (!what) return null;
  const tap = () => {
    if (state !== "ask") return;
    const plan = onSkip(what) || { queued: false };
    if (plan.queued) { setNote(`Skipped ${spanOf(plan.minutes)}`); setState("done"); }
    else setState("nope");
  };
  const nope = state === "nope";
  return (
    <div className="absolute inset-x-0 bottom-0 z-20 flex justify-center pointer-events-none" style={{ paddingBottom: "calc(var(--sa-b) + 34px)" }}>
      <div ref={el} {...swipe} className="pointer-events-auto touch-none select-none" data-noswipe>
        <button
          type="button"
          onClick={tap}
          aria-live="polite"
          data-state={state}
          data-testid="phone-skip"
          className={`nv-skip nv-frost flex items-center gap-2 h-11 pl-3.5 pr-4 rounded-full text-[14px] font-semibold ${nope ? "nv-skip--nope" : ""}`}
        >
          <FastForward size={16} aria-hidden className={nope ? "" : "text-[var(--nv-key)]"} />
          {state === "ask" ? "Skip forward?" : nope ? "No response queued" : note}
        </button>
      </div>
    </div>
  );
}
