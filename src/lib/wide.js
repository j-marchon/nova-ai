import { useSyncExternalStore } from "react";

/* Whether the window is wide enough for the desktop layout (the sidebar, menus
   at the pointer): the same 1024px as the stylesheets. */
const query = () => (typeof window === "undefined" ? null : window.matchMedia?.("(min-width: 1024px)"));

export const isWide = () => !!query()?.matches;

const watch = (changed) => {
  const q = query();
  q?.addEventListener?.("change", changed);
  return () => q?.removeEventListener?.("change", changed);
};
export const useWide = () => useSyncExternalStore(watch, isWide, () => false);
