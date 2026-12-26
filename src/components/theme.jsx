import { layoutViewport } from "../lib/uiScale.js";
import { chatAppearance } from "./chatAppearance.js";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronLeft, Ellipsis, ImageIcon, Plus, X } from "lucide-react";
import { AccBtn, Block, Button, Modal, Segmented, Slider, ToggleRow } from "./ui.jsx";
import { useReorder } from "./reorder.js";
import { DEFAULT_THEME, bgListOf } from "../lib/data.js";
import { BUBBLE_SCALE_MAX, BUBBLE_SCALE_MIN, normalizeBubbleScale } from "../lib/uiScale.js";
import { Swatches } from "./color.jsx";
import { MAX_ANIMATED_MB, readImage, snapshotFile } from "../lib/util.js";
import { BG_BITRATE, BG_LONG_SIDE, MAX_BG_CLIP, blobToDataUrl, canEncodeVideo, encodeClip, isVideoFile, probeVideo } from "../lib/video.js";
import { BG_MAX_ZOOM, BG_MIN_ZOOM, bgSize, useFraming } from "./framing.js";
import { ClipProgress, ClipPreview, Media, TrimBar } from "./media.jsx";

/* Look → Chat bubble size, in Settings and in a chat's own Look */
export function BubbleSizeSlider({ value, onChange }) {
  return (
    <Slider label="Chat bubble size" value={normalizeBubbleScale(value)} min={BUBBLE_SCALE_MIN} max={BUBBLE_SCALE_MAX} step={0.05}
      onChange={v => onChange(normalizeBubbleScale(v))}
      fmt={v => `${Math.round(v * 100)}%`} />
  );
}

/* bubble colours to pick from; none is the skin's own (chatAppearance.js) */
const BUBBLE_COLORS = ["#1e3a5f", "#3b2f63", "#5b2245", "#6b2a2a", "#24503a", "#e4e4e7"];

/* a saved background has no id of its own */
const bgIds = new WeakMap();
let bgCount = 0;
const bgId = (b) => bgIds.get(b) || (bgIds.set(b, `bg${++bgCount}`), bgIds.get(b));

/* The bubbles as they will be, over the first background this screen shows. */
function LookPreview({ theme, bg, scale }) {
  return (
    <div className="nv-look-preview" aria-hidden="true">
      {bg && <Media src={bg.image} className="absolute inset-0 w-full h-full object-cover" style={{ opacity: bg.opacity }} />}
      <MockBubbles paint={chatAppearance(theme, { hasBackground: !!bg })} scale={scale} short />
    </div>
  );
}

/* Look, for one character or universe: bubble colours and the pictures behind
   the chat. A part of the editor's page and a page of the chat's panel. */
