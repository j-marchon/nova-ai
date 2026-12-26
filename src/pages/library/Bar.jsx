import { useLayoutEffect, useRef, useState } from "react";
import { Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { Button, ScrollTabs } from "../../components/ui.jsx";

export const SECTIONS = [
  { id: "characters", label: "Characters", one: "character" },
  { id: "universes", label: "Universes", one: "universe" },
  { id: "stories", label: "Stories", one: "story" },
  { id: "personas", label: "Personas", one: "persona" },
  { id: "lorebooks", label: <>Lore<span className="lib-long">books</span></>, words: "lorebooks", one: "lorebook" },
];

/* the same tool as a button with a word on a computer, and as an icon in the
   title's row on a phone */
function Tool({ wide, icon: Icon, label, word, count, ...props }) {
  const badge = count > 0 && <span className="lib-badge nv-num">{count}</span>;
  return wide
    ? <Button icon={Icon} aria-label={label} title={label} {...props}><span className={props.variant ? undefined : "lib-word"}>{word}</span>{badge}</Button>
    : <button type="button" className="nv-head-btn relative" aria-label={label} data-on={props["aria-pressed"] ? "1" : undefined} aria-pressed={props["aria-pressed"]} onClick={props.onClick}><Icon size={21} strokeWidth={1.8} aria-hidden="true" />{badge}</button>;
}

/* The Library's one line: title, tabs, search, View (Filter on Chub), New.
   On a phone the tabs go under it, and the search takes the title's place. */
export function Bar({ wide, tab, onTab, chub, text, onText, onSearch, hint, view, onView, onNew }) {
  const [open, setOpen] = useState(false);
  const field = useRef(null), toggle = useRef(null), was = useRef(false);
  const finding = !wide && (open || !!text);
  const one = SECTIONS.find((s) => s.id === tab).one;
  useLayoutEffect(() => {
    if (finding && !was.current) field.current?.focus({ preventScroll: true });
    if (!finding && was.current && !wide) toggle.current?.querySelector("button")?.focus({ preventScroll: true });
    was.current = finding;
  }, [finding, wide]);
  const shut = () => { setOpen(false); onText(""); if (chub) onSearch(""); };
  return (
    <header className="lib-bar" data-finding={finding ? "1" : undefined}>
      <h1 className="nv-title lib-title">Library</h1>
      <ScrollTabs look="line" value={tab} className="lib-tabs">
        {SECTIONS.map((s) => <button key={s.id} type="button" aria-pressed={tab === s.id} onClick={() => { setOpen(false); onTab(s.id); }}><span>{s.label}</span></button>)}
      </ScrollTabs>
      {(wide || finding) && (
        <form role="search" className="lib-find" onSubmit={(e) => { e.preventDefault(); onSearch(text); if (!wide) field.current?.blur(); }}>
          <Search size={16} aria-hidden="true" />
          <input
            ref={field} value={text} onChange={(e) => onText(e.target.value)} placeholder={wide ? "Search" : hint} aria-label={hint} enterKeyHint="search"
            onKeyDown={(e) => { if (e.key === "Escape" && (text || finding)) { e.preventDefault(); e.stopPropagation(); shut(); } }}
          />
          {(finding || text) && <button type="button" onClick={shut} aria-label={wide ? "Clear search" : "Close search"}><X size={16} aria-hidden="true" /></button>}
        </form>
      )}
      <div className="lib-tools" ref={toggle}>
        {!wide && !finding && <Tool icon={Search} label={hint} onClick={() => setOpen(true)} />}
        {view && (!finding || chub) && <Tool wide={wide} icon={SlidersHorizontal} word={view.word} label={view.word} count={view.count} onClick={(e) => onView(e.currentTarget)} />}
        {!finding && <Tool wide={wide} icon={Plus} word="New" label={`New ${one}`} variant="primary" onClick={(e) => onNew(e.currentTarget)} />}
      </div>
    </header>
  );
}
