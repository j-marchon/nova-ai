import { useEffect, useRef, useState } from "react";
import { motionMode } from "../components/motion/runtime.js";

/* A skin's picture in Settings → Look: a still of its first scene. Its short
   loop plays once under the pointer, on keyboard focus and when it is chosen
   (`on`), under Full motion only, so a page of tiles draws nothing at rest. */
const LOOP_MS = 4000;

export function SkinTile({ still, loop, on = false, className = "", style }) {
  const ref = useRef(null);
  const timer = useRef(0);
  const [playing, setPlaying] = useState(false);
  const play = () => {
    if (!loop || motionMode() !== "full") return;
    clearTimeout(timer.current);
    setPlaying(true);
    timer.current = setTimeout(() => setPlaying(false), LOOP_MS);
  };
  const was = useRef(on);
  useEffect(() => { if (on && !was.current) play(); was.current = on; }, [on]);
  useEffect(() => {
    const tile = ref.current?.closest("button");
    if (!tile) return undefined;
    const focus = () => { if (tile.matches(":focus-visible")) play(); };
    tile.addEventListener("pointerenter", play);
    tile.addEventListener("focus", focus);
    return () => { clearTimeout(timer.current); tile.removeEventListener("pointerenter", play); tile.removeEventListener("focus", focus); };
  }, [loop]);
  return <img ref={ref} src={playing ? loop : still} alt="" draggable={false} loading="lazy" decoding="async" className={className} style={style} />;
}

/* The small chat on a skin's tile. Nova is only this, in its own
   colours and the theme they would be worn in (`theme`); `lit` is Nova's light
   from above. A bundled skin lays it over its picture, in its own glass (`ink`). */
export const LIT = "radial-gradient(70% 80% at 50% -12%, var(--nv-glow), transparent), var(--nv-bg)";
const NOVA_INK = { side: "var(--nv-s1)", row: "var(--nv-s3)", pane: "var(--nv-s2)", line: "var(--nv-line)", own: "var(--nv-me)", key: "var(--nv-key)" };
export const TILE_INK = {
  aero: { side: "oklch(1 0 0 / .5)", row: "oklch(.42 .09 240 / .38)", pane: "oklch(1 0 0 / .74)", line: "oklch(1 0 0 / .95)", own: "oklch(.74 .12 228 / .92)", key: "oklch(.55 .15 245)" },
  holo: { side: "oklch(.15 .01 260 / .72)", row: "oklch(1 0 0 / .32)", pane: "oklch(.17 .01 260 / .8)", line: "oklch(1 0 0 / .42)", own: "oklch(.9 .06 300 / .92)", key: "oklch(.93 .05 200)" },
};

export function LookTile({ theme, ink = NOVA_INK, lit = false, className = "" }) {
  const background = ink !== NOVA_INK ? undefined : lit ? LIT : "var(--nv-bg)";
  return (
    <svg aria-hidden viewBox="0 0 160 100" data-theme={theme} className={className} style={{ background }}>
      <path d="M0 0h42v100H0z" fill={ink.side} />
      {[12, 26, 40].map((y, i) => <rect key={y} x="8" y={y} width={[26, 20, 23][i]} height="6" rx="3" fill={ink.row} />)}
      <rect x="54" y="20" width="62" height="20" rx="7" fill={ink.pane} stroke={ink.line} />
      <rect x="98" y="48" width="50" height="14" rx="7" fill={ink.own} />
      <rect x="54" y="76" width="94" height="14" rx="7" fill={ink.pane} stroke={ink.line} />
      <circle cx="141" cy="83" r="4" fill={ink.key} />
    </svg>
  );
}
