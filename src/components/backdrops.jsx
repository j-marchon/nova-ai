import { MediaCrossfade } from "./motion/MediaCrossfade.jsx";
import { motionMode, onMotionChange, stop, tween } from "./motion/runtime.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { bgFor, bgSize, bgsForScreen, useScreen } from "./theme.jsx";
import { LoopVideo, Media } from "./media.jsx";
import { isVideo } from "../lib/video.js";

/* An animated background, laid out live the way the editor framed it.

   A still background is baked to the screen's shape when it is saved, so
   the chat only has to stretch it. A GIF cannot be baked without freezing
   it, so it keeps its own size and the framing travels as numbers: zoom, and
   the offset as a fraction of the screen. Here those become the same cover
   size and translation the editor's preview used, recomputed if the screen
   changes. Until the file has loaded its size is unknown, so it starts as a
   plain centred cover. */
export function FramedImage({ src, scale = 1, nx = 0, ny = 0, start, end, active = true, style, className = "" }) {
  const vp = useScreen();
  const [nat, setNat] = useState(null);
  useEffect(() => setNat(null), [src]);
  const size = nat ? bgSize(nat, vp, scale || 1) : null;
  const cls = `absolute max-w-none pointer-events-none ${size ? "left-1/2 top-1/2" : "inset-0 w-full h-full object-cover"} ${className}`;
  const st = {
    ...(size
      ? { width: size.w, height: size.h, transform: `translate(-50%, -50%) translate(${(nx || 0) * vp.w}px, ${(ny || 0) * vp.h}px)` }
      : {}),
    ...style,
  };
  /* a video kept whole on a phone that could not cut it: same framing, and
     it loops over the part that was chosen */
  if (isVideo(src)) {
    return <LoopVideo src={src} start={start} end={end} active={active} onMeta={setNat} className={cls} style={st} />;
  }
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      decoding="async"
      onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
      className={cls}
      style={st}
    />
  );
}

/* Crossfades between backgrounds the way a wallpaper slideshow does.
   One image renders when there is only one — no timer, no repaint. A video
   plays only while it is the one showing (and, in a crossfade, the one
   fading out); the rest wait paused. */
/* How far a crop's shape may be from the screen's before it is fitted in
   whole rather than covered: a phone's 9:19 crop on a 16:9 window would
   otherwise show a thin, blown-up strip of it. */
const FIT_BEYOND = 1.5;

/* One still or cut video. A picture imported with a card is kept as it came,
   whatever shape was noted for it, so a still goes by its own size; it is held
   back until that is known, or it would jump from filled to whole. */
function Picture({ b, vp, active }) {
  const [own, setOwn] = useState(null); // { src, aspect }
  const known = b.video || own?.src === b.image;
  const ratio = (!b.video && known ? own.aspect : Number(b.aspect) || 0.64) / (vp.w / vp.h);
  const fit = Math.max(ratio, 1 / ratio) > FIT_BEYOND;
  const measure = (e) => {
    const { naturalWidth: w, naturalHeight: h } = e.target;
    if (w && h && !known) setOwn({ src: b.image, aspect: w / h });
  };
  return (
    <div className="absolute inset-0" onLoadCapture={measure} style={known ? undefined : { visibility: "hidden" }}>
      {/* a crop of another shape stands whole and sharp, fading into a wash of itself */}
      {fit && !b.video && <Media src={b.image} active={false} lazy={false} className="nv-backdrop-wash" />}
      <Media src={b.image} active={active} lazy={false} className={!fit ? "absolute inset-0 w-full h-full object-cover" : `nv-backdrop-whole ${ratio < 1 ? "nv-backdrop-tall" : ""}`} />
    </div>
  );
}

/* The left edge of the chat picture behind the sidebar, still and strongly blurred.
   Not its small copy: that is a square cut from the middle. */
function SideGlow({ src }) {
  const [side, setSide] = useState(null);
  useEffect(() => setSide(document.querySelector(".nv-side")), []);
  return side && createPortal(<div className="nv-side-glow" aria-hidden><Media src={src} active={false} lazy={false} /></div>, side);
}

export function ChatBackdrop({ list: all, seconds, desktopOnly = false, ambient = false }) {
  const vp = useScreen();
  /* only the pictures framed for this screen's shape (theme.jsx) */
  const portrait = vp.w < vp.h;
  const list = useMemo(() => bgsForScreen(all, portrait ? { w: 1, h: 2 } : { w: 2, h: 1 }, desktopOnly), [all, portrait, desktopOnly]);
  /* the one showing, and the one fading out under it (-1 when none) */
  const [{ i, prev }, setShow] = useState({ i: 0, prev: -1 });
  const layers = useRef(null);
  useEffect(() => {
    /* from the first again whenever the list changes length, down to one too */
    setShow({ i: 0, prev: -1 });
    if (list.length < 2) return;
    const ms = Math.max(5, Number(seconds) || 20) * 1000;
    const t = setInterval(() => setShow((s) => ({ i: (s.i + 1) % list.length, prev: s.i })), ms);
    return () => clearInterval(t);
  }, [list.length, seconds]);

  useEffect(() => {
    const nodes = [...(layers.current?.children || [])];
    const animate = () => nodes.forEach((node, n) => {
      tween(node, { opacity: n === i ? list[n]?.opacity ?? 1 : 0, duration: motionMode() === "full" ? 1.2 : 0,
        onComplete: n === prev ? () => setShow(s => s.i === i && s.prev === prev ? { ...s, prev: -1 } : s) : undefined });
    });
    animate();
    const unsub = onMotionChange(animate);
    return () => { unsub(); nodes.forEach(stop); };
  }, [i, prev, list]);

  if (!list.length) return null;
  return (
    <>
    {ambient && <SideGlow src={bgFor(list[i] || list[0], vp).image} />}
    {/* its own dark base: the picture looks the same in every skin and theme */}
    <div ref={layers} className="nv-backdrop absolute inset-0 -z-10 overflow-hidden pointer-events-none">
      {list.map((b0, n) => {
        const on = list.length === 1 || n === i;
        const active = on || n === prev;
        /* this screen's own crop when one was made for it (theme.jsx) */
        const b = bgFor(b0, vp);
        return <div key={n} data-backdrop-layer="" className="absolute inset-0" style={{ opacity: n === 0 ? b.opacity : 0 }}>
          <MediaCrossfade identity={b.image} className="absolute inset-0">
          {b.animated
            ? <FramedImage src={b.image} scale={b.scale} nx={b.nx} ny={b.ny} start={b.t0} end={b.t1} active={active} />
            : <Picture b={b} vp={vp} active={active} />}
          </MediaCrossfade>
        </div>;
      })}
    </div>
    </>
  );
}

/* ============================================================
   app
   ============================================================ */

/* ---------- page backdrops ----------

   Plain black, which an OLED screen shows for free, or your own picture
   ("custom"). Nothing else ships with the app. */


/* Behind every tab: the page colour (a skin draws its own over it). */
export function PageBackdrop() {
  return <div aria-hidden className="nv-page-backdrop fixed inset-0 -z-10 pointer-events-none" style={{ background: "var(--nv-bg)" }} />;
}
