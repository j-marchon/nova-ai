import { useEffect, useRef, useSyncExternalStore } from "react";

/* Everything the command menu (Ctrl+K), the keys and the list of keys (Ctrl+/)
   know. A page adds its own while it is on screen:

     useCommands(() => [{ id: "find", label: "Find in this chat", icon: Search, key: "mod+f", run }], [chatId]);

   { id, label, icon, run, hint, key, words, group, menu }
     hint   a second line in the menu
     key    "mod+f", "alt+ArrowUp", "r" ("mod" is Ctrl, Cmd on a Mac); pressing
            it runs the entry, and it is shown in the menu and in the list
     words  more words the search finds it by
     group  its heading in the list of keys ("Everywhere" for the shell's own)
     menu   false: only a key, not in the menu
   `run({ byKey })`: what a key starts must not animate. */

let lists = [];
let all = [];
const subs = new Set();
const changed = () => { all = lists.flat(); for (const fn of subs) fn(); };
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };

export const useAllCommands = () => useSyncExternalStore(subscribe, () => all, () => all);

export function useCommands(make, deps) {
  useEffect(() => {
    const list = make();
    lists = [...lists, list];
    changed();
    return () => { lists = lists.filter((l) => l !== list); changed(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/* opens the command menu from anywhere, with something typed already if given */
export const openCommand = (query = "") => window.dispatchEvent(new CustomEvent("nova-command", { detail: { query } }));

/* opens "New chat" from anywhere; with a character's id, choosing who joins them in a group chat */
export const openNewChat = (withId) => window.dispatchEvent(new CustomEvent("nova-new-chat", { detail: withId ? { first: { kind: "group", item: { memberIds: [withId], name: "" } } } : {} }));

/* ---------- keys ---------- */

export const isMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || "");

export function keyMatches(key, e) {
  const parts = key.split("+"), want = parts.pop();
  const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (parts.includes("mod") ? !mod : e.ctrlKey || e.metaKey) return false;
  if (parts.includes("alt") !== e.altKey) return false; // AltGr is Ctrl+Alt: never one of ours
  if (/^\d$/.test(want)) return !e.shiftKey && (e.key === want || e.code === `Digit${want}`);
  /* where "/" or "," sits behind Shift (a Portuguese keyboard) it still counts */
  if (/^[^a-z]$/i.test(want)) return e.key === want;
  return parts.includes("shift") === e.shiftKey && e.key.toLowerCase() === want.toLowerCase();
}

const NAMES = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Escape: "Esc" };
/* "mod+k" as it is shown: Ctrl K */
export const keyText = (key) => key.split("+").map((p) => (
  p === "mod" ? (isMac ? "⌘" : "Ctrl") : p === "alt" ? (isMac ? "⌥" : "Alt") : p === "shift" ? "Shift" : NAMES[p] || (p.length === 1 ? p.toUpperCase() : p)
)).join(" ");

const writing = (el) => !!el?.closest?.("textarea, select, [contenteditable]:not([contenteditable='false']), input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=file])");

/* The one listener for them all, mounted by the shell. `blocked`: something
   (a pop-up) is in front of the page. The newest list wins a key two want. */
export function useCommandKeys(blocked) {
  const ref = useRef(blocked);
  ref.current = blocked;
  useEffect(() => {
    const down = (e) => {
      if (e.defaultPrevented || e.isComposing || (e.repeat && !e.altKey) || ref.current?.()) return;
      const hit = all.findLast((c) => c.key && keyMatches(c.key, e));
      if (!hit) return;
      if (writing(e.target)) {
        if (!hit.key.startsWith("mod+") && !(hit.key.startsWith("alt+") && !isMac)) return;
        if (hit.key === "mod+b" && e.target.closest("[contenteditable]")) return; // bold
      }
      e.preventDefault();
      hit.run({ byKey: true });
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
}

/* ---------- search ---------- */

/* without accents or capitals, so "joao" finds João */
export const fold = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/* How well a name answers what was typed: every word typed has to begin a word
   of it. 0 is best, -1 is not at all. `more`: words that count for less. */
export function rank(query, name, more = "") {
  const typed = fold(query).split(/\s+/).filter(Boolean);
  const words = fold(name).split(/[^\p{L}\p{N}]+/u), extra = fold(more).split(/[^\p{L}\p{N}]+/u);
  const starts = (list, t) => list.some((w) => w.startsWith(t));
  if (fold(name).startsWith(typed.join(" "))) return 0;
  if (typed.every((t) => starts(words, t))) return words[0].startsWith(typed[0]) ? 1 : 2;
  return typed.every((t) => starts(words, t) || starts(extra, t)) ? 3 : -1;
}

/* ---------- a place inside a page ---------- */

/* Settings and the Library hold their own tab. `openSection("settings", "connection")`
   asks for one; the page answers with useSection("settings", (id, action) => …),
   also when it only mounts afterwards. */
let wanted = null;
export function openSection(page, id, action) {
  wanted = { page, id, action };
  window.dispatchEvent(new Event("nova-section"));
}
function takeSection(page) {
  if (wanted?.page !== page) return null;
  const w = wanted;
  wanted = null;
  return w;
}
export function useSection(page, go) {
  const ref = useRef(go);
  ref.current = go;
  useEffect(() => {
    const take = () => { const w = takeSection(page); if (w) ref.current(w.id, w.action); };
    take();
    window.addEventListener("nova-section", take);
    return () => window.removeEventListener("nova-section", take);
  }, [page]);
}
