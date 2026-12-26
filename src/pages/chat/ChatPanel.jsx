import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookMarked, BookOpen, Braces, Brain, Download, Gauge, Palette, Pencil, ScrollText, SlidersHorizontal } from "lucide-react";
import { ErrorBoundary } from "../../components/ErrorBoundary.jsx";
import { Button, Modal, Row, ScrollTabs, TextArea, ToggleRow } from "../../components/ui.jsx";
import { entryLabel, loreOptions, selectLore } from "../../lib/lore.js";
import { activeSummary, memoryCovered, sceneHead } from "../../lib/memory.js";
import { formatTokens } from "../../lib/tokens.js";

/* ---------- Chat settings ----------

   Everything about the open chat in one box, a tab for each part. `pages`
   draws each tab's content; only the open one is drawn, and a tab it does
   not hold is not offered. */
const TABS = [
  ["general", "General", SlidersHorizontal], ["memory", "Memory", Brain], ["lore", "Lorebooks", BookOpen],
  ["style", "Instructions", ScrollText], ["look", "Look", Palette], ["bookmarks", "Bookmarks", BookMarked], ["tokens", "Token use", Gauge], ["vars", "Variables", Braces],
];

export function ChatPanel({ tab, onTab, onClose, pages }) {
  const root = useRef(null);
  /* each tab opens at its top */
  useLayoutEffect(() => { const body = root.current?.closest(".nv-sheet-body"); if (body) body.scrollTop = 0; }, [tab]);
  return (
    <Modal title="Chat settings" wide fixed onClose={onClose}>
      <div ref={root} className="nv-chat-panel nv-chat-set" data-testid="chat-panel">
        <ScrollTabs className="nv-chat-set-tabs" aria-label="Chat settings sections" value={tab}>
          {TABS.filter(([id]) => pages[id]).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={tab === id} data-panel-tab={id} onClick={() => onTab(id)}>
              <Icon size={17} strokeWidth={1.7} aria-hidden /><span>{label}</span>
            </button>
          ))}
        </ScrollTabs>
        <div key={tab} className="nv-panel-page"><ErrorBoundary inline resetKey={tab}>{pages[tab]?.()}</ErrorBoundary></div>
      </div>
    </Modal>
  );
}

export function GeneralPage({ scene, onRename, onExport, children }) {
  return (
    <div className="space-y-5">
      {scene && <p className="nv-sub">{scene}</p>}
      <div className="nv-panel-rows">
        <Row icon={Pencil} label="Rename" onClick={onRename} chevron={false} />
        <Row icon={Download} label="Export" onClick={onExport} chevron={false} />
      </div>
      <section className="space-y-3">
        <h3 className="nv-title">You are</h3>
        {children}
      </section>
    </div>
  );
}

/* the scene in one line: where, when and the weather, or the start of what was written by hand */
export function sceneLine(text) {
  const { place, when, weather } = sceneHead(text);
  const line = [place, when, weather].filter(Boolean).join(", ");
  /* a note in brackets, [Place: the attic] [Mira: by the window], reads as a sentence */
  const plain = String(text || "").replace(/\[(?:(?:time|when|date|place|where|location|weather)\s*:\s*)?([^\]]+)\]/gi, (_, t) => `${t.trim().charAt(0).toUpperCase()}${t.trim().slice(1).replace(/[.,]$/, "")}.`);
  return line || plain.replace(/\s+/g, " ").trim();
}

/* ---------- Memory ----------

   Both notes, readable and editable: a summary that got a name wrong is
   fixed by hand rather than by arguing with it in the chat. */
function NoteSection({ title, status, error, children }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline gap-2">
        <h3 className="nv-title">{title}</h3>
        <span className="nv-meta truncate">{status}</span>
      </div>
      {children}
      {error && <p className="nv-meta" style={{ color: "var(--nv-danger)" }}>Last update failed: {error}</p>}
    </section>
  );
}

function NoteButtons({ onUpdate, updating, canUpdate, onClear, canClear }) {
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" onClick={onUpdate} disabled={!canUpdate} aria-busy={updating || undefined}>
        {updating ? "Updating…" : "Update now"}
      </Button>
      {canClear && <Button size="sm" variant="ghost" onClick={onClear} className="ml-auto">Clear</Button>}
    </div>
  );
}

