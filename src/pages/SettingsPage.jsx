import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Database, Info, MessageCircle, Palette, PenLine, Plug, Search, X } from "lucide-react";
import { version } from "../../package.json";
import { AboutPanel } from "../components/AboutPanel.jsx";
import { ErrorBoundary } from "../components/ErrorBoundary.jsx";
import { useEndpointLabel } from "../components/models.jsx";
import { pageSlide } from "../components/motion/effects.js";
import { Block, Button, PageHead, Row, TextInput, useBackLayer, useNeedsSetup } from "../components/ui.jsx";
import { useInstalledSkins } from "../components/useSkin.js";
import { useSection } from "../lib/command.js";
import { backupLine, lastBackup } from "../lib/lastBackup.js";
import { activeCustomStyle, activePreset } from "../lib/styles.js";
import { shortVersion } from "../lib/updates.js";
import { useWide } from "../lib/wide.js";
import { skinList, skinOf, skinScheme } from "../skins/skins.js";
import { Chats } from "./settings/Chats.jsx";
import { Connection } from "./settings/Connection.jsx";
import { Data } from "./settings/Data.jsx";
import { findSettings, settingEl } from "./settings/find.js";
import { AppearancePanel } from "./settings/Look.jsx";
import { Writing } from "./settings/Writing.jsx";

/* The sections, in frames as the phone lists them. A phone shows this list
   first and each section as a page of its own; a wide window shows both. */
const GROUPS = [
  [{ id: "connection", label: "Connection", icon: Plug }],
  [{ id: "writing", label: "Writing", icon: PenLine }, { id: "chats", label: "Chats", icon: MessageCircle }, { id: "look", label: "Look", icon: Palette }],
  [{ id: "data", label: "Data", icon: Database }, { id: "about", label: "About", icon: Info }],
];
const SECTIONS = GROUPS.flat();
/* where other screens' older names for a section now live: [section, setting] */
const MOVED = { model: ["connection"], bridge: ["connection", "Subscriptions"], usage: ["connection", "Usage"], replies: ["writing"], memory: ["writing", "Context window"], backup: ["data"], update: ["about", "Updates"] };

const KEY = "nova-settings-section";
const lastSection = () => {
  try { const id = localStorage.getItem(KEY); return SECTIONS.some((x) => x.id === id) ? id : "connection"; } catch { return "connection"; }
};

/* the phone's back button and gesture close the section */
function BackLayer({ onBack, el }) {
  useBackLayer(onBack, el);
  return null;
}

