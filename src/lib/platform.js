/* iOS: the Capacitor build on iPhone and iPad. Everything native is otherwise
   the same branch as Android (isNativePlatform). */
export const isIOS = () => globalThis.window?.Capacitor?.getPlatform?.() === "ios";

/* iOS has no system back, so a swipe in from the left edge plays the part of
   Android's predictive back: the same start / progress / cancel / commit
   events as the NovaBack plugin, so App.jsx drives both the same way.
   `skip()` true leaves a touch alone (a full-screen editor has its own swipe). */
export function edgeBack(skip = () => false, target = globalThis.window) {
  const subs = { start: [], progress: [], cancel: [], commit: [] };
  const emit = (name, data) => subs[name].forEach((fn) => fn(data));
  let enabled = false;
  let s = null;
  const width = () => target.innerWidth || 390;
  const start = (e) => {
    const t = e.touches?.[0];
    s = enabled && e.touches.length === 1 && t.clientX < 20 && !skip() ? { x: t.clientX, y: t.clientY, p: 0, at: e.timeStamp, v: 0, on: false } : null;
  };
  const move = (e) => {
    if (!s) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    if (!s.on) {
      if (Math.abs(t.clientY - s.y) > Math.max(10, dx)) { s = null; return; }
      if (dx < 10) return;
      s.on = true;
      emit("start", { progress: 0 });
    }
    if (e.cancelable) e.preventDefault();
    const p = Math.min(1, Math.max(0, dx / width()));
    s.v = ((p - s.p) * width()) / Math.max(1, e.timeStamp - s.at);
    s.p = p;
    s.at = e.timeStamp;
    emit("progress", { progress: p });
  };
  const end = () => {
    if (s?.on) emit(s.p > 1 / 3 || s.v > 0.6 ? "commit" : "cancel");
    s = null;
  };
  target.addEventListener("touchstart", start, { passive: true });
  target.addEventListener("touchmove", move, { passive: false });
  target.addEventListener("touchend", end);
  target.addEventListener("touchcancel", end);
  return {
    setEnabled: ({ enabled: on }) => { enabled = !!on; },
    addListener: (name, fn) => {
      subs[name]?.push(fn);
      return { remove: () => { subs[name] = subs[name].filter((f) => f !== fn); } };
    },
    destroy: () => {
      target.removeEventListener("touchstart", start);
      target.removeEventListener("touchmove", move);
      target.removeEventListener("touchend", end);
      target.removeEventListener("touchcancel", end);
    },
  };
}

/* where the app's Documents folder shows to the user (Files on iOS) */
export const docsRoot = () => (isIOS() ? "Files/On My iPhone/Nova" : "Documents");
