import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Redo2, RotateCcw, Settings as Gear, SlidersHorizontal, Sparkles, Square, Undo2, Wand2 } from "lucide-react";
import { AccBtn, Button, Field, Modal, Segmented, Skeleton, Slider, TextArea, ToggleRow } from "../components/ui.jsx";
import { ModelPicker, useEndpointLabel } from "../components/models.jsx";
import { NotesTab } from "./chat/NotesTab.jsx";
import { activeModel, completeText, hasKey } from "../lib/api.js";
import { activityModelLabel, runActivity, useActivity, useActivityFocus } from "../lib/activity.js";
import { estimateTokens } from "../lib/tokens.js";
import { showToast } from "../lib/toast.js";
import {
  STORY_AUTO, STORY_CREATIVITY, STORY_LENGTHS, STORY_TEXT_SIZE, cleanChunk, joinChunk, normalizeStory, storyRequest, wordCount,
} from "../lib/storyMode.js";

const SAVE_MS = 400;
const BURST_MS = 1000;
const SUGGEST_MS = 1500;
const UNDO_CAP = 100;

/* a labelled row of choices (a <label> would send its clicks to the first one) */
const Choice = ({ label, children }) => (
  <div>
    <p className="nv-label mb-2">{label}</p>
    {children}
  </div>
);

/* How far a generation is, 0..1. Before the first word it creeps toward a
   small share (waiting, then thinking) so it never sits still; the words
   then fill the rest against the length asked for, round by round. */
export function storyProgress({ round = 0, rounds = 1, written = 0, budget = 1, elapsed = 0, thought = 0 }) {
  const pre = 0.15 * (1 - Math.exp(-(elapsed / 4000 + thought / 600)));
  const step = written > 0 ? 0.15 + 0.85 * Math.min(0.97, written / Math.max(1, budget)) : pre;
  return Math.min(1, (round + step) / Math.max(1, rounds));
}

/* a ring that fills as the story is written */
function Ring({ value, size = 22 }) {
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--nv-line)" strokeWidth="2.5" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--acc)" strokeWidth="2.5" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - value)} style={{ transition: "stroke-dashoffset .35s ease-out" }}
      />
    </svg>
  );
}

/* ---------- a story: one plain document the model writes into ----------

   KoboldAI's story mode. The whole story is one text field, editable
   anywhere; Generate streams the model's continuation onto its end (the
   field is read-only meanwhile and Stop takes Generate's place), Retry
   writes the last continuation again, Undo and Redo step through edits
   (a burst of typing is one step) and generations. With "Suggest as I
   type" a few words wait under the field after a pause in typing: Tab or a
   tap takes them, typing on drops them. The document saves itself. */
