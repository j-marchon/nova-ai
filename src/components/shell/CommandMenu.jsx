import { useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, BookOpen, Globe, LayoutGrid, Pencil, Search, Settings as Cog, X } from "lucide-react";
import { Media } from "../media.jsx";
import { popFrom, pageSlide } from "../motion/effects.js";
import { useBackLayer } from "../ui.jsx";
import { fold, keyText, rank, useAllCommands } from "../../lib/command.js";
import { useWide } from "../../lib/wide.js";
import { ChatPic } from "./ChatList.jsx";
import { lineOf, searchText, snippet, timeOf } from "./chats.js";

/* The sections of Settings (SettingsPage.jsx), with other words they are found by */
const SETTINGS = [
  { id: "connection", label: "Connection", words: "model provider api key openrouter google connect nova bridge subscriptions local claude chatgpt subscription computer pair usage tokens cost spend fallback" },
  { id: "writing", label: "Writing", words: "replies length style prompt preset memory summary scope context tokens banned translate translation voice read aloud" },
  { id: "chats", label: "Chats", words: "phone bubble width text size colour activity" },
  { id: "look", label: "Look", words: "theme dark light skin appearance text size background motion icon colour font" },
  { id: "data", label: "Data", words: "backup export restore import sync clear delete" },
  { id: "about", label: "About", words: "info update version release guide help licence shortcuts support diagnostics new" },
];
const LIBRARY = [
  { id: "characters", label: "Characters", words: "cards people" },
  { id: "universes", label: "Universes", words: "worlds" },
  { id: "stories", label: "Stories", words: "write" },
  { id: "personas", label: "Personas", words: "you" },
  { id: "lorebooks", label: "Lorebooks", words: "world info lore" },
];

const Globed = () => <span className="nv-chat-nopic"><Globe size={16} strokeWidth={1.6} aria-hidden="true" /></span>;

/* The words around a match, the match itself marked */
function Said({ text, q }) {
  const at = text.toLowerCase().indexOf(q);
  return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>;
}

/* what answers the words typed: [{ title, items: [{ id, label, sub, pic, icon, keys, end, run, edit }] }] */
function find({ data, chats, about, commands, query, go }) {
  const q = query.trim(), low = q.toLowerCase();
  const chatItem = (c, sub) => {
    const a = about(c);
    return { id: `chat-${c.id}`, label: a.name, sub: sub || a.line, pic: <ChatPic about={a} />, end: timeOf(c.updatedAt), run: (o) => go.openChat(c.id, o) };
  };
  const action = (c) => ({ id: `do-${c.id}`, label: c.label, sub: c.hint, icon: c.icon, keys: c.key, run: c.run });
  const actions = commands.filter((c) => c.menu !== false);
  if (!q) return [];

  /* the best of a list, at most `max` */
  const best = (list, name, more, max) => list.map((x) => [rank(q, name(x), more(x)), x]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).slice(0, max);
  const named = (x) => x.name || "Unnamed";
  const byName = best(chats, (c) => about(c).name, (c) => `${about(c).who} ${about(c).cast}`, 6);
  const shown = new Set(byName.map(([, c]) => c.id));
  const said = low.length < 2 ? [] : chats.filter((c) => !shown.has(c.id) && searchText(c).includes(low)).slice(0, 8);
  const group = (title, hits, item) => ({ title, best: hits[0]?.[0], items: hits.map(([, x]) => item(x)) });
  return [
    group("Chats", byName, (c) => chatItem(c)),
    group("Characters", best(data.characters, named, (c) => (c.tags || []).join(" "), 6), (c) => ({
      id: `person-${c.id}`, label: named(c), sub: lineOf(c.tagline, 120), pic: c.avatar ? <Media src={c.avatar} alt="" thumb={160} /> : "", end: "New chat",
      run: () => go.start("character", c), edit: () => go.edit("characters", c),
    })),
    group("Universes", best(data.universes, named, () => "", 4), (u) => ({
      id: `world-${u.id}`, label: named(u), sub: lineOf(u.tagline, 120), pic: u.avatar ? <Media src={u.avatar} alt="" thumb={160} /> : <Globed />, end: "New chat",
      run: () => go.start("universe", u), edit: () => go.edit("universes", u),
    })),
    group("Stories", best(data.stories || [], named, () => "", 4), (s) => ({ id: `story-${s.id}`, label: named(s), icon: BookOpen, run: () => go.openStory(s.id) })),
    group("Actions", best(actions, (c) => c.label, (c) => c.words || "", 6), action),
    group("Library", best(LIBRARY, (s) => s.label, (s) => `library ${s.words}`, 5), (s) => ({ id: `lib-${s.id}`, label: s.label, sub: "Library", icon: LayoutGrid, run: (o) => go.section("create", s.id, o) })),
    group("Settings", best(SETTINGS, (s) => s.label, (s) => `settings ${s.words}`, 5), (s) => ({ id: `set-${s.id}`, label: s.label, sub: "Settings", icon: Cog, run: (o) => go.section("settings", s.id, o) })),
    { title: "Said in chats", best: 3.5, items: said.map((c) => ({ ...chatItem(c), sub: <Said text={snippet(c, low)} q={low} />, id: `said-${c.id}` })) },
  ].filter((g) => g.items.length).sort((a, b) => a.best - b.best);
}

