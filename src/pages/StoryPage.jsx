import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Bold, BookOpen, Brain, ChevronLeft, Cpu, Download, FileCode2, FileJson, FileText, Heading, Italic, List, MoreHorizontal, PenLine, Redo2, RotateCcw, SeparatorHorizontal, SlidersHorizontal, Square, Type, Undo2, X } from "lucide-react";
import { AccBtn, ActionMenu, Button, Field, Modal, ScrollTabs, Segmented, Skeleton, Slider, TextArea, TextInput, ToggleRow, useBackLayer } from "../components/ui.jsx";
import { RP } from "../components/RP.jsx";
import { pageSlide } from "../components/motion/effects.js";
import { motionMode } from "../components/motion/runtime.js";
import { saveFile } from "../lib/cards.js";
import { entryLabel, newBook, newEntry } from "../lib/lore.js";
import { ModelPicker, useEndpointLabel } from "../components/models.jsx";
import { NotesTab } from "./chat/NotesTab.jsx";
import { activeModel, completeText, hasKey } from "../lib/api.js";
import { activityModelLabel, runActivity, useActivity, useActivityFocus } from "../lib/activity.js";
import { estimateTokens } from "../lib/tokens.js";
import { showToast } from "../lib/toast.js";
import { onLeaving } from "../lib/drafts.js";
import { useWide } from "../lib/wide.js";
import {
  STORY_AUTO, STORY_CREATIVITY, STORY_EXPORTS, STORY_LENGTHS, STORY_TEXT_SIZE, STORY_WINDOW, cleanChunk, exportStory, insertBreak, joinChunk, normalizeStory,
  storyBlocks, storyLore, storyMemoryRequest, storyMemoryStep, storyRequest, toggleHeading, wordCount, wrapSelection,
} from "../lib/storyMode.js";

const SAVE_MS = 400;
/* the longest a text that keeps changing goes unsaved */
const SAVE_MAX_MS = 2000;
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

/* The text for the layer under the field: the same characters, with what sits
   between marks drawn bold or italic. The marks stay (dimmed) so every
   character lines up with the field. A mark needs a letter against it, so a
   scene break ("* * *") is left alone. */
const MARKED = /(\*\*\*[^*\s](?:[^*\n]*[^*\s])?\*\*\*|\*\*[^*\s](?:[^*\n]*[^*\s])?\*\*|\*[^*\s](?:[^*\n]*[^*\s])?\*|^#{1,3}[ \t]+\S.*$)/gm;
export function StoryMirror({ text }) {
  const parts = text.split(MARKED).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part[0] === "#") {
      const at = part.search(/[^#\s]/);
      return <span key={i} className="nv-fmt-b"><span className="nv-fmt-mark">{part.slice(0, at)}</span>{part.slice(at)}</span>;
    }
    const n = part.startsWith("***") ? 3 : part.startsWith("**") ? 2 : 1;
    return (
      <span key={i} className={`${n > 1 ? "nv-fmt-b " : ""}${n !== 2 ? "nv-fmt-i" : ""}`}>
        <span className="nv-fmt-mark">{part.slice(0, n)}</span>{part.slice(n, -n)}<span className="nv-fmt-mark">{part.slice(-n)}</span>
      </span>
    );
  });
  /* a last empty line still takes its height */
  return <>{parts}{"\n"}</>;
}

/* the document as a page: headings, quotes, scene breaks, bold and italic */
function StoryRead({ text }) {
  const blocks = storyBlocks(text);
  if (!blocks.length) return <p className="text-[var(--nv-faint)]">Nothing written yet.</p>;
  return blocks.map((b, i) =>
    b.type === "break" ? <p key={i} className="nv-story-break" aria-label="Scene break">* * *</p>
      : b.type === "quote" ? <blockquote key={i} className="nv-story-quote"><RP text={b.text} /></blockquote>
        : b.type === "p" ? <p key={i} className="whitespace-pre-wrap"><RP text={b.text} /></p>
          : <p key={i} role="heading" aria-level={Number(b.type[1])} className={`nv-story-${b.type}`}><RP text={b.text} /></p>);
}