export function MemoryPage({ chat, settings, busy, writer, onSave, onUpdate }) {
  const memory = chat.memory;
  const scene = chat.scene;
  const msgs = chat.messages;
  const [mem, setMem] = useState(activeSummary(msgs, memory));
  const [sc, setSc] = useState(scene?.text || "");
  /* While a field is being edited, a background update does not replace it. */
  const [memDirty, setMemDirty] = useState(false);
  const [scDirty, setScDirty] = useState(false);
  const saveMem = () => { if (memDirty) { onSave("memory", mem); setMemDirty(false); } };
  const saveSc = () => { if (scDirty) { onSave("scene", sc); setScDirty(false); } };
  /* saved on leaving the box, the page or the panel, like the rest of the chat's settings */
  const leaving = useRef(null);
  leaving.current = () => { saveMem(); saveSc(); };
  useEffect(() => () => leaving.current(), []);
  const memNow = activeSummary(msgs, memory);
  const scNow = scene?.text || "";
  useEffect(() => { if (!memDirty) setMem(memNow); }, [memNow, memDirty]);
  useEffect(() => { if (!scDirty) setSc(scNow); }, [scNow, scDirty]);

  const covered = memoryCovered(msgs, memory);
  const memOn = settings.memoryOn !== false;
  const sceneOn = settings.sceneEvery > 0;

  return (
    <div className="space-y-6">
      <NoteSection title="Scene" status={!sceneOn ? "off" : `every ${settings.sceneEvery} replies`} error={scene?.error}>
        <TextArea
          rows={5}
          aria-label="Scene"
          value={sc}
          onChange={(e) => { setScDirty(true); setSc(e.target.value); }}
          onBlur={saveSc}
          placeholder={"Time: …\nLocation: …\nPresent: …"}
        />
        <NoteButtons
          onUpdate={() => onUpdate("scene")}
          updating={busy === "scene"}
          canUpdate={!busy && msgs.length > 0}
          canClear={!!sc}
          onClear={() => { onSave("scene", ""); setScDirty(false); setSc(""); }}
        />
      </NoteSection>

      <NoteSection
        title="Story so far"
        status={!memOn ? "off" : covered ? `first ${covered} message${covered === 1 ? "" : "s"}` : ""}
        error={memory?.error}
      >
        <TextArea
          rows={9}
          aria-label="Story so far"
          value={mem}
          onChange={(e) => { setMemDirty(true); setMem(e.target.value); }}
          onBlur={saveMem}
          placeholder="Written automatically as old messages leave the window. You can write it too."
        />
        <NoteButtons
          onUpdate={() => onUpdate("memory")}
          updating={busy === "memory"}
          canUpdate={!busy && msgs.length > 4}
          canClear={!!mem}
          onClear={() => { onSave("memory", ""); setMemDirty(false); setMem(""); }}
        />
      </NoteSection>
      <p className="nv-sub">Written by {writer}. What you type is saved when you leave the box.</p>
    </div>
  );
}

/* ---------- Lorebooks ---------- */

/* why an entry goes with the next reply, in words */
export const loreReason = (e) => (e.why === "always on" ? "On every turn" : e.why === "sticky" ? "Still active from before" : `Because of "${e.key}"`);

/* What this chat's lorebooks would send right now. */
export function activeLore({ chat, people, settings, books }) {
  if (settings.loreOn === false || !books.length) return { active: [], dropped: 0 };
  return selectLore(books, chat.messages, loreOptions({ settings, ...people, timed: chat.loreTimed }));
}

