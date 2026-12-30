import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toLayout } from "../../lib/uiScale.js";

const TYPING = "input,textarea,select,[contenteditable]";

/* A chat opens on its last pixel, or on the first line of a last message too
   long for the view (a card's greeting), and stays there while pictures, fonts
   and the older rows settle, until the reader touches it or a reply starts.
   Returns a function that lets go, for anything else that moves the view. */
export function useOpening(ref, chatId, streaming) {
  const pinned = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    pinned.current = true;
    const land = () => {
      if (!pinned.current) return;
      const row = [...el.querySelectorAll("[data-chat-message]")].at(-1);
      const start = row && row.dataset.role !== "user"
        ? el.scrollTop + toLayout(row.getBoundingClientRect().top - el.getBoundingClientRect().top) - 12
        : Infinity;
      el.scrollTop = Math.min(start, el.scrollHeight);
    };
    const free = () => { pinned.current = false; };
    const onKey = (e) => { if (!e.target?.closest?.(TYPING)) free(); };
    land();
    const frame = requestAnimationFrame(land);
    const touches = ["wheel", "touchstart", "pointerdown"];
    for (const t of touches) el.addEventListener(t, free, { passive: true, capture: true });
    window.addEventListener("keydown", onKey);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(land);
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      cancelAnimationFrame(frame);
      for (const t of touches) el.removeEventListener(t, free, { capture: true });
      window.removeEventListener("keydown", onKey);
      ro?.disconnect();
    };
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  /* from here useFollow decides: a reply never moves a reader who is elsewhere */
  useLayoutEffect(() => { if (streaming) pinned.current = false; }, [streaming]);
  return () => { pinned.current = false; };
}

/* Whether the reader is most of a screen or more above the newest message. */
export function useAway(ref, chatId) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const look = () => setAway(el.scrollHeight - el.scrollTop - el.clientHeight > el.clientHeight * 0.8);
    look();
    el.addEventListener("scroll", look, { passive: true });
    return () => el.removeEventListener("scroll", look);
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  return away;
}