export function ThemeSection({ theme, onChange, bubbleScale, onBubbleScale }) {
  const [showBg, setShowBg] = useState(false);
  /* the saved background being framed again for this screen, by index */
  const [recrop, setRecrop] = useState(null);
  const vp = useScreen();
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  const set = (patch) => onChange({ ...t, ...patch });
  const bgs = bgListOf(t);
  /* Several images can be saved before React has re-rendered with the first
     one, so the running list is held in a ref as well. Reading `bgs` inside
     the loop would append every image to the same stale array and keep only
     the last. */
  const pendingRef = useRef(null);
  if (pendingRef.current === null) pendingRef.current = bgs;
  /* writing the list also clears the legacy single-image field */
  const setBgs = (list) => set({ bgs: list, bg: null });

  const usable = bgsForScreen(bgs, vp, t.bgDesktopOnly);
  const ids = bgs.map(bgId);
  const order = useReorder({ ids, enabled: bgs.length > 1, onReorder: (next) => setBgs(next.map((id) => bgs[ids.indexOf(id)])) });
  const shift = (e, i) => {
    const to = i + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0);
    if (to === i || to < 0 || to >= bgs.length) return;
    e.preventDefault();
    const tile = e.currentTarget, next = bgs.slice();
    next.splice(to, 0, ...next.splice(i, 1));
    setBgs(next);
    requestAnimationFrame(() => tile.focus());
  };

  return (
    <div className="nv-look">
      <LookPreview theme={t} bg={usable[0] && bgFor(usable[0], vp)} scale={onBubbleScale ? normalizeBubbleScale(bubbleScale) : 1} />

      {[["userColor", "Your bubbles", "var(--nv-bubble-user)"], ["aiColor", "Their bubbles", "var(--nv-bubble-ai)"]].map(([key, label, skin]) => (
        <div key={key} role="group" aria-label={label}>
          <p className="nv-label mb-2.5">{label}</p>
          <Swatches options={BUBBLE_COLORS} value={t[key] || null} defaultColor={skin} size="w-8 h-8" onChange={c => set({ [key]: c })} />
        </div>
      ))}

      <Slider label="Bubble opacity" value={chatAppearance(t).alpha} min={0} max={1} step={0.05}
        onChange={value => set({ bubbleAlpha: value })}
        fmt={value => value === 0 ? "Invisible" : `${Math.round(value * 100)}%`} />

      {onBubbleScale && <BubbleSizeSlider value={bubbleScale} onChange={onBubbleScale} />}

      <div role="group" aria-label="Chat background" className="space-y-3">
        <p className="nv-label">Chat background</p>
        {bgs.length > 0 && (
          <div className="nv-look-bgs">
            {bgs.map((b, i) => {
              /* this screen's crop when there is one, else the picture's own
                 shape; one this screen's chat skips is shown greyed */
              const shown = bgFor(b, vp);
              const skipped = !usable.includes(b);
              const { className = "", ...lift } = order.item(ids[i]);
              return (
                <div key={ids[i]} {...lift} className={`relative ${className}`}>
                  {/* tap to frame it again for this screen (a still; a video
                      or GIF keeps its framing) */}
                  <button
                    type="button"
                    className="nv-look-bg"
                    aria-disabled={!canRecrop(b)}
                    onClick={() => canRecrop(b) && setRecrop(i)}
                    onKeyDown={(e) => shift(e, i)}
                    data-skipped={skipped ? "1" : undefined}
                    aria-label={`${canRecrop(b) ? `Crop background ${i + 1} again for this screen` : `Background ${i + 1}`}${skipped ? " (not shown on this screen)" : ""}`}
                  >
                    {/* as wide as its own shape: 0.64 is what the old 9/14 crops were baked at */}
                    <Media src={shown.image} style={{ aspectRatio: String(shown.aspect || 0.64), opacity: skipped ? 0.3 : Math.max(0.35, b.opacity), filter: skipped ? "grayscale(1)" : undefined }} />
                  </button>
                  <button type="button" className="nv-look-off" onClick={() => setBgs(bgs.filter((_, n) => n !== i))} aria-label="Remove background" title="Remove"><X size={13} aria-hidden="true" /></button>
                </div>
              );
            })}
          </div>
        )}
        {bgs.length > 1 && <p className="nv-meta">Hold a picture and drag it, or use the arrow keys, to change the order.</p>}

        <Button type="button" icon={bgs.length ? Plus : ImageIcon} onClick={() => { pendingRef.current = bgs; setShowBg(true); }}>
          {bgs.length ? "Add another" : "Add a picture or clip"}
        </Button>

        {bgs.length > 1 && (
          <div>
            <p className="nv-label mb-2">Change every</p>
            <Segmented value={t.bgSeconds || 20} onChange={(bgSeconds) => set({ bgSeconds })}
              options={[10, 20, 30, 60, 120].map((sec) => ({ id: sec, label: sec < 60 ? `${sec} s` : `${sec / 60} min` }))} />
          </div>
        )}

        {/* a phone shows only phone-shaped pictures; a computer can do the same for its own */}
        {bgs.length > 0 && !onPhone() && vp.w >= vp.h && (
          <Block>
            <ToggleRow on={!!t.bgDesktopOnly} onClick={() => set({ bgDesktopOnly: !t.bgDesktopOnly })} title="Only desktop pictures" sub="Skip pictures framed only for a phone" />
          </Block>
        )}
      </div>

      {recrop != null && bgs[recrop] && (
        <BgEditor
          initial={recropFrom(bgs[recrop], vp)}
          theme={t}
          onSave={(bg) => {
            const { original, ...slim } = bg;
            setBgs(bgs.map((b, n) => (n === recrop ? withCrop(b, slim) : b)));
          }}
          onDone={() => setRecrop(null)}
          onClose={() => setRecrop(null)}
        />
      )}

      {showBg && (
        <BgEditor
          initial={null}
          theme={t}
          /* onSave can fire several times for one opening of the sheet, once
             per image in the queue, so it appends and reads the live list
             rather than closing. The editor calls onDone when the queue is
             empty. */
          onSave={(bg) => {
            /* the full-size source stays with a still, so the other screen's
               shape can be framed later from the real picture */
            const list = bgListOf({ ...t, bgs: pendingRef.current });
            const next = [...list, bg];
            pendingRef.current = next;
            setBgs(next);
          }}
          onDone={() => { pendingRef.current = null; setShowBg(false); }}
          onClose={() => { pendingRef.current = null; setShowBg(false); }}
        />
      )}
    </div>
  );
}