const EXPORT_ICON = { txt: FileText, md: FileText, html: FileCode2, nova: FileJson, kobold: FileJson };
const EXPORT_SUB = { txt: "the text only", md: "with its title", html: "to read in a browser", nova: "everything, lorebooks too", kobold: "memory, author's note, world info" };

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
  /* the lorebooks attached to this story, as they are now */
  const books = story.lorebookIds.map((id) => (data.lorebooks || []).find((b) => b.id === id)).filter(Boolean);
  const booksRef = useRef(books);
  booksRef.current = books;

  const [doc, setDocState] = useState(story.text);
  const docRef = useRef(doc);
  const setDoc = (v) => { docRef.current = v; setDocState(v); };
  const field = useRef(null);
  const mirror = useRef(null);

  const patch = (fn, opts) => update((d) => ({ ...d, stories: (d.stories || []).map((s) => (s.id === storyId ? { ...fn(normalizeStory(s)), updatedAt: Date.now() } : s)) }), opts);
  const setSettings = (p) => patch((s) => ({ ...s, settings: { ...s.settings, ...p } }));

  /* the document saves itself a moment after it changes, and on leaving */
  const saved = useRef(story.text);
  const left = useRef(false);
  const waiting = useRef(null); // since when a change waits to be saved
  const flush = (opts) => {
    waiting.current = null;
    const text = docRef.current;
    const before = saved.current;
    if (text === before) return undefined;
    saved.current = text;
    /* a run that ends after the page was left never writes over a story edited since */
    if (left.current) return update((d) => (d.stories?.find((s) => s.id === storyId)?.text === before ? { ...d, stories: d.stories.map((s) => (s.id === storyId ? { ...s, text, updatedAt: Date.now() } : s)) } : d), opts);
    return patch((s) => ({ ...s, text }), opts);
  };
  /* at once, not after App's own save delay: a hidden app may be stopped (App says when a save fails) */
  const saveOnLeaving = () => onLeaving(() => { flush({ durable: true })?.catch(() => {}); });
  useEffect(saveOnLeaving, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    waiting.current ??= Date.now();
    const t = setTimeout(() => flush(), Math.min(SAVE_MS, Math.max(0, waiting.current + SAVE_MAX_MS - Date.now())));
    return () => clearTimeout(t);
  }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { left.current = false; return () => { flush(); left.current = true; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
  /* the story was written to elsewhere (a run started before the page was reopened): shown here while nothing is unsaved */
  useEffect(() => {
    if (busy || story.text === saved.current || docRef.current !== saved.current) return;
    remember(docRef.current);
    saved.current = story.text;
    setDoc(story.text);
  }, [story.text]); // eslint-disable-line react-hooks/exhaustive-deps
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
    /* Retry keeps the direction it was written with, unless there is a new one */
    const ask = direction.trim() || (retry && last.current.ask) || "";
    setDirection("");
    remember(docRef.current);
    setDoc(base);
    setSuggestion("");
    setBusy(true);
    setThinking("");
    const rounds = storyRef.current.settings.autoContinue + 1;
    setGen({ phase: "waiting", round: 0, rounds, written: 0, budget: 1, thought: 0, startedAt: Date.now() });
    setNow(Date.now());
    let cur = base;
    /* the run goes on after the page is left, and so does this */
    const off = saveOnLeaving();
    try {
      for (let round = 0; round <= storyRef.current.settings.autoContinue; round++) {
        const start = cur;
        let raw = "";
        const req = storyRequest(ask ? { ...storyRef.current, authorsNote: [storyRef.current.authorsNote.trim(), ask].filter(Boolean).join("\n") } : storyRef.current, { text: start, books: booksRef.current, lore: settings });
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
      off();
      job.current = null;
      last.current = { before: base, after: docRef.current, ask };
      /* nothing was written: the direction goes back to its field */
      if (docRef.current === base) setDirection((v) => v || ask);
      if (left.current) flush();
      setBusy(false);
      setGen(null);
      if (storyRef.current.settings.autoMemory) summarize();
    }
  };
  const stop = () => job.current?.cancel?.();

  /* ---- memory: the text that left the window, folded into a short summary
     the model reads ahead of it (storyMode.js storyMemoryStep) ---- */
  const [summing, setSumming] = useState(false);
  const summing_ = useRef(false);
  const summarize = async (force = false) => {
    if (summing_.current || !ready) return;
    const st = storyRef.current;
    const step = storyMemoryStep(st, docRef.current, force ? 1 : undefined);
    if (!step) { if (force) showToast("Nothing has left the model's window yet."); return; }
    summing_.current = true;
    setSumming(true);
    try {
      let out = "";
      await runActivity({ kind: "story", label: "Story memory", quiet: true, model: activityModelLabel(settings), owner: { storyId } }, async (h) => {
        const res = await completeText({ settings, activity: h, signal: h.signal, ...storyMemoryRequest(st.summary, step.chunk) });
        out = String(res?.text || "").trim();
      });
      /* a memory changed by hand meanwhile stays */
      if (out) patch((s) => (s.summary === st.summary ? { ...s, summary: out, summarizedTo: step.upTo } : s));
    } catch (e) {
      if (force) showToast(e?.message || "The memory could not be updated.", { tone: "warn" });
    } finally {
      summing_.current = false;
      setSumming(false);
    }
  };

  /* an entry of your own: into the first attached lorebook, or a new one for this story */
  const addEntry = (keys, content) => {
    const entry = newEntry({ keys: keys.split(",").map((k) => k.trim()).filter(Boolean), content: content.trim(), comment: keys.split(",")[0].trim() });
    const target = storyRef.current.lorebookIds.find((id) => (data.lorebooks || []).some((b) => b.id === id));
    if (target) {
      update((d) => ({ ...d, lorebooks: (d.lorebooks || []).map((b) => (b.id === target ? { ...b, entries: [...b.entries, entry] } : b)) }));
    } else {
      const book = newBook({ name: `${storyRef.current.name.trim() || "Story"} notes`, entries: [entry] });
      update((d) => ({
        ...d,
        lorebooks: [...(d.lorebooks || []), book],
        stories: (d.stories || []).map((s) => (s.id === storyId ? { ...normalizeStory(s), lorebookIds: [...normalizeStory(s).lorebookIds, book.id], updatedAt: Date.now() } : s)),
      }));
    }
  };

  /* ---- suggest as I type ---- */
  const [suggestion, setSuggestion] = useState("");
  const asking = useRef(null);
  const idle = useRef(null);
  const dropSuggestion = () => { clearTimeout(idle.current); asking.current?.abort(); asking.current = null; setSuggestion(""); };
  const askSuggestion = () => {
    const el = field.current;
    if (!storyRef.current.settings.suggest || !ready || el?.tagName !== "TEXTAREA" || el.selectionStart !== el.value.length || !docRef.current.trim()) return;
    const ctl = new AbortController();
    asking.current = ctl;
    const text = docRef.current;
    completeText({ settings, signal: ctl.signal, ...storyRequest(storyRef.current, { text, suggest: true, books: booksRef.current, lore: settings }) })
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
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      const f = FORMATS.find((x) => x.keys === e.key.toLowerCase());
      if (f) { e.preventDefault(); format(f.run); }
    }
  };

  /* the newest words stay in view while they arrive */
  useEffect(() => { if (busy && field.current) field.current.scrollTop = field.current.scrollHeight; }, [doc, busy]);

  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && field.current) field.current.scrollTop = field.current.scrollHeight;
    wasBusy.current = busy;
  }, [busy]);

  /* ---- formatting: Markdown marks around the selection ---- */
  const [reading, setReading] = useState(false);
  const format = (fn) => {
    const el = field.current;
    if (!el || busy || reading) return;
    const next = fn(docRef.current, el.selectionStart, el.selectionEnd);
    remember(docRef.current);
    setDoc(next.text);
    dropSuggestion();
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(next.from, next.to); });
  };
  const FORMATS = [
    { icon: Bold, label: "Bold", keys: "b", run: (t, a, b) => wrapSelection(t, a, b, "**") },
    { icon: Italic, label: "Italic", keys: "i", run: (t, a, b) => wrapSelection(t, a, b, "*") },
    { icon: Heading, label: "Heading", run: (t, a) => toggleHeading(t, a) },
    { icon: SeparatorHorizontal, label: "Scene break", run: (t, a) => insertBreak(t, a) },
  ];

  /* ---- export ---- */
  const exportAs = async (kind) => {
    flush();
    const f = exportStory({ ...storyRef.current, text: docRef.current }, kind, booksRef.current);
    try { showToast(`Saved to ${await saveFile(f.name, f.data, f.mime)}`); }
    catch (e) { showToast(e?.message || "Could not save the file.", { tone: "warn" }); }
  };

  const [sheet, setSheet] = useState(null); // "model" | "thinking"
  const [menu, setMenu] = useState(null); // { of: "more" | "export" | "chapters", at }
  const [panel, setPanel] = useState(null); // the tab open in the panel: "notes" | "memory" | "settings"
  const [direction, setDirection] = useState(""); // what the next continuation should do, sent once with the author's note
  const canRetry = !busy && !!last.current && doc === last.current.after;
  const s = story.settings;
  const wide = useWide();
  const roomy = useRoomy();
  const shell = !wide ? "page" : roomy ? "dock" : "drawer";
  const closePanel = () => setPanel(null);

  /* ---- chapters: the lines written as headings ---- */
  const chapters = useMemo(() => storyChapters(doc), [doc]);
  const [chapter, setChapter] = useState(0);
  const spots = useRef(null); // how far down each chapter starts, until the text or its box changes
  const spotsOf = () => {
    const box = field.current;
    if (!box) return [];
    const key = `${reading}|${busy}|${s.textSize}|${box.clientWidth}`;
    if (spots.current?.doc !== doc || spots.current.key !== key) spots.current = { doc, key, at: chapterSpots(box, reading || busy ? box : mirror.current, chapters, reading) };
    return spots.current.at;
  };
  const followScroll = () => {
    if (!wide || !chapters.length) return;
    const top = field.current.scrollTop + 80;
    const now = spotsOf().findLastIndex((y) => y <= top);
    setChapter(Math.max(0, now));
  };
  const goChapter = (i) => {
    const y = spotsOf()[i];
    if (y === undefined) return;
    field.current.scrollTo({ top: Math.max(0, y - 24), behavior: motionMode() === "full" ? "smooth" : "auto" });
  };

  const exports = STORY_EXPORTS.map((f) => ({ icon: EXPORT_ICON[f.id], label: f.label, sub: `.${f.ext} · ${EXPORT_SUB[f.id]}`, run: () => exportAs(f.id) }));
  const more = [
    ...(wide ? [] : [{ icon: Cpu, label: "Model", sub: endpoint.label, run: () => setSheet("model") }]),
    ...(chapters.length && !wide ? [{ icon: List, label: "Chapters", sub: `${chapters.length} in this story`, run: () => setMenu({ ...menu, of: "chapters" }) }] : []),
    { icon: Download, label: "Export story", run: () => { flush(); setMenu({ ...menu, of: "export" }); } },
    ...(story.opening.trim() && !busy ? [{ icon: RotateCcw, label: "Start over from the opening", run: startOver }] : []),
  ];
  function startOver() {
    remember(docRef.current);
    setDoc(story.opening);
    showToast("Back at the opening. Undo brings your text back.");
  }

  if (!found) return null;
  const text = { fontSize: s.textSize };
  return (
    <div className="nv-screen nv-kb nv-story fixed inset-0 z-40 flex flex-col nv-safe-x" data-noswipe data-testid="story-page">
      <header className="nv-story-bar" data-long={story.name.length > 40 ? "1" : undefined} style={{ marginTop: "var(--sa-t)" }}>
        <Button variant="icon" size={wide ? "md" : "lg"} icon={ChevronLeft} onClick={() => { flush(); goBack(); }} aria-label="Back" />
        <div className="nv-story-head">
          <h1>{story.name || "Untitled story"}</h1>
          <p data-testid="story-count" title={books.map((b) => b.name).join(", ") || undefined}>
            {wordCount(doc).toLocaleString()} words{books.length === 1 ? ` · ${books[0].name}` : books.length ? ` · ${books.length} lorebooks` : ""}
          </p>
        </div>
        {wide && (
          <Button variant="ghost" size="sm" icon={Cpu} onClick={() => setSheet("model")} title={endpoint.full} aria-label={`Model: ${endpoint.label}`} className="nv-story-model">
            <span className="truncate">{endpoint.label}</span>
          </Button>
        )}
        <Button variant="icon" size={wide ? "md" : "lg"} icon={reading ? PenLine : BookOpen} onClick={() => setReading((v) => !v)} disabled={busy} aria-pressed={reading} aria-label="Read" title={reading ? "Back to writing" : "Read it as a page"} data-testid="story-read" />
        <Button variant="icon" size={wide ? "md" : "lg"} icon={SlidersHorizontal} selected={!!panel} onClick={() => setPanel((v) => (v ? null : "notes"))} aria-expanded={!!panel} aria-label="Notes and settings" title="Notes and settings" />
        <Button variant="icon" size={wide ? "md" : "lg"} icon={MoreHorizontal} onClick={(e) => setMenu({ of: "more", at: e.currentTarget })} aria-label="More" title="More" />
      </header>

      <div className="nv-story-body">
        {wide && chapters.length > 0 && (
          <nav className="nv-story-chapters" aria-label="Chapters">
            <p className="nv-label">Chapters</p>
            {chapters.map((c, i) => (
              <button key={`${i}-${c.at}`} type="button" data-level={c.level} aria-current={i === chapter ? "true" : undefined} onClick={() => goChapter(i)}>{c.title}</button>
            ))}
          </nav>
        )}

        <div className="nv-story-main">
          {busy ? (
            /* while the model writes the text is a page, not a field: the words
               land on its end and, until they start, a sketch of the lines to come */
            <div ref={field} aria-busy aria-live="polite" aria-label="Story" className="nv-story-text whitespace-pre-wrap" style={text} data-testid="story-text">
              {doc}
              {gen && !gen.written && (
                <div className="mt-[0.6em] space-y-[0.7em]" data-testid="story-skeleton">
                  {[96, 88, 72].map((w) => <Skeleton key={w} className="rounded-md" style={{ width: `${w}%`, height: "0.85em" }} />)}
                </div>
              )}
            </div>
          ) : reading ? (
            <div ref={field} onScroll={followScroll} tabIndex={0} aria-label="Story" className="nv-story-text nv-story-read" style={text} data-testid="story-text">
              <StoryRead text={doc} />
            </div>
          ) : (
            /* the text is drawn twice: the field on top writes it (its own
               letters hidden), the layer under it shows the **bold** and *italic*
               as they would read. Both wrap alike, so the caret lands true. */
            <div className="relative flex-1 min-h-0 w-full">
              <div ref={mirror} aria-hidden className="nv-story-text nv-story-mirror" style={text} data-testid="story-mirror">
                <StoryMirror text={doc} />
              </div>
              <textarea
                ref={field}
                value={doc}
                onChange={onChange}
                onKeyDown={onKeyDown}
                onScroll={(e) => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; followScroll(); }}
                aria-label="Story"
                placeholder="Start writing, or press Begin and let the model open the story."
                spellCheck
                className="nv-story-text nv-story-field"
                style={text}
                data-testid="story-text"
              />
            </div>
          )}

          <div className="nv-story-foot">
            <div className="nv-composer" data-busy={busy || undefined}>
              <span className="nv-composer-arc" aria-hidden />
              {suggestion && !busy && (
                <button type="button" onClick={takeSuggestion} className="nv-story-suggestion nv-fade" data-testid="story-suggestion">
                  <span>{suggestion}</span> <kbd>{wide ? "Tab" : "Add"}</kbd>
                </button>
              )}
              <textarea
                rows={1}
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.key !== "Enter" || e.shiftKey || !wide) return;
                  e.preventDefault();
                  if (ready) generate();
                }}
                placeholder="What happens next? Optional"
                aria-label="What happens next"
                data-testid="story-direction"
              />
              <div className="nv-story-tools" role="toolbar" aria-label="Writing" data-testid="story-format">
                {busy && gen ? (
                  <button type="button" onClick={() => setSheet("thinking")} className="nv-story-progress" title="Show thinking" data-testid="story-progress">
                    <Ring value={storyProgress({ ...gen, elapsed: now - gen.startedAt })} />
                    <span>
                      {gen.phase === "writing" ? `${Math.round(storyProgress({ ...gen, elapsed: now - gen.startedAt }) * 100)}%` : gen.phase === "thinking" ? "Thinking" : "Starting"}
                      {gen.rounds > 1 ? ` · ${gen.round + 1} of ${gen.rounds}` : ""}
                    </span>
                  </button>
                ) : (
                  <>
                    <Button variant="icon" icon={Undo2} onClick={() => step("past", "future")} disabled={!hist.current.past.length} aria-label="Undo" title="Undo" />
                    <Button variant="icon" icon={Redo2} onClick={() => step("future", "past")} disabled={!hist.current.future.length} aria-label="Redo" title="Redo" />
                    <Button variant="icon" icon={RotateCcw} onClick={() => generate({ retry: true })} disabled={!canRetry} aria-label="Retry" title="Write the last part again" />
                    {wide ? !reading && <span className="nv-story-rule" aria-hidden /> : null}
                    {!reading && (wide
                      ? FORMATS.map((f) => <Button key={f.label} variant="icon" icon={f.icon} onClick={() => format(f.run)} aria-label={f.label} title={f.keys ? `${f.label} (Ctrl+${f.keys.toUpperCase()})` : f.label} />)
                      : <Button variant="icon" icon={Type} onClick={(e) => setMenu({ of: "format", at: e.currentTarget })} aria-label="Formatting" />)}
                  </>
                )}
                <span className="flex-1" />
                {busy ? (
                  <button type="button" className="nv-composer-go nv-composer-stop" onClick={stop} data-testid="story-stop"><Square size={13} fill="currentColor" aria-hidden />Stop</button>
                ) : (
                  <AccBtn className="nv-composer-go" onClick={() => (ready ? generate() : setSheet("model"))} title={ready ? "Ctrl+Enter" : undefined} data-testid="story-generate">
                    {!ready ? "Choose a model" : doc.trim() ? "Continue" : "Begin"}
                  </AccBtn>
                )}
              </div>
            </div>
          </div>
        </div>

        {panel && (
          <StoryPanel shell={shell} tab={panel} onTab={setPanel} onClose={closePanel}>
            {panel === "notes" && (
              <NotesTab
                text={story.authorsNote}
                presets={settings.authorNotePresets}
                onPresets={(next) => update((d) => ({ ...d, settings: { ...d.settings, authorNotePresets: typeof next === "function" ? next(d.settings.authorNotePresets || []) : next } }))}
                onText={(note) => patch((x) => ({ ...x, authorsNote: note }))}
              />
            )}
            {panel === "memory" && (
              <div className="space-y-6" data-testid="story-memory">
                <Field label="Always true" hint="Sent with every continuation: who is who, the setting, the style.">
                  <TextArea rows={4} value={story.premise} onChange={(e) => { const premise = e.target.value; patch((x) => ({ ...x, premise })); }} placeholder="Two sisters run the last ferry on the river" />
                </Field>
                <div className="space-y-2">
                  <Field label="The story so far">
                    <TextArea rows={6} value={story.summary} onChange={(e) => { const summary = e.target.value; patch((x) => ({ ...x, summary })); }} placeholder="Older text is summed up here once the story is longer than the model reads at once." />
                  </Field>
                  <p className="nv-meta" data-testid="story-memory-state">
                    {story.summarizedTo > 0 ? `${story.summarizedTo.toLocaleString()} of ${doc.length.toLocaleString()} characters are summarised. ` : ""}The model reads the last {STORY_WINDOW.toLocaleString()} characters as they are.
                  </p>
                  <ToggleRow on={s.autoMemory} title="Keep it up to date" sub="After a continuation, when older text no longer fits" onClick={() => setSettings({ autoMemory: !s.autoMemory })} />
                  <Button icon={Brain} onClick={() => summarize(true)} disabled={summing || busy || !ready} className="w-full">
                    {summing ? "Summarising…" : "Summarise now"}
                  </Button>
                </div>
                <StoryBooks
                  books={data.lorebooks || []}
                  ids={story.lorebookIds}
                  lore={settings}
                  text={doc}
                  onToggle={(id) => patch((x) => ({ ...x, lorebookIds: x.lorebookIds.includes(id) ? x.lorebookIds.filter((b) => b !== id) : [...x.lorebookIds, id] }))}
                />
                <NewEntry onAdd={addEntry} />
              </div>
            )}
            {panel === "settings" && (
              <div className="space-y-6" data-testid="story-settings">
                <Choice label="Length of each continuation">
                  <Segmented options={STORY_LENGTHS} value={s.length} onChange={(length) => setSettings({ length })} />
                </Choice>
                <Choice label="Creativity">
                  <Segmented options={STORY_CREATIVITY} value={s.temperature} onChange={(temperature) => setSettings({ temperature })} />
                </Choice>
                <Choice label="Keep going">
                  <Segmented options={STORY_AUTO} value={s.autoContinue} onChange={(autoContinue) => setSettings({ autoContinue })} />
                </Choice>
                <Slider label="Text size" min={STORY_TEXT_SIZE.min} max={STORY_TEXT_SIZE.max} step={1} value={s.textSize} fmt={(v) => `${v}px`} onChange={(textSize) => setSettings({ textSize })} />
                <ToggleRow on={s.suggest} title="Suggest as I type" sub="A few words after a pause. Each one is a request to the model." onClick={() => setSettings({ suggest: !s.suggest })} />
              </div>
            )}
          </StoryPanel>
        )}
      </div>

      {sheet === "model" && (
        <ModelPicker
          settings={settings}
          onChange={(p) => update((d) => ({ ...d, settings: { ...d.settings, ...p } }))}
          onClose={() => setSheet(null)}
          onProviders={() => { setSheet(null); flush(); goSettings?.(); }}
        />
      )}

      {menu && (
        <ActionMenu
          key={menu.of}
          anchor={menu.at}
          title={{ more: story.name || "Untitled story", export: "Export story", chapters: "Chapters", format: "Formatting" }[menu.of]}
          onClose={() => setMenu((m) => (m === menu ? null : m))}
          actions={{
            more, export: exports,
            chapters: chapters.map((c, i) => ({ label: c.title, run: () => goChapter(i) })),
            format: FORMATS.map((f) => ({ icon: f.icon, label: f.label, run: () => format(f.run) })),
          }[menu.of]}
        />
      )}

      {sheet === "thinking" && (
        <Modal title="Thinking" onClose={() => setSheet(null)}>
          <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[var(--nv-muted)] max-h-[60vh] overflow-y-auto" data-testid="story-thinking">
            {thinking.trim() || (busy && gen?.phase !== "writing" ? "Waiting for the model…" : "Nothing to show: this model writes without sharing its thoughts.")}
          </p>
        </Modal>
      )}
    </div>
  );
}

