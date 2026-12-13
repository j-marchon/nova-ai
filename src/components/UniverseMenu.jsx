import { useState } from "react";
import { BarChart3, Globe, Pencil, Plus, Users } from "lucide-react";
import { Avatar, Button, Modal, ScrollTabs, TextInput } from "./ui.jsx";
import { WorldPanel } from "./WorldSheet.jsx";
import { amountOf, stateOf } from "../lib/play.js";

/* ---------- a universe's menu ----------

   Everything about a universe chat in one pop-up, a tab each, like
   Settings: Stats (everyone's numbers, changed by hand, and a stat added
   for everyone), World (where the scene is, its places, who is where and
   what happened lately) and Cast (Nova Scope). The button beside +, Nova
   Scope and a tap on someone's picture each open it at their own tab.
   What the newest reply waits on is played above the message box
   (StoryText.jsx PlayDock), never here. */

const TABS = [
  { id: "stats", label: "Stats", icon: BarChart3, play: true },
  { id: "world", label: "World", icon: Globe },
  { id: "cast", label: "Cast", icon: Users },
];

export function UniverseMenu({
  tab, onTab, who = "", onWho, title, userName, playing,
  state, people = [], onSaveStats, onAddStat,
  universe, chat, lead, worldBusy, news = [], onLead, onNarrate, onGo,
  cast, onClose,
}) {
  const tabs = TABS.filter((t) => playing || !t.play);
  const at = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  const head = (
    <ScrollTabs className="nv-menu-tabs" aria-label={`${title} sections`} value={at}>
      <span className="nv-tabs-marker" data-selection-marker aria-hidden />
      {tabs.map((t) => (
        <button key={t.id} type="button" onClick={() => onTab(t.id)} aria-pressed={at === t.id} data-tab={t.id}>
          <t.icon size={16} strokeWidth={1.6} aria-hidden />
          <span>{t.label}</span>
        </button>
      ))}
    </ScrollTabs>
  );
  return (
    <Modal title={title} onClose={onClose} fixed head={head}>
      <div data-testid="universe-hub" data-tab={at}>
        {at === "stats" && (
          <Stats key={who} people={people} who={who} onWho={onWho} state={state} userName={userName} onSave={onSaveStats} onAddStat={onAddStat} />
        )}
        {at === "world" && (
          <WorldPanel universe={universe} chat={chat} lead={lead} busy={worldBusy} news={news} onLead={onLead} onNarrate={onNarrate} onGo={onGo} />
        )}
        {at === "cast" && cast}
      </div>
    </Modal>
  );
}

/* the numbers as tiles: money first, other money, then stats */
const rowsOf = (state) => state ? [
  ...(state.currency ? [{ k: "currency", name: state.currency.name, n: state.currency.n }] : []),
  ...(state.others || []).map((o) => ({ k: `o:${o.name}`, name: o.name, n: o.n })),
  ...state.stats.map((s) => ({ k: `s:${s.name}`, name: s.name, n: s.n })),
] : [];

/* One person's numbers and things. With `edit` ({ [name]: text }) each
   number is a field. */
function Numbers({ state, edit, onEdit }) {
  const rows = rowsOf(state);
  const field = (r) => (
    <TextInput type="number" inputMode="numeric" value={edit[r.name] ?? ""} onChange={(e) => onEdit({ ...edit, [r.name]: e.target.value })} aria-label={r.name} className="!h-9 mt-0.5 !px-2 tabular-nums" />
  );
  const tile = "nv-hair rounded-2xl px-3 py-2 min-w-0";
  return (
    <>
      {rows.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {rows.map((r) => (
            <div key={r.k} className={tile}>
              <p className="text-[11px] text-[var(--nv-muted)] truncate">{r.name}</p>
              {edit ? field(r) : <p className="text-lg font-semibold tabular-nums text-[var(--nv-ink)]">{r.n}</p>}
            </div>
          ))}
        </div>
      )}
      <div>
        <p className="nv-label mb-2">Items</p>
        {state.items.length ? (
          edit ? (
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {state.items.map((i) => <li key={i.name} className={tile}><p className="text-[11px] text-[var(--nv-muted)] truncate">{i.name}</p>{field(i)}</li>)}
            </ul>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {state.items.map((i) => (
                <li key={i.name} className="nv-hair px-3 h-8 inline-flex items-center rounded-full text-sm text-[var(--nv-ink)]">{i.name}{i.n > 1 ? ` ×${i.n}` : ""}</li>
              ))}
            </ul>
          )
        ) : <p className="text-sm text-[var(--nv-faint)]">Nothing yet.</p>}
      </div>
    </>
  );
}