/* ---------- one background, two screen shapes ----------
   A still is baked to the shape of the screen it was framed on. Framed
   again on a screen of the other orientation (a phone's crop on a 16:9
   desktop), the new crop is kept beside it as `alt`, so each screen shows
   its own; ChatBackdrop fits the other one in whole until then. */
const wide = (aspect) => (Number(aspect) || 0.64) >= 1;
export function bgFor(b, vp) {
  const want = vp.w >= vp.h;
  if (b?.alt && wide(b.alt.aspect) === want && wide(b.aspect) !== want) return { ...b, ...b.alt };
  return b;
}
/* whether a background has a crop of that shape, its own or its `alt` */
const hasShape = (b, landscape) => wide(b?.aspect) === landscape || (!!b?.alt && wide(b.alt.aspect) === landscape);
/* The backgrounds a chat on this screen rotates through. A portrait screen
   skips pictures framed only for a computer; a wide one, with "Only
   desktop pictures" on (theme.bgDesktopOnly), skips those framed only for a
   phone. */
export function bgsForScreen(list, vp, desktopOnly = false) {
  if (vp.w < vp.h) return list.filter((b) => hasShape(b, false));
  if (desktopOnly) return list.filter((b) => hasShape(b, true));
  return list;
}
/* The two shapes a chat background is framed for: a phone's screen
   (390 × 844, the usual 9:19.5) and a computer's (16:9). Each crop is kept
   beside the other and each screen shows its own. */
export const STAGES = { phone: { w: 390, h: 844 }, desktop: { w: 1280, h: 720 } };
const onPhone = () => !!globalThis.window?.Capacitor?.isNativePlatform?.() || /Android|iPhone|iPad|iPod/i.test(globalThis.navigator?.userAgent || "");
const canRecrop = (b) => !!b?.image && !b.video && !b.animated;
/* Framing a saved picture again opens on the crop the row shows, in its own
   shape (a desktop picture at 16:9, on a phone too); the switch picks the
   other. From the kept original it lands on the same crop. */
function recropFrom(b, vp) {
  const shown = bgFor(b, vp);
  return {
    original: b.original || shown.image,
    opacity: b.opacity,
    mode: wide(shown.aspect) ? "desktop" : "phone",
    ...(b.original ? { scale: shown.scale, nx: shown.nx, ny: shown.ny } : {}),
  };
}
function withCrop(b, crop) {
  const { alt, ...base } = b;
  /* the same orientation as the saved crop replaces it; the other is kept beside */
  if (wide(crop.aspect) === wide(b.aspect)) return { ...base, ...crop, ...(alt ? { alt } : {}) };
  return { ...base, opacity: crop.opacity ?? b.opacity, alt: { image: crop.image, aspect: crop.aspect, scale: crop.scale, nx: crop.nx, ny: crop.ny } };
}

