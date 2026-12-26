import { useEffect, useState, useSyncExternalStore } from "react";
import { isVideo } from "./video.js";
import { lightOf, peekLight } from "./thumbs.js";

/* The key light: a character's screens carry the hue of their picture. The hue
   is read once per picture, from a 32x32 copy, and kept with its thumbnail. */

const NEUTRAL = Object.freeze({ h: 260, c: 0 });
const C_MAX = .1;
const BINS = 36;

const LINEAR = Float32Array.from({ length: 256 }, (_, v) => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; });
function oklch(r8, g8, b8) {
  const r = LINEAR[r8], g = LINEAR[g8], b = LINEAR[b8];
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  const bb = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return { l: .2104542553 * l + .793617785 * m - .0040720468 * s, c: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}

// The strongest colour family of a small picture ({ data } as getImageData
// gives it): { h, c }, with c 0 when it is grey.
export function readHue({ data }) {
  const pixels = [], bins = new Float32Array(BINS);
  let seen = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    seen++;
    const p = oklch(data[i], data[i + 1], data[i + 2]);
    if (p.l < .18 || p.l > .95 || p.c < .035) continue;
    /* skin counts half, so a red coat beats the face above it */
    p.w = p.c * (p.h >= 40 && p.h <= 70 ? .5 : 1);
    pixels.push(p);
    bins[Math.floor(p.h / (360 / BINS)) % BINS] += p.w;
  }
  let best = -1, top = 0;
  for (let i = 0; i < BINS; i++) {
    const sum = bins[i] + (bins[(i + 1) % BINS] + bins[(i + BINS - 1) % BINS]) * .7;
    if (sum > top) { top = sum; best = i; }
  }
  if (best < 0) return { ...NEUTRAL };
  const middle = (best + .5) * (360 / BINS);
  let x = 0, y = 0, weight = 0, chroma = 0, count = 0;
  for (const p of pixels) {
    const off = Math.abs(((p.h - middle + 540) % 360) - 180);
    if (off > 20) continue;
    x += Math.cos((p.h * Math.PI) / 180) * p.w; y += Math.sin((p.h * Math.PI) / 180) * p.w;
    weight += p.w; chroma += p.c * p.w; count++;
  }
  /* a few coloured pixels in a grey picture are a faint light, not a full one */
  const c = Math.min(C_MAX, chroma / weight) * Math.min(1, count / seen / .08);
  return { h: Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360), c: Math.round(c * 1000) / 1000 };
}

// "Colour from the character" (Look). App sets it; off means neutral everywhere.
let enabled = true;
const listeners = new Set();
export function setKeyLight(on) {
  if (enabled === !!on) return;
  enabled = !!on;
  for (const tell of listeners) tell();
}
const subscribe = (tell) => { listeners.add(tell); return () => listeners.delete(tell); };

// The light of a picture, { h, c }: neutral until it is known, without a
// picture, for a grey one, a video, or when the setting is off. Pass the
// result to lit().
export function useLight(src) {
  const on = useSyncExternalStore(subscribe, () => enabled, () => enabled);
  const usable = on && typeof src === "string" && !!src && !isVideo(src);
  const known = usable ? peekLight(src) : null;
  const [got, setGot] = useState(null);
  useEffect(() => {
    if (!usable || known) return;
    let alive = true;
    lightOf(src).then((light) => { if (alive && light) setGot({ src, light }); });
    return () => { alive = false; };
  }, [src, usable, !!known]);
  return known || (usable && got?.src === src ? got.light : NEUTRAL);
}

// Props that put an element in that light: <div className="nv-lit" {...lit(light)}>.
export const lit = (light) => ({ "data-lit": "1", style: { "--nv-h": light?.h ?? NEUTRAL.h, "--nv-c": light?.c ?? 0 } });
