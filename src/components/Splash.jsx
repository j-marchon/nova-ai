import { useEffect, useState } from "react";

/* The launch screen: the mark, still, and light passing over it once. It
   holds at least that long, then fades onto the app already drawn beneath.
   If the saved data is still loading, the lit mark simply waits.

   Timers rather than animation events, so it ends even where animations do
   not run (a hidden tab, reduced motion). */
const INTRO_MS = 1400, LEAVE_MS = 650;
const QUIET_INTRO_MS = 450, QUIET_LEAVE_MS = 250;
const prefersQuiet = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Splash({ ready, onDone }) {
  const [quiet] = useState(prefersQuiet);
  const [introDone, setIntroDone] = useState(false);
  const leaving = ready && introDone;

  useEffect(() => {
    const t = setTimeout(() => setIntroDone(true), quiet ? QUIET_INTRO_MS : INTRO_MS);
    return () => clearTimeout(t);
  }, [quiet]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(onDone, quiet ? QUIET_LEAVE_MS : LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving, quiet, onDone]);

  const logo = `url(${import.meta.env?.BASE_URL || "/"}logo.png)`;
  return (
    <div
      className="nv-splash"
      data-phase={leaving ? "leave" : introDone ? "wait" : "intro"}
      data-quiet={quiet ? "1" : undefined}
      role="status"
      aria-label={leaving ? undefined : "Loading Nova"}
      aria-hidden={leaving || undefined}
    >
      <div className="nv-splash-mark" style={{ WebkitMaskImage: logo, maskImage: logo }} aria-hidden />
    </div>
  );
}