/* ---------- chat backdrop: crop, zoom and fade an image ---------- */

/* A chat is `fixed inset-0`, so its backdrop covers the whole viewport.
   The preview therefore has to use the viewport's exact proportions —
   when it doesn't, object-cover re-crops the picture on the way in and
   what you framed is not what you get. The keyboard shrinks innerHeight,
   so keep the tallest height seen at this width: that is the real screen. */
export let SCREEN_SEEN = null;

export function readScreen() {
  const w = Math.max(1, Math.round(layoutViewport().width));
  const h = Math.max(1, Math.round(layoutViewport().height));
  if (!SCREEN_SEEN || SCREEN_SEEN.w !== w) SCREEN_SEEN = { w, h };
  else if (h > SCREEN_SEEN.h) SCREEN_SEEN = { w, h };
  return SCREEN_SEEN;
}

export function useScreen() {
  const [s, setS] = useState(readScreen);
  useEffect(() => {
    const onResize = () => setS(readScreen());
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    window.addEventListener("nova-ui-scale", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      window.removeEventListener("nova-ui-scale", onResize);
    };
  }, []);
  return s;
}

/* the framing maths lives in framing.js, shared with the avatar editor */
export { BG_MAX_ZOOM, BG_MIN_ZOOM, bgSize, clamp, clampBgPos } from "./framing.js";

/* Three lines of a chat, in the colours of the real one (chatAppearance). */
function MockBubbles({ paint, scale = 1, short }) {
  const theirs = { background: paint.aiBubbleBg, color: paint.aiBubbleFg }, yours = { background: paint.userBubbleBg, color: paint.userBubbleFg };
  return (
    <div className="nv-mock-chat" style={{ "--nv-bubble-scale": scale }}>
      <p className="nv-mock-msg" style={theirs}>{!short && <em>She leans on the door frame. </em>}You took your time getting here.</p>
      <p className="nv-mock-msg" data-mine="1" style={yours}>The roads were closed.</p>
      {!short && <p className="nv-mock-msg" style={theirs}>Then you will stay until morning.</p>}
    </div>
  );
}

/* The chat's own furniture, drawn at real size inside the preview so you
   can see what the header, the bubbles and the composer will cover. */
export function ChatChromeMock({ theme }) {
  const paint = chatAppearance({ ...DEFAULT_THEME, ...(theme || {}) });
  return (
    <div className="nv-mock" aria-hidden="true">
      <div className="nv-mock-head"><ChevronLeft size={22} /><i /><b>Your character</b><Ellipsis size={20} /></div>
      <MockBubbles paint={paint} />
      <div className="nv-mock-box" style={{ background: paint.composerBg }}>
        <p>Message…</p>
        <div><span style={{ background: paint.controlBg }}><Plus size={18} /></span><i><ArrowUp size={18} /></i></div>
      </div>
    </div>
  );
}