/* Everyone's numbers: pick a person, read them, Edit to change them (kept
   as the difference, chat.playEdits, so later gains and losses still add
   up), and a stat added for everyone in the universe. */
function Stats({ people, who, onWho, state, userName, onSave, onAddStat }) {
  const you = !who || who.toLowerCase() === userName.toLowerCase();
  const name = you ? userName : who;
  const mine = stateOf(state, you ? "" : name, userName) || { currency: null, stats: [], items: [], others: [] };
  const all = [...rowsOf(mine), ...mine.items];
  const [edit, setEdit] = useState(null);
  const [extra, setExtra] = useState("");
  const [stat, setStat] = useState({ name: "", value: "" });
  const save = () => {
    const out = [];
    for (const r of all) {
      const v = Math.round(Number(edit[r.name]));
      if (String(edit[r.name] ?? "").trim() !== "" && Number.isFinite(v) && v !== r.n) out.push({ thing: r.name, n: v - r.n });
    }
    for (const add of extra.split(",").map(amountOf)) if (add && add.n > 0) out.push(add);
    if (out.length) onSave(name, out);
    setEdit(null);
    setExtra("");
  };
  const addStat = (e) => {
    e.preventDefault();
    if (!stat.name.trim()) return;
    onAddStat(stat.name.trim(), Number(stat.value) || 0);
    setStat({ name: "", value: "" });
  };
  return (
    <div className="space-y-4" data-testid="person-stats" data-who={name}>
      <ul className="flex gap-1 overflow-x-auto -mx-1 px-1 pb-1" data-testid="hub-people" data-noswipe>
        {people.map((p) => {
          const on = p.name.toLowerCase() === name.toLowerCase();
          return (
            <li key={p.name} className="shrink-0">
              <button type="button" onClick={() => onWho(p.you ? "" : p.name)} aria-pressed={on} className={`w-[72px] min-h-[44px] flex flex-col items-center gap-1 rounded-2xl py-1.5 text-[var(--nv-ink)] ${on ? "nv-hair" : ""}`} style={on ? { background: "var(--nv-control)" } : undefined}>
                <Avatar src={p.src} name={p.name} size="w-11 h-11" />
                <span className="w-full px-1 text-[11px] text-center truncate">{p.name}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <section className="nv-block rounded-[var(--nv-r-block)] p-4 space-y-3" aria-label={`${name}'s stats`} data-testid="game-sheet">
        <Numbers state={mine} edit={edit} onEdit={setEdit} />
        {edit && <TextInput value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add: 2 Rope, 10 Fame" aria-label="Add" />}
        {edit ? (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => { setEdit(null); setExtra(""); }}>Cancel</Button>
            <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
          </div>
        ) : (
          <Button icon={Pencil} className="w-full" onClick={() => setEdit(Object.fromEntries(all.map((r) => [r.name, String(r.n)])))}>Edit</Button>
        )}
      </section>

      <form onSubmit={addStat} className="space-y-2" aria-label="New stat for everyone">
        <p className="nv-label px-1">New stat for everyone</p>
        <div className="flex gap-2">
          <TextInput value={stat.name} onChange={(e) => setStat({ ...stat, name: e.target.value })} placeholder="Name" aria-label="Stat name" />
          <TextInput type="number" inputMode="numeric" value={stat.value} onChange={(e) => setStat({ ...stat, value: e.target.value })} placeholder="0" aria-label="Starting value" className="!w-24 shrink-0" />
          <Button type="submit" icon={Plus} aria-label="Add stat" disabled={!stat.name.trim()} />
        </div>
      </form>
    </div>
  );
}
