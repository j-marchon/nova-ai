import { useEffect, useState } from "react";

/* "auto" follows the phone's own light/dark setting, live. Returns the scheme
   actually in force, "dark" or "light", and keeps the page behind the app
   (overscroll, the status bar on Android) in step with it. */
const query = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null);

export function useSystemLight() {
  const [light, setLight] = useState(() => !!query()?.matches);
  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const on = (e) => setLight(e.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return light;
}

/* The phone's clock and battery icons follow Nova's scheme; left alone they
   follow the phone's, dark on dark. Before WebView 140 the page stops below
   the bar and the bar stays black (Capacitor's SystemBars), so light icons. */
export const barStyle = (scheme, ua = navigator.userAgent) =>
  scheme === "light" && Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? 140) >= 140 ? "LIGHT" : "DARK";

export function useResolvedScheme(pref) {
  const sysLight = useSystemLight();
  const scheme = pref === "auto" ? (sysLight ? "light" : "dark") : pref === "light" ? "light" : "dark";
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = scheme;
    root.classList.toggle("dark", scheme === "dark");
    /* the page itself takes --nv-bg (styles/tokens.css), so a skin's own colour wins */
    const bg = scheme === "light" ? "#f6f7f8" : "#0d0e0f";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
    const cap = window.Capacitor;
    if (cap?.isNativePlatform?.()) cap.Plugins?.SystemBars?.setStyle({ style: barStyle(scheme) })?.catch?.(() => {});
  }, [scheme]);
  return scheme;
}