export function BgEditor({ initial, theme, onSave, onDone, onClose }) {
  const fileRef = useRef(null);
  /* Files chosen but not yet framed. Android's picker hands back the whole
     selection at once, so the alternative to a queue was throwing all but the
     first away — which is what it used to do. Each is framed in turn and the
     sheet closes when the queue empties. */
  const [queue, setQueue] = useState([]);
  const [done, setDone] = useState(0);
  const frameRef = useRef(null);
  const screen = useScreen();
  /* Which screen this crop is for: either, on any device. It starts on
     this screen's own shape, or the shape of the picture being reframed. */
  const [mode, setMode] = useState(() => initial?.mode || (onPhone() || screen.w < screen.h ? "phone" : "desktop"));
  const vp = STAGES[mode];
  /* the sheet's inner width, so a 16:9 preview fills it */
  const boxRef = useRef(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => setBoxW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [src, setSrc] = useState(initial?.original || null);
  /* an animated file is kept whole and framed live; see save() */
  const [animated, setAnimated] = useState(!!initial?.animated);
  /* A picked video: { url, file, duration }. It plays from an object URL
     of the file itself, so nothing is read into memory until it is cut. */
  const [clip, setClip] = useState(null);
  const [trim, setTrim] = useState([0, 0]);
  const [hold, setHold] = useState(null);
  const [progress, setProgress] = useState(null);
  const clipVideo = useRef(null);
  const abortRef = useRef(null);
  const [err, setErr] = useState(null);
  const [imgSize, setImgSize] = useState(null); // {w,h}
  const [opacity, setOpacity] = useState(initial?.opacity ?? 0.75);
  const [chrome, setChrome] = useState(true);
  const [busy, setBusy] = useState(false);

  /* ---- the preview is the screen, scaled down by k ---- */
  const frameW0 = mode === "desktop"
    ? Math.min(boxW || screen.w * 0.8, screen.h * 0.55 * (vp.w / vp.h))
    : Math.min(screen.h * 0.5, 460) * (vp.w / vp.h);
  const frameH = Math.round(frameW0 * (vp.h / vp.w));
  const k = frameH / vp.h;
  const frameW = vp.w * k; // left unrounded so the scaled stage fits exactly

  /* offsets are kept as a fraction of the screen, so reopening the editor
     on a different-sized screen still lands on the same crop */
  const { pos, setPos, scale, setScale, setZoom, reset, handlers } = useFraming({
    stage: vp,
    k,
    imgSize,
    frameRef,
    initialScale: initial?.scale || 1,
    initialPos: { x: (initial?.nx ?? 0) * vp.w, y: (initial?.ny ?? 0) * vp.h },
  });
  /* each shape starts from the middle */
  const changeMode = (m) => { if (m !== mode) { setMode(m); setPos({ x: 0, y: 0 }); setScale(1); } };
  const draw = imgSize ? bgSize(imgSize, vp, scale) : null;

  useEffect(() => {
    if (!src || clip) return;
    const img = new Image();
    img.onload = () => setImgSize({ w: img.width, h: img.height });
    img.src = src;
  }, [src, clip]);

  /* the object URL goes with the clip it was made for */
  useEffect(() => () => clip && URL.revokeObjectURL(clip.url), [clip]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const loadOne = async (f) => {
    setErr(null);
    setHold(null);
    try {
      if (isVideoFile(f)) {
        const url = URL.createObjectURL(f);
        let meta;
        try { meta = await probeVideo(url); }
        catch (e) { URL.revokeObjectURL(url); throw e; }
        setClip({ url, file: f, duration: meta.duration });
        setTrim([0, Math.min(meta.duration || MAX_BG_CLIP, MAX_BG_CLIP)]);
        setSrc(url);
        setAnimated(false);
        setImgSize({ w: meta.w, h: meta.h });
      } else {
        const { data, animated: moving } = await readImage(f, 1600, 0.85);
        setClip(null);
        setSrc(data);
        setAnimated(moving);
        setImgSize(null);
      }
      setPos({ x: 0, y: 0 });
      setScale(1);
      setBusy(false);
    } catch (e) {
      setErr(e?.message || `${f.name || "That file"} could not be read as an image or video.`);
    }
  };

  /* Take the whole selection, frame the first, keep the rest queued. Every
     file is copied in first (see snapshotFile): the ones further down the
     queue would otherwise no longer be readable by the time they come up.
     One that cannot be read is left out rather than stopping the rest. */
  const pickFiles = async (files) => {
    const picked = [...files];
    if (!picked.length) return;
    setErr(null);
    const got = await Promise.all(picked.map((f) => snapshotFile(f).catch(() => null)));
    const list = got.filter(Boolean);
    const lost = picked.length - list.length;
    if (!list.length) { setErr(picked.length > 1 ? "None of those files could be read. Try picking them again." : `${picked[0].name || "That file"} could not be read. Try picking it again.`); return; }
    setDone(0);
    setQueue(list.slice(1));
    await loadOne(list[0]);
    if (lost) setErr(`${lost} of the files could not be read and ${lost === 1 ? "was" : "were"} left out.`);
  };

  /* Called once a framed image has been handed back: move to the next, or
     close if that was the last one. */
  const advance = () => {
    setDone((n) => n + 1);
    if (queue.length) {
      const [next, ...rest] = queue;
      setQueue(rest);
      loadOne(next);
    } else if (onDone) onDone();
    else onClose();
  };

  /* the framing travels as numbers, screen-relative, so it survives a
     different screen */
  const frame = () => ({ opacity, scale, nx: pos.x / vp.w, ny: pos.y / vp.h, aspect: +(vp.w / vp.h).toFixed(4) });

  /* A video is cut and cropped to the screen's shape, then stored like a
     still: the chat only has to stretch it. Where this phone cannot record
     video, the file is kept whole with the cut and the framing as numbers,
     the way a GIF is. */
  const saveClip = async () => {
    const [t0, t1] = trim;
    setBusy(true);
    setErr(null);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      let saved = null;
      if (canEncodeVideo()) {
        setProgress(0);
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        const fit = Math.min(1, BG_LONG_SIDE / Math.max(vp.w * dpr, vp.h * dpr));
        const even = (n) => Math.max(2, Math.round(n / 2) * 2);
        const out = { w: even(vp.w * dpr * fit), h: even(vp.h * dpr * fit) };
        try {
          const data = await encodeClip({ file: clip.file, url: clip.url, start: t0, end: t1, stage: vp, draw, pos, out, bitrate: BG_BITRATE, onProgress: setProgress, signal: ac.signal });
          saved = { image: data, video: true, ...frame() };
        } catch (e) {
          if (e?.name === "AbortError") throw e;
          /* fall through to keeping the file whole */
        }
      }
      if (!saved) {
        const mb = clip.file.size / (1024 * 1024);
        if (mb > MAX_ANIMATED_MB) {
          throw new Error(`This phone cannot cut videos, and that one is ${mb.toFixed(1)} MB whole; the limit is ${MAX_ANIMATED_MB} MB.`);
        }
        const type = /^video\//.test(clip.file.type) ? clip.file.type : "video/mp4";
        const data = await blobToDataUrl(new Blob([clip.file], { type }));
        saved = { image: data, animated: true, t0, t1, ...frame() };
      }
      onSave(saved);
      advance();
    } catch (e) {
      if (e?.name !== "AbortError") setErr(e?.message || "That video could not be prepared.");
    } finally {
      abortRef.current = null;
      setProgress(null);
      setBusy(false);
    }
  };

  /* Render at the screen's own aspect ratio. Because it matches, the
     object-cover in the chat is a plain scale — no second crop, so the
     preview above is exactly the result. */
  const save = () => {
    if (!src || !imgSize || busy) return;
    if (clip) { saveClip(); return; }
    /* A canvas holds one frame, so baking the crop would freeze a GIF. It is
       stored as it is, with the framing as numbers, and the chat lays it out
       the same way this preview does (see FramedImage). */
    if (animated) {
      onSave({ image: src, animated: true, ...frame() });
      advance();
      return;
    }
    setBusy(true);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const fit = Math.min(1, 1600 / Math.max(vp.w * dpr, vp.h * dpr));
    const cw = Math.max(2, Math.round(vp.w * dpr * fit));
    const ch = Math.max(2, Math.round(vp.h * dpr * fit));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const k2 = cw / vp.w; // stage px -> canvas px
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, cw, ch);
    const img = new Image();
    img.onload = () => {
      const dw = draw.w * k2;
      const dh = draw.h * k2;
      const cx = cw / 2 + pos.x * k2;
      const cy = ch / 2 + pos.y * k2;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      onSave({
        original: src,
        image: canvas.toDataURL("image/jpeg", 0.88),
        ...frame(),
      });
      advance();
    };
    img.onerror = () => setBusy(false);
    img.src = src;
  };

  const mediaStyle = draw
    ? {
        width: draw.w,
        height: draw.h,
        transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px)`,
        opacity,
      }
    : null;

  return (
    <Modal title="Chat background" onClose={onClose} wide={screen.w >= 900} footer={src && (
      <div className="flex items-center gap-2">
        <Button
          onClick={() => (queue.length ? advance() : fileRef.current?.click())}
          disabled={busy}
          className="flex-1"
        >
          {queue.length ? "Skip this one" : "Choose another"}
        </Button>
        <AccBtn onClick={save} disabled={busy} className="flex-1">{busy ? (clip ? "Preparing…" : "Applying…") : queue.length ? "Add, then the next" : initial ? "Use this crop" : "Add background"}</AccBtn>
      </div>
    )}>
      <div ref={boxRef} className="space-y-4">
        <Segmented
          value={mode}
          onChange={changeMode}
          options={[{ id: "phone", label: "Phone" }, { id: "desktop", label: "Desktop" }]}
        />
        {!src ? (
          <button
            onClick={() => fileRef.current?.click()}
            type="button"
            className="nv-frame-pick"
          >
            <ImageIcon size={24} strokeWidth={1.5} aria-hidden="true" />
            <span>Choose pictures, GIFs or videos</span>
          </button>
        ) : (
          <>
            <div
              ref={frameRef}
              {...(busy ? {} : handlers)}
              className="nv-frame-stage"
              style={{ width: frameW, height: frameH, touchAction: "none" }}
            >
              {/* the real screen, drawn at full size and shrunk to fit —
                  every proportion inside is the phone's own */}
              <div
                className="absolute top-0 left-0 origin-top-left"
                style={{ width: vp.w, height: vp.h, transform: `scale(${k})` }}
              >
                {imgSize && draw && (clip ? (
                  <ClipPreview
                    url={clip.url}
                    start={trim[0]}
                    end={trim[1]}
                    hold={busy ? trim[0] : hold}
                    videoRef={clipVideo}
                    className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
                    style={mediaStyle}
                  />
                ) : (
                  <img
                    src={src}
                    alt=""
                    draggable={false}
                    className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
                    style={mediaStyle}
                  />
                ))}
                {chrome && <ChatChromeMock theme={theme} />}
              </div>

              {progress != null && <ClipProgress value={progress} onCancel={() => abortRef.current?.abort()} />}
            </div>

            <div className="nv-frame-hint">
              <p className="nv-meta">
                {queue.length > 0 && `${done + 1} of ${done + 1 + queue.length}. `}Drag to move it.
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setChrome((v) => !v)}>{chrome ? "Hide the chat" : "Show the chat"}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={reset}>Reset</Button>
            </div>

            {clip && clip.duration > 0 && (
              <TrimBar
                duration={clip.duration}
                start={trim[0]}
                end={trim[1]}
                max={MAX_BG_CLIP}
                onChange={(a, b) => setTrim([a, b])}
                onHold={setHold}
                videoRef={clipVideo}
              />
            )}
            <Slider label="Zoom" value={scale} min={BG_MIN_ZOOM} max={BG_MAX_ZOOM} step={0.01} onChange={setZoom} fmt={(v) => `${v.toFixed(2)}×`} />
            <Slider label={clip ? "Clip opacity" : "Picture opacity"} value={opacity} min={0.05} max={1} step={0.05} onChange={setOpacity} fmt={(v) => `${Math.round(v * 100)}%`} />
          </>
        )}
        {err && <p role="alert" className="nv-form-error">{err}</p>}
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = [...(e.target.files || [])];
            try { await pickFiles(files); }
            finally { e.target.value = ""; }
          }}
        />
      </div>
    </Modal>
  );
}