export function StoryPage({ data, update, storyId, goBack, goSettings }) {
  const found = data.stories?.find((s) => s.id === storyId);
  const story = normalizeStory(found || {});
  const storyRef = useRef(story);
  storyRef.current = story;
  const settings = data.settings;
  const endpoint = useEndpointLabel(settings);

  const [doc, setDocState] = useState(story.text);
  const docRef = useRef(doc);
  const setDoc = (v) => { docRef.current = v; setDocState(v); };
  const field = useRef(null);

  const patch = (fn) => update((d) => ({ ...d, stories: (d.stories || []).map((s) => (s.id === storyId ? { ...fn(normalizeStory(s)), updatedAt: Date.now() } : s)) }));
  const setSettings = (p) => patch((s) => ({ ...s, settings: { ...s.settings, ...p } }));

  /* the document saves itself a moment after it changes, and on leaving */
  const saved = useRef(story.text);
  const flush = () => { if (docRef.current !== saved.current) { saved.current = docRef.current; const text = docRef.current; patch((s) => ({ ...s, text })); } };
  useEffect(() => { const t = setTimeout(flush, SAVE_MS); return () => clearTimeout(t); }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- undo and redo: one step per generation, one per burst of typing ---- */
  const hist = useRef({ past: [], future: [] });
  const [, redraw] = useState(0);
  const burst = useRef(null);
  const remember = (prev) => {
    const h = hist.current;
    if (h.past.at(-1) !== prev) h.past.push(prev);
    if (h.past.length > UNDO_CAP) h.past.shift();
    h.future = [];
    redraw((n) => n + 1);
  };
  const step = (from, to) => {
    const h = hist.current;
    if (!h[from].length) return;
    h[to].push(docRef.current);
    setDoc(h[from].pop());
    setSuggestion("");
    redraw((n) => n + 1);
  };

  /* ---- generating ---- */
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState(null); // { phase, round, rounds, written, budget, thought, startedAt }
  const [thinking, setThinking] = useState("");
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!busy) return undefined;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [busy]);
  /* the island stays quiet while this page shows the run itself */
  useActivityFocus(useActivity((a) => a.findLast((j) => j.owner?.storyId === storyId && j.kind === "story")?.id));
  const job = useRef(null);
  const last = useRef(null); // { before, after }: what Retry writes again
  const ready = hasKey(settings) && !!activeModel(settings);
  const generate = async ({ retry = false } = {}) => {
    if (busy || !ready) return;
    if (retry && !(last.current && docRef.current === last.current.after)) return;
    const base = retry ? last.current.before : docRef.current;
    remember(docRef.current);
    setDoc(base);
    setSuggestion("");
    setBusy(true);
    setThinking("");
    const rounds = storyRef.current.settings.autoContinue + 1;
    setGen({ phase: "waiting", round: 0, rounds, written: 0, budget: 1, thought: 0, startedAt: Date.now() });
    setNow(Date.now());
    let cur = base;
    try {
      for (let round = 0; round <= storyRef.current.settings.autoContinue; round++) {
        const start = cur;
        let raw = "";
        const req = storyRequest(storyRef.current, { text: start });
        let thought = 0;
        setGen((g) => ({ ...g, phase: "waiting", round, written: 0, budget: req.maxTokens, thought: 0, startedAt: Date.now() }));
        await runActivity({ kind: "story", label: "Story", quiet: false, model: activityModelLabel(settings), owner: { storyId }, dedupeKey: `story:${storyId}` }, async (h) => {
          job.current = h;
          await completeText({
            settings, activity: h, signal: h.signal, stream: true, ...req,
            onReasoning: (t) => {
              if (typeof t !== "string" || !t) return;
              thought += t.length;
              setThinking((x) => x + t);
              setGen((g) => (g.written ? g : { ...g, phase: "thinking", thought: Math.round(thought / 4) }));
            },
            onProgress: (t) => {
              if (typeof t !== "string" || !t) return;
              raw += t;
              cur = joinChunk(start, cleanChunk(raw));
              setDoc(cur);
              setGen((g) => ({ ...g, phase: "writing", written: estimateTokens(raw) }));
            },
          });
        });
        if (!raw.trim()) break;
      }
    } catch (e) {
      if (!job.current?.signal?.aborted && e?.name !== "AbortError") showToast(e?.message || "The story could not continue.", { tone: "warn" });
    } finally {
      job.current = null;
      last.current = { before: base, after: docRef.current };
      setBusy(false);
      setGen(null);
    }
  };
  const stop = () => job.current?.cancel?.();

  /* ---- suggest as I type ---- */
  const [suggestion, setSuggestion] = useState("");
  const asking = useRef(null);
  const idle = useRef(null);
  const dropSuggestion = () => { clearTimeout(idle.current); asking.current?.abort(); asking.current = null; setSuggestion(""); };
  const askSuggestion = () => {
    const el = field.current;
    if (!storyRef.current.settings.suggest || !ready || !el || el.selectionStart !== el.value.length || !docRef.current.trim()) return;
    const ctl = new AbortController();
    asking.current = ctl;
    const text = docRef.current;
    completeText({ settings, signal: ctl.signal, ...storyRequest(storyRef.current, { text, suggest: true }) })
      .then((res) => {
        if (ctl.signal.aborted || docRef.current !== text) return;
        const line = cleanChunk(String(res?.text || "").split("\n").find((l) => l.trim()) || "");
        setSuggestion(line);
      })
      .catch(() => {});
  };
  const takeSuggestion = () => {
    if (!suggestion) return;
    remember(docRef.current);
    setDoc(joinChunk(docRef.current, /^\s/.test(suggestion) || /\s$/.test(docRef.current) ? suggestion : ` ${suggestion}`));
    setSuggestion("");
    field.current?.focus();
  };
  useEffect(() => () => { clearTimeout(idle.current); asking.current?.abort(); }, []);

  const onChange = (e) => {
    if (!burst.current) remember(docRef.current);
    clearTimeout(burst.current);
    burst.current = setTimeout(() => { burst.current = null; }, BURST_MS);
    setDoc(e.target.value);
    dropSuggestion();
    idle.current = setTimeout(askSuggestion, SUGGEST_MS);
  };
  const onKeyDown = (e) => {
    if (e.key === "Tab" && suggestion) { e.preventDefault(); takeSuggestion(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); generate(); }
  };

  /* the newest words stay in view while they arrive */
  useEffect(() => { if (busy && field.current) field.current.scrollTop = field.current.scrollHeight; }, [doc, busy]);

  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && field.current) field.current.scrollTop = field.current.scrollHeight;
    wasBusy.current = busy;
  }, [busy]);

  const [sheet, setSheet] = useState(null); // "settings" | "tweaks" | "model" | "thinking"
  const canRetry = !busy && !!last.current && doc === last.current.after;
  const s = story.settings;

  if (!found) return null;
  return (
    <div className="nv-screen nv-kb nv-story fixed inset-0 z-40 flex flex-col nv-safe-x" data-noswipe data-testid="story-page">
      <header className="nv-story-bar shrink-0 flex items-center gap-1 px-2 sm:px-4 h-14 border-b border-[var(--nv-line)]" style={{ marginTop: "var(--sa-t)" }}>
        <Button variant="icon" icon={ChevronLeft} onClick={() => { flush(); goBack(); }} aria-label="Back" />
        <h1 className="flex-1 min-w-0 truncate text-[15px] font-semibold text-zinc-100">{story.name || "Untitled story"}</h1>
        <Button size="sm" icon={Sparkles} onClick={() => setSheet("model")} title={endpoint.full} aria-label="Model" className="max-w-[40%] min-w-0">
          <span className="truncate">{endpoint.label}</span>
        </Button>
        <Button variant="icon" icon={SlidersHorizontal} selected={!!story.authorsNote.trim()} onClick={() => setSheet("tweaks")} aria-label="Quick tweaks" title="Quick tweaks" />
        <Button variant="icon" icon={Gear} onClick={() => setSheet("settings")} aria-label="Story settings" title="Story settings" />
      </header>

      <div className="flex-1 min-h-0 flex flex-col w-full">
        {busy ? (
          /* while the model writes the text is a page, not a field: the words
             land on its end and, until they start, a sketch of the lines to come */
          <div
            ref={field}
            aria-busy
            aria-live="polite"
            aria-label="Story"
            className="nv-story-text flex-1 min-h-0 w-full overflow-y-auto whitespace-pre-wrap break-words px-5 sm:px-10 py-5 leading-[1.7] text-zinc-100"
            style={{ fontSize: s.textSize }}
            data-testid="story-text"
          >
            {doc}
            {gen && !gen.written && (
              <div className="mt-[0.6em] space-y-[0.7em]" data-testid="story-skeleton">
                {[96, 88, 72].map((w) => <Skeleton key={w} className="rounded-md" style={{ width: `${w}%`, height: "0.85em" }} />)}
              </div>
            )}
          </div>
        ) : (
          <textarea
            ref={field}
            value={doc}
            onChange={onChange}
            onKeyDown={onKeyDown}
            aria-label="Story"
            placeholder="Start writing, or press Generate and let the model begin."
            spellCheck
            className="nv-story-text flex-1 min-h-0 w-full resize-none px-5 sm:px-10 py-5 leading-[1.7] text-zinc-100 placeholder-zinc-600 outline-none"
            style={{ fontSize: s.textSize }}
            data-testid="story-text"
          />
        )}
        {suggestion && !busy && (
          <button type="button" onClick={takeSuggestion} className="nv-fade shrink-0 text-left px-5 sm:px-10 py-2 text-[15px] leading-snug text-[var(--nv-faint)] border-t border-[var(--nv-line)]" data-testid="story-suggestion">
            {suggestion} <span className="nv-label ml-1">Tab</span>
          </button>
        )}
      </div>

      <footer className="shrink-0 border-t border-[var(--nv-line)]" style={{ paddingBottom: "var(--sa-b)" }}>
        <div className="w-full flex items-center gap-1.5 px-3 sm:px-6 py-2.5">
          <Button variant="icon" icon={Undo2} onClick={() => step("past", "future")} disabled={busy || !hist.current.past.length} aria-label="Undo" title="Undo" />
          <Button variant="icon" icon={Redo2} onClick={() => step("future", "past")} disabled={busy || !hist.current.future.length} aria-label="Redo" title="Redo" />
          <Button variant="icon" icon={RotateCcw} onClick={() => generate({ retry: true })} disabled={!canRetry} aria-label="Retry" title="Write the last part again" />
          <span className="flex-1 min-w-0 truncate text-center text-[10px] text-[var(--nv-faint)] tabular-nums" data-testid="story-count">
            {wordCount(doc).toLocaleString()} words
          </span>
          {busy && gen && (
            <button
              type="button"
              onClick={() => setSheet("thinking")}
              className="shrink-0 flex items-center gap-2 h-10 px-2 rounded-full text-[12px] text-[var(--nv-muted)] tabular-nums"
              aria-label="Show thinking"
              title="Show thinking"
              data-testid="story-progress"
            >
              <Ring value={storyProgress({ ...gen, elapsed: now - gen.startedAt })} />
              <span className="hidden sm:inline">
                {gen.phase === "writing" ? `${Math.round(storyProgress({ ...gen, elapsed: now - gen.startedAt }) * 100)}%` : gen.phase === "thinking" ? "Thinking" : "Starting"}
                {gen.rounds > 1 ? ` · ${gen.round + 1}/${gen.rounds}` : ""}
              </span>
            </button>
          )}
          {busy ? (
            <Button icon={Square} onClick={stop} aria-label="Stop" data-testid="story-stop">Stop</Button>
          ) : (
            <AccBtn icon={ready ? Wand2 : undefined} onClick={() => (ready ? generate() : setSheet("model"))} aria-label="Generate" title="Generate (Ctrl+Enter)" data-testid="story-generate">
              {ready ? "Generate" : "Choose a model"}
            </AccBtn>
          )}

        </div>
      </footer>

      {sheet === "model" && (
        <ModelPicker
          settings={settings}
          onChange={(p) => update((d) => ({ ...d, settings: { ...d.settings, ...p } }))}
          onClose={() => setSheet(null)}
          onProviders={() => { setSheet(null); flush(); goSettings?.(); }}
        />
      )}

      {sheet === "thinking" && (
        <Modal title="Thinking" onClose={() => setSheet(null)}>
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--nv-muted)] max-h-[60vh] overflow-y-auto" data-testid="story-thinking">
            {thinking.trim() || (busy && gen?.phase !== "writing" ? "Waiting for the model…" : "Nothing to show: this model writes without sharing its thoughts.")}
          </p>
        </Modal>
      )}

      {sheet === "tweaks" && (
        <Modal title="Quick tweaks" onClose={() => setSheet(null)}>
          <NotesTab
            text={story.authorsNote}
            presets={settings.authorNotePresets}
            onPresets={(next) => update((d) => ({ ...d, settings: { ...d.settings, authorNotePresets: typeof next === "function" ? next(d.settings.authorNotePresets || []) : next } }))}
            onText={(text) => patch((x) => ({ ...x, authorsNote: text }))}
          />
        </Modal>
      )}

      {sheet === "settings" && (
        <Modal title="Story settings" onClose={() => setSheet(null)} wide>
          <div className="space-y-4" data-testid="story-settings">
            <Choice label="Length per generation">
              <Segmented options={STORY_LENGTHS} value={s.length} onChange={(length) => setSettings({ length })} />
            </Choice>
            <Choice label="Creativity">
              <Segmented options={STORY_CREATIVITY} value={s.temperature} onChange={(temperature) => setSettings({ temperature })} />
            </Choice>
            <Choice label="Keep going">
              <Segmented options={STORY_AUTO} value={s.autoContinue} onChange={(autoContinue) => setSettings({ autoContinue })} />
            </Choice>
            <Slider label="Text size" min={STORY_TEXT_SIZE.min} max={STORY_TEXT_SIZE.max} step={1} value={s.textSize} fmt={(v) => `${v}px`} onChange={(textSize) => setSettings({ textSize })} />
            <ToggleRow on={s.suggest} title="Suggest as I type" onClick={() => setSettings({ suggest: !s.suggest })} />
            <Field label="Premise">
              <TextArea rows={4} value={story.premise} onChange={(e) => { const premise = e.target.value; patch((x) => ({ ...x, premise })); }} placeholder="What the model always knows about this story" />
            </Field>
            {story.opening.trim() && (
              <Button
                icon={RotateCcw}
                onClick={() => { remember(docRef.current); setDoc(story.opening); setSheet(null); }}
                className="w-full"
              >
                Start over from the opening
              </Button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