/* Which lorebooks this chat uses, and which entries go with the next reply and why. */
export function LorePage({ chat, people, settings, books, allBooks, onToggleBook }) {
  const on = settings.loreOn !== false;
  const attached = new Set(chat.lorebookIds || []);
  const embedded = books.filter((b) => !allBooks.some((x) => x.id === b.id));
  const lore = useMemo(
    () => activeLore({ chat, people, settings, books }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat.messages, chat.loreTimed, chat.lorebookIds, settings, allBooks, people.character, people.universe, people.user],
  );
  const several = books.length > 1;
  return (
    <div className="space-y-6">
      {!on && <p className="nv-sub">Lorebooks are off in Settings, so nothing here is sent.</p>}
      <div className="nv-panel-rows">
        {embedded.map((b) => <Row key={b.id} icon={BookOpen} label={b.name} sub="Part of the card" value={b.entries?.length} />)}
        {allBooks.map((b) => (
          <ToggleRow key={b.id} title={b.name} sub={`${b.entries.length} ${b.entries.length === 1 ? "entry" : "entries"}`} on={attached.has(b.id)} onClick={() => onToggleBook(b.id)} />
        ))}
        {!embedded.length && !allBooks.length && <p className="nv-sub">No lorebooks yet. They are made in the Library.</p>}
      </div>
      {on && books.length > 0 && (
        <section className="space-y-2" aria-label="Active now">
          <div className="flex items-baseline gap-2">
            <h3 className="nv-title">Active now</h3>
            <span className="nv-meta">{lore.active.length || "none"}</span>
          </div>
          {lore.active.length ? (
            <ul className="nv-lore-list">
              {lore.active.map((e) => (
                <li key={`${e.book}\u0001${e.id}`}>
                  <span>{e.label || entryLabel(e)}</span>
                  <span className="nv-sub">{loreReason(e)}{several && e.book ? `, ${e.book}` : ""}</span>
                </li>
              ))}
            </ul>
          ) : <p className="nv-sub">No entry matches the last messages.</p>}
          {lore.dropped > 0 && <p className="nv-sub">{lore.dropped} more matched but did not fit.</p>}
        </section>
      )}
    </div>
  );
}

/* ---------- Token use ----------

   What one request is made of, estimated from the text (tokens.js). The
   history is measured against its allowance (Settings → Replies), the only
   budget Nova itself enforces; the model's own window is larger. */
const TOKEN_PARTS = [
  { key: "systemTokens", label: "Instructions", color: "var(--nv-ink)", opacity: 0.28 },
  { key: "cardTokens", label: "Card", color: "var(--nv-ink)", opacity: 0.4 },
  { key: "loreTokens", label: "Lore", color: "var(--nv-ink)", opacity: 0.52 },
  { key: "noteTokens", label: "Notes", color: "var(--nv-ink)", opacity: 0.64 },
  { key: "memoryTokens", label: "Memory", color: "var(--nv-ink)", opacity: 0.78 },
  { key: "historyTokens", label: "Conversation", color: "var(--acc)", opacity: 1 },
];

export function TokensPage({ breakdown, historyBudget }) {
  const label = useId();
  if (!breakdown) return <p className="nv-sub">No token count yet.</p>;
  const parts = TOKEN_PARTS.map((p) => ({ ...p, tokens: breakdown[p.key] || 0 }));
  const sum = parts.reduce((n, p) => n + p.tokens, 0) || 1;
  const histPct = Math.min(100, Math.round((breakdown.historyTokens / (historyBudget || 1)) * 100));
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <span id={label} className="nv-sub">Each request, about</span>
        <span className="nv-title nv-num">{formatTokens(breakdown.totalTokens)} tokens</span>
      </div>
      <div className="h-2 w-full rounded-full overflow-hidden flex gap-px" aria-label="Token usage by part">
        {parts.map((p) => p.tokens > 0 && (
          <div key={p.key} className="h-full" style={{ width: `${(p.tokens / sum) * 100}%`, background: p.color, opacity: p.opacity }} title={`${p.label}: ${formatTokens(p.tokens)}`} />
        ))}
      </div>
      <ul className="nv-token-list" aria-labelledby={label}>
        {parts.map((p) => (
          <li key={p.key}>
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: p.color, opacity: p.opacity }} />
            <span className="flex-1 min-w-0">{p.label}</span>
            <span className="nv-num">{formatTokens(p.tokens)}</span>
          </li>
        ))}
      </ul>
      <p className="nv-sub">
        Conversation {formatTokens(breakdown.historyTokens)} of {formatTokens(historyBudget)} ({histPct}%). Estimated from the text.
      </p>
    </div>
  );
}