/* room for the panel beside the text: the same width as in a chat */
const roomyQuery = () => (typeof window === "undefined" ? null : window.matchMedia?.("(min-width: 1360px)"));
const watchRoomy = (changed) => { const q = roomyQuery(); q?.addEventListener?.("change", changed); return () => q?.removeEventListener?.("change", changed); };
const useRoomy = () => useSyncExternalStore(watchRoomy, () => !!roomyQuery()?.matches, () => false);

/* The lines written as headings: [{ level, title, at }], `at` a place in the text. */
export function storyChapters(text) {
  return [...String(text || "").matchAll(/^(#{1,3})[ \t]+(\S.*)$/gm)].map((m) => ({ level: m[1].length, title: m[2].replace(/\*+/g, "").trim() || m[2], at: m.index }));
}

/* How far down `box` each chapter starts. Read draws headings; the editor and
   the page being written hold the bare text, where a range finds the place. */
function chapterSpots(box, text, chapters, reading) {
  if (!box || !text) return [];
  const top = text.getBoundingClientRect().top - text.scrollTop;
  if (reading) return [...text.querySelectorAll('[role="heading"]')].map((h) => h.getBoundingClientRect().top - top);
  const walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node = walk.nextNode();
  let from = 0;
  return chapters.map(({ at }) => {
    while (node && from + node.length <= at) { from += node.length; node = walk.nextNode(); }
    if (!node) return 0;
    range.setStart(node, at - from);
    range.setEnd(node, Math.min(node.length, at - from + 1));
    return range.getBoundingClientRect().top - top;
  });
}

const PANEL_TABS = [["notes", "Notes"], ["memory", "Memory"], ["settings", "Settings"]];

/* Notes, memory and settings, in the three shells of the chat's own panel. */
function StoryPanel({ shell, tab, onTab, onClose, children }) {
  const phone = shell === "page";
  const root = useRef(null);
  useEffect(() => { if (shell !== "dock") pageSlide(root.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const inside = (
    <>
      {phone && <BackLayer onBack={onClose} el={() => root.current} />}
      <div className="nv-panel-bar">
        {phone && <Button variant="icon" size="lg" icon={ChevronLeft} onClick={onClose} aria-label="Back" />}
        <h2 className="nv-panel-title">This story</h2>
        {!phone && <Button variant="icon" icon={X} onClick={onClose} aria-label="Close this panel" title="Close" />}
      </div>
      <ScrollTabs look="line" value={tab} aria-label="This story" className="nv-panel-tabs">
        {PANEL_TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} data-panel-tab={id} onClick={() => onTab(id)}>{label}</button>)}
      </ScrollTabs>
      <div className="nv-panel-scroll nv-kb"><div key={tab} className="nv-panel-page">{children}</div></div>
    </>
  );
  if (phone) {
    return createPortal(
      <section ref={root} role="dialog" aria-modal="true" aria-label="This story" tabIndex={-1} className="nv-chat-panel nv-screen nv-safe-x" data-shell="page" data-testid="story-panel">{inside}</section>,
      document.querySelector(".nv-root") || document.body,
    );
  }
  return (
    <aside ref={root} aria-label="This story" className="nv-chat-panel" data-shell={shell} data-testid="story-panel" onKeyDown={(e) => { if (e.key === "Escape" && shell === "drawer" && !e.defaultPrevented) { e.stopPropagation(); onClose(); } }}>
      {inside}
    </aside>
  );
}

/* a component, so only the phone's page joins the pop-up stack */
function BackLayer({ onBack, el }) { useBackLayer(onBack, el); return null; }

/* One entry of your own: sent when one of its words shows up in the text. */
function NewEntry({ onAdd }) {
  const [keys, setKeys] = useState("");
  const [content, setContent] = useState("");
  const ok = keys.trim() && content.trim();
  return (
    <Choice label="Add an entry">
      <div className="space-y-2" data-testid="story-new-entry">
        <TextInput value={keys} onChange={(e) => setKeys(e.target.value)} placeholder="Words that bring it up, separated by commas" aria-label="Entry keys" />
        <TextArea rows={3} value={content} onChange={(e) => setContent(e.target.value)} placeholder="What the model should know when they appear" aria-label="Entry text" />
        <Button disabled={!ok} onClick={() => { onAdd(keys, content); setKeys(""); setContent(""); showToast("Entry added."); }} className="w-full">Add entry</Button>
      </div>
    </Choice>
  );
}

/* Which lorebooks this story uses, and what they would send right now. */
function StoryBooks({ books, ids, lore, text, onToggle }) {
  const on = books.filter((b) => ids.includes(b.id));
  const found = storyLore(on, text, lore);
  const active = [...found.constant, ...found.triggered];
  return (
    <Choice label="Lorebooks">
      {books.length ? (
        <div className="space-y-2" data-testid="story-books">
          {books.map((b) => (
            <ToggleRow key={b.id} on={ids.includes(b.id)} title={b.name || "Untitled lorebook"} sub={`${b.entries.length} ${b.entries.length === 1 ? "entry" : "entries"}`} onClick={() => onToggle(b.id)} />
          ))}
          {lore.loreOn === false ? (
            <p className="nv-meta">Lorebooks are off in Settings.</p>
          ) : active.length > 0 && (
            <p className="nv-meta">Active now: {active.map(entryLabel).join(" · ")}</p>
          )}
        </div>
      ) : (
        <p className="nv-meta">No lorebooks yet. Make or import one in your library.</p>
      )}
    </Choice>
  );
}