export function SettingsPage({ data, update }) {
  const s = data.settings, ap = data.appearance;
  const setS = (patch) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  const setAp = (patch) => update((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const wide = useWide();
  const needsSetup = useNeedsSetup(s);
  const [first] = useState(() => (needsSetup ? "connection" : lastSection()));
  const [tab, setTab] = useState(null);
  const at = tab || (wide ? first : null);
  const [query, setQuery] = useState("");
  const body = useRef(null);
  const listAt = useRef(0); // how far the phone's list was scrolled
  const jump = useRef(null); // the setting to show once its section is drawn

  const go = (id, label) => {
    if (!at) listAt.current = window.scrollY || 0;
    jump.current = label || null;
    if (id === at) showWanted();
    else setTab(id);
    try { localStorage.setItem(KEY, id); } catch { /* storage off: it opens on Connection */ }
  };
  const showWanted = (closed = false) => {
    const label = jump.current;
    /* a prompt's own page covers the section: it closes first */
    const page = label && body.current?.querySelector(".nv-style-page [aria-label='Back to reply styles']");
    if (page && !closed) { page.click(); requestAnimationFrame(() => showWanted(true)); return; }
    jump.current = null;
    const el = label && body.current && settingEl(body.current, label);
    if (!el) return;
    if (el.getAttribute("aria-expanded") === "false") el.click();
    el.scrollIntoView?.({ block: "center" });
    (el.matches("button, a") ? el : el.querySelector("button, input, select, a"))?.focus({ preventScroll: true });
    el.classList.add("nv-found");
    setTimeout(() => el.classList.remove("nv-found"), 1600);
  };
  useSection("settings", (id) => { const [section, label] = MOVED[id] || [id]; setQuery(""); if (SECTIONS.some((x) => x.id === section)) go(section, label); });

  const drawn = useRef(at);
  useLayoutEffect(() => {
    if (drawn.current === at) return;
    drawn.current = at;
    if (typeof window.matchMedia === "function") window.scrollTo(0, at || wide ? 0 : listAt.current);
    if (!wide) pageSlide(body.current, { back: !at });
  }, [at, wide]);
  useEffect(() => { if (jump.current) showWanted(); }, [at]);

  const hits = query.trim() ? findSettings(query.trim()) : null;
  const nameOf = (id) => SECTIONS.find((x) => x.id === id).label;
  const search = (
    <div className="nv-set-search">
      <Search size={16} aria-hidden="true" />
      <TextInput type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a setting" aria-label="Find a setting"
        onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } if (e.key === "Enter" && hits?.[0]) go(hits[0].section, hits[0].label); }} />
      {query && <Button size="sm" variant="ghost" icon={X} aria-label="Clear" onClick={() => setQuery("")} />}
    </div>
  );
  const found = hits && (hits.length
    ? <Block>{hits.slice(0, 12).map((h) => <Row key={h.section + h.label} label={h.label} sub={nameOf(h.section)} onClick={() => go(h.section, h.label)} />)}</Block>
    : <p className="nv-set-note nv-set-none" role="status">No setting matches "{query.trim()}".</p>);

  const section = at && (
    <ErrorBoundary inline key={at}>
      <div className="nv-set-stack">
        {at === "connection" && <Connection data={data} s={s} setS={setS} />}
        {at === "writing" && <Writing s={s} setS={setS} update={update} />}
        {at === "chats" && <Chats s={s} setS={setS} ap={ap} setAp={setAp} />}
        {at === "look" && <AppearancePanel ap={ap} onChange={setAp} />}
        {at === "data" && <Data data={data} update={update} />}
        {at === "about" && <AboutPanel data={data} update={update} />}
      </div>
    </ErrorBoundary>
  );

  if (wide) return (
    <div className="nv-set">
      <aside className="nv-set-side">
        <h1 className="nv-title">Settings</h1>
        {search}
        {found || (
          <nav aria-label="Settings sections">
            {SECTIONS.map((x) => (
              <button key={x.id} type="button" className="nv-set-tab" aria-current={at === x.id ? "page" : undefined} onClick={() => go(x.id)}>
                <x.icon size={16} strokeWidth={1.6} aria-hidden="true" />{x.label}
                {x.id === "connection" && needsSetup && <span className="nv-dot nv-beacon" aria-label="Setup needed" />}
              </button>
            ))}
          </nav>
        )}
      </aside>
      <div className="nv-set-body" ref={body}>
        <h2 className="nv-title">{nameOf(at)}</h2>
        {section}
      </div>
    </div>
  );

  if (at) return (
    <div className="nv-page-wrap" ref={body}>
      <BackLayer onBack={() => setTab(null)} el={() => body.current} />
      <header className="nv-set-back">
        <Button variant="icon" icon={ArrowLeft} aria-label="Back to Settings" onClick={() => setTab(null)} />
        <h1 className="nv-title">{nameOf(at)}</h1>
      </header>
      {section}
    </div>
  );

  return (
    <div className="nv-page-wrap" ref={body}>
      <PageHead mark title="Settings" />
      {search}
      {found || <SectionList data={data} needsSetup={needsSetup} go={go} />}
    </div>
  );
}

/* the phone's list, each section with what it is set to now */
function SectionList({ data, needsSetup, go }) {
  const s = data.settings, ap = data.appearance;
  const endpoint = useEndpointLabel(s);
  useInstalledSkins();
  const skin = skinOf(ap);
  const theme = { dark: "Dark", light: "Light", auto: "Like the device" }[skinScheme(skin) || ap.scheme || "dark"];
  const value = {
    connection: needsSetup ? "Not set up" : endpoint.status === "fail" ? "Not answering" : endpoint.label,
    writing: (activePreset(s).custom && activeCustomStyle(s)?.name) || activePreset(s).name,
    chats: s.phoneOn === false ? "Phone off" : "Phone on",
    look: `${skinList().find((k) => k.id === skin)?.name} · ${theme}`,
    data: lastBackup() ? `Backup ${backupLine(lastBackup()).split(" · ")[0]}` : "No backup yet",
    about: shortVersion(version),
  };
  return (
    <div className="nv-set-stack nv-set-list">
      {GROUPS.map((rows, i) => <Block key={i}>{rows.map((x) => <Row key={x.id} icon={x.icon} label={x.label} value={value[x.id]} onClick={() => go(x.id)} />)}</Block>)}
    </div>
  );
}