/* Ctrl+K, and the search of the phone's Chats page: go anywhere, or do
   something. Only the field until something is typed. { data, chats, about, query (typed already), byKey (no motion),
     go: { openChat, start, edit, openStory, section }, onClose } */
export function CommandMenu({ data, chats, about, query = "", byKey = false, go, onClose }) {
  const wide = useWide();
  const id = useId();
  const root = useRef(null), field = useRef(null), list = useRef(null);
  const commands = useAllCommands();
  const [typed, setTyped] = useState(query);
  const q = useDeferredValue(typed);
  const [at, setAt] = useState(0);
  const groups = find({ data, chats, about, commands, query: q, go });
  const items = groups.flatMap((g) => g.items);
  const on = Math.min(at, items.length - 1);

  useBackLayer(onClose, () => root.current);
  useLayoutEffect(() => {
    if (byKey) return;
    if (wide) popFrom(root.current); else pageSlide(root.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* after useBackLayer, so the page takes the focus back when this is gone */
  useEffect(() => {
    const before = document.activeElement;
    field.current?.focus({ preventScroll: true });
    return () => { if (before?.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" }); }, [on, q]);

  /* the menu is gone before what was chosen starts */
  const choose = (run, o) => { onClose(); run(o || {}); };
  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onClose(); return; }
    if (e.key === "Tab") {
      /* the field, the edit buttons and Close: focus stays in here */
      const stops = [...root.current.querySelectorAll("input, button")].filter((b) => b.getClientRects().length);
      const next = stops[(stops.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + stops.length) % stops.length];
      e.preventDefault(); next?.focus();
      return;
    }
    if (e.target !== field.current || !items.length) return;
    const to = { ArrowDown: (on + 1) % items.length, ArrowUp: (on - 1 + items.length) % items.length }[e.key];
    if (to != null) { e.preventDefault(); setAt(to); }
    else if (e.key === "Enter") { e.preventDefault(); choose(items[on].run, { byKey: true }); }
  };

  let n = -1;
  const inside = (
    <>
      <div className="nv-cmd-top">
        {wide ? <Search className="nv-cmd-glass" size={18} strokeWidth={1.8} aria-hidden="true" /> : <button type="button" className="nv-cmd-btn" onClick={onClose} aria-label="Back"><ArrowLeft size={22} strokeWidth={1.8} aria-hidden="true" /></button>}
        <input
          ref={field} value={typed} onChange={(e) => { setTyped(e.target.value); setAt(0); if (list.current) list.current.scrollTop = 0; }}
          placeholder={wide ? "Search, or type what you want to do" : "Search"} aria-label="Search chats, characters, settings and actions"
          role="combobox" aria-expanded={items.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={on >= 0 ? `${id}-${on}` : undefined}
          autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
        />
        {typed && <button type="button" className="nv-cmd-btn" onClick={() => { setTyped(""); setAt(0); field.current?.focus(); }} aria-label="Clear"><X size={18} strokeWidth={1.8} aria-hidden="true" /></button>}
      </div>
      <div className="nv-cmd-list" hidden={!q.trim()} id={`${id}-list`} role="listbox" aria-label="Results" ref={list} data-quiet={fold(q) !== fold(typed) ? "1" : undefined}>
        {groups.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <div className="nv-label nv-cmd-title" aria-hidden="true">{g.title}</div>
            {g.items.map((it) => {
              n += 1;
              const ix = n, Icon = it.icon;
              return (
                <div key={it.id} className="nv-cmd-row" role="presentation" data-on={ix === on ? "1" : undefined} onPointerMove={(e) => { if (e.pointerType === "mouse" && ix !== on) setAt(ix); }}>
                  <div id={`${id}-${ix}`} role="option" aria-selected={ix === on} className="nv-cmd-item" onClick={() => choose(it.run)}>
                    {it.pic != null ? <span className="nv-row-pic">{it.pic}</span> : <span className="nv-cmd-icon">{Icon && <Icon size={18} strokeWidth={1.7} aria-hidden="true" />}</span>}
                    <span className="nv-row-text"><span className="nv-cmd-label">{it.label}</span>{it.sub && <span className="nv-cmd-sub">{it.sub}</span>}</span>
                    {it.end && <span className="nv-cmd-end">{it.end}</span>}
                    {it.keys && <kbd>{keyText(it.keys)}</kbd>}
                  </div>
                  {it.edit && <button type="button" className="nv-cmd-btn" onClick={() => choose(it.edit)} aria-label={`Edit ${it.label}`} data-tip="Edit"><Pencil size={16} strokeWidth={1.7} aria-hidden="true" /></button>}
                </div>
              );
            })}
          </div>
        ))}
        {!items.length && <p className="nv-cmd-none nv-sub">Nothing found for “{q.trim()}”.</p>}
      </div>
    </>
  );
  const dialog = { ref: root, role: "dialog", "aria-modal": "true", "aria-label": "Search", tabIndex: -1, onKeyDown };
  return createPortal(
    wide ? (
      <div className="nv-cmd fixed inset-0 z-[60]" data-motion-hold="">
        <div className="nv-scrim absolute inset-0" onClick={onClose} />
        <div {...dialog} className="nv-popup nv-cmd-panel">{inside}</div>
      </div>
    ) : <div {...dialog} className="nv-cmd nv-screen nv-kb nv-safe-x fixed inset-0 z-[60]" data-motion-hold="">{inside}</div>,
    document.querySelector(".nv-root") || document.body,
  );
}
