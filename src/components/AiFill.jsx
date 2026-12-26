import { useDeferredValue, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ChevronRight, PenLine, Upload, Wand2 } from "lucide-react";
import { Disclosure } from "./motion/Disclosure.jsx";
import { useLocalServers } from "./LocalServer.jsx";
import { ModelPicker } from "./models.jsx";
import { AccBtn, Block, Button, Field, Modal, Row, Segmented, TextArea, ToggleRow } from "./ui.jsx";
import { activity, activityModelLabel, cancelActivity, dismissActivity, runActivity, updateActivityResult, takeActivityOpen, takeActivityResult, useActivity, useActivityFocus } from "../lib/activity.js";
import { completeJson, hasKey, writerModelOf, writerModelPatch } from "../lib/api.js";
import { undoToast } from "../lib/toast.js";
import { cardChecks } from "../lib/cardChecks.js";
import { AI_SCHEMAS, DEFAULT_STUDIO_PROMPT, STUDIO_PROMPTS, cardJobOf, fieldOf, resultFill, writeCard } from "../lib/cardStudio.js";

/* The engine (schemas, prompts, coercion) lives in lib/cardStudio.js. */
export { AI_SCHEMAS, cardJobOf, cardSystem, cardUser } from "../lib/cardStudio.js";

/* what reopens the panel by itself: work still running, or a result nobody has used */
const pendingCard = (j) => j.status === "running" || (j.status === "done" && j.result !== undefined);
const cardJob = (kind, itemId) => activity.get().findLast((j) => cardJobOf(j, kind, itemId) && pendingCard(j));
/* the island's event: { kind, itemId }, or a bare kind */
const studioEventFor = (detail, kind, itemId) =>
  typeof detail === "string" ? detail === kind : detail?.kind === kind && (detail.itemId || null) === (itemId || null);
const asList = (v) => (Array.isArray(v) ? v : []);
const crowded = (kind, values) => kind === "universes" && (asList(values?.characters).length > 10 || asList(values?.locations).length > 10);

const CROWDED = "Every character and place is sent with every reply, so replies use more tokens, get slower and cost more. Scope only scans the first part of a very large universe.";

const promptOptions = [
  { id: "default", label: "Default" },
  ...Object.keys(STUDIO_PROMPTS).filter((id) => id !== "default").map((id) => ({ id, label: id.replace(/[-_]/g, " ") })),
  { id: "custom", label: "Custom" },
];

/* ---------- Fill with AI: the button in an editor's header and its pop-up ----------

   `current` is what the form already holds, in the card's own shape, or
   null for an empty form. The job runs in the activity store, so it keeps
   going when the form closes; reopened, the pop-up shows the running job, or
   offers a result that finished while the form was closed. `control` gets a
   function that opens it on one part of the card (the icon in a field). */

export function AiFill({ kind, itemId = null, settings, current, onFill, onSettings, control }) {
  "use no memo"; // reads the local server cache while drawing (useLocalServers)
  useLocalServers();
  const schema = AI_SCHEMAS[kind];
  const job = useActivity((jobs) => jobs.findLast((j) => cardJobOf(j, kind, itemId)));
  const [open, setOpen] = useState(() => !!cardJob(kind, itemId) || !!takeActivityOpen((j) => cardJobOf(j, kind, itemId)));
  const saved = settings.cardStudio?.[kind] || {};
  const [brief, setBrief] = useState(current ? "" : saved.brief || "");
  const [interview, setInterview] = useState(saved.interview === true);
  const [promptMode, setPromptMode] = useState(promptOptions.some((p) => p.id === saved.promptMode) ? saved.promptMode : "default");
  const custom = promptMode === "custom";
  const promptFile = useRef(null);
  const [fileError, setFileError] = useState("");
  const [promptText, setPromptText] = useState(typeof saved.customPrompt === "string" ? saved.customPrompt : DEFAULT_STUDIO_PROMPT);
  const questionJob = useActivity((jobs) => jobs.findLast((j) => cardJobOf(j, kind, itemId) && j.result?.questions));
  const pending = questionJob?.result;
  const [part, setPart] = useState(null);
  const [reasoning, setReasoning] = useState("");
  const [showReasoning, setShowReasoning] = useState(false);
  const [showModel, setShowModel] = useState(false);
  const [warn, setWarn] = useState(false);
  /* jobs this mount watched run: their results go straight into the form */
  const watched = useRef(new Set());
  const running = job?.status === "running";
  const held = job?.status === "done" && job.result !== undefined && !job.result?.questions && !watched.current.has(job.id) ? job : null;
  /* while the panel shows the job's own progress, the pill does not repeat it */
  useActivityFocus(job?.id, open && running);

  useEffect(() => {
    const reopen = (event) => {
      if (!studioEventFor(event.detail, kind, itemId)) return;
      takeActivityOpen((j) => cardJobOf(j, kind, itemId));
      setOpen(true);
    };
    window.addEventListener("nova-card-studio", reopen);
    return () => window.removeEventListener("nova-card-studio", reopen);
  }, [kind, itemId]);

  useImperativeHandle(control, () => (key) => { setPart(current ? key : null); setOpen(true); });

  /* the form only knows a part while it has content */
  useEffect(() => { if (!current && part) setPart(null); }, [current, part]);

  /* worked out after the typing that changed the card is drawn */
  const settled = useDeferredValue(kind === "characters" ? current : null);
  const checks = useMemo(() => (settled ? cardChecks(settled) : []), [settled]);

  const fillRef = useRef(onFill);
  fillRef.current = onFill;
  const apply = (j) => {
    const result = takeActivityResult(j.id);
    if (result === undefined) return;
    const { part: key, values } = resultFill(kind, result);
    const restore = fillRef.current?.(values, { part: key });
    setOpen(false);
    /* the form now has content: the box becomes "what to change", empty */
    setBrief("");
    setPart(null);
    setWarn(crowded(kind, values));
    const missing = result.missing?.map((k) => fieldOf(schema, k)?.label).filter(Boolean);
    const what = missing?.length ? `Draft filled · missing ${missing.join(", ")}` : key ? `${fieldOf(schema, key)?.label || "Part"} rewritten` : "Card written";
    undoToast(what, () => { if (typeof restore === "function") restore(); setWarn(false); });
  };
  useEffect(() => {
    if (!job) return;
    if (job.status === "running") watched.current.add(job.id);
    else if (job.status === "done" && job.result !== undefined && watched.current.has(job.id)) {
      watched.current.delete(job.id);
      if (!job.result?.questions) apply(job);
    }
  }); // every render: the job object changes on each status patch

  if (!schema) return null;
  const noKey = !hasKey(settings);
  const writer = writerModelOf(settings);
  const field = part ? fieldOf(schema, part) : null;
  const error = job?.status === "error" ? job.error : null;

  const store = (patch) => {
    const all = settings.cardStudio || {};
    onSettings?.({ cardStudio: { ...all, [kind]: {
      brief: saved.brief || "", interview, promptMode,
      ...(custom || saved.customPrompt !== undefined ? { customPrompt: promptText } : {}), ...patch,
    } } });
  };

  const editPrompt = (text) => {
    setPromptText(text);
    setFileError("");
    store({ customPrompt: text });
  };

  const write = async () => {
    if (cardJob(kind, itemId)?.status === "running") return;
    if (!pending && !current) store({ brief });
    setReasoning("");
    setWarn(false);
    /* a new attempt replaces any failure of this kind still on the island */
    for (const previous of activity.get()) {
      if (previous.owner?.cardKind === kind && previous.status === "error") dismissActivity(previous.id);
    }
    const snapshot = pending ? {
      ...pending.snapshot, interview: false,
      clarifications: pending.questions.map((question, i) => ({ question, answer: pending.answers[i]?.trim() || "" })),
    } : { brief, current, part: field?.key || null, prompt: custom ? promptText : STUDIO_PROMPTS[promptMode], interview };
    try {
      await runActivity({
        kind: "Card Studio · " + schema.label, owner: { cardKind: kind, itemId: itemId || null },
        dedupeKey: `card:${kind}:${itemId || "new"}`, model: activityModelLabel(settings, writer),
        phase: snapshot.interview ? "Reading the brief" : snapshot.part ? `Rewriting ${fieldOf(schema, snapshot.part).label.toLowerCase()}` : "Writing the card",
      }, async (h) => {
        watched.current.add(h.id);
        let phase = null;
        const ask = (system, user) => completeJson({
          settings, system, user, signal: h.signal, activity: h, maxTokens: 8000,
          onReasoning: (t) => { if (phase) h.phase(phase); setReasoning((r) => r + t); },
          onProgress: () => { if (phase) h.phase(phase); },
        });
        const out = await writeCard({ kind, ...snapshot, ask, signal: h.signal, onPhase: (p) => { phase = p; h.phase(p); } });
        h.signal.throwIfAborted();
        /* an older finished result for this card is superseded */
        for (const previous of activity.get()) {
          if (!cardJobOf(previous, kind, itemId) || previous.id === h.id) continue;
          if ((previous.status === "done" && previous.result !== undefined) || previous.status === "error") takeActivityResult(previous.id);
        }
        return { studio: true, ...out, ...(out.questions ? { snapshot, answers: [] } : {}) };
      });
    } catch {
      /* failures stay on the job, which the panel shows */
    }
  };

  const stop = () => job && cancelActivity(job.id);
  const discard = () => held && takeActivityResult(held.id);
  const label = schema.label;
  const subtitle = running
    ? job.phase || "Writing…"
    : pending ? "Interview questions are ready"
    : held ? "A result is ready"
    : checks.length ? `${checks.length} to check`
    : "";

  return (
    <>
      <Button type="button" icon={Wand2} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}
        className="nv-ed-fill" title={subtitle || undefined} data-note={subtitle ? "1" : undefined} data-busy={running ? "1" : undefined}>
        <span className="nv-ed-fill-label">Fill with AI</span>
      </Button>
      {warn && crowded(kind, current) && (
        <span role="status" className="sr-only">{CROWDED}</span>
      )}
      {open && (
        <Modal title="Fill with AI" onClose={() => setOpen(false)}>
            <section aria-label={`Fill with AI · ${label}`} className="space-y-4">
              {held && (
                <div className="nv-block nv-set-pad" role="status">
                  <p className="text-sm">
                    {resultFill(kind, held.result).part ? `A rewritten ${fieldOf(schema, resultFill(kind, held.result).part)?.label.toLowerCase()} is ready.` : `A new ${label} finished while this form was closed.`}
                  </p>
                  <div className="flex gap-2">
                    <AccBtn onClick={() => apply(held)} className="flex-1">Use it</AccBtn>
                    <Button type="button" onClick={discard}>Discard</Button>
                  </div>
                </div>
              )}

              {pending ? (
                <div className="space-y-3">
                  <p className="nv-label" role="status">Interview questions</p>
                  {pending.questions.map((q, i) => (
                    <Field key={i} label={q}>
                      <TextArea rows={2} disabled={running} value={pending.answers[i] || ""} placeholder="Optional answer"
                        onChange={(e) => {
                          const answers = [...pending.answers];
                          answers[i] = e.target.value;
                          updateActivityResult(questionJob.id, { ...pending, answers });
                        }} />
                    </Field>
                  ))}
                  {!running && <Button type="button" onClick={() => takeActivityResult(questionJob.id)}>Discard interview</Button>}
                </div>
              ) : <>
                <Field label={current ? "What to change" : `Your ${label}, in your own words`}>
                  <TextArea
                    rows={current ? 3 : 5}
                    value={brief}
                    onChange={(e) => setBrief(e.target.value)}
                    placeholder={current ? (field ? `How should the ${field.label.toLowerCase()} change? (optional)` : "Darker, give her a brother, more openings… (optional)") : schema.placeholder}
                  />
                </Field>

                {checks.length > 0 && (
                  <div className="space-y-2">
                    <p className="nv-label">To check</p>
                    <ul className="space-y-1 text-[13px] text-[var(--nv-muted)] leading-relaxed list-disc pl-4">
                      {checks.map((c) => <li key={c.id}>{c.label}</li>)}
                    </ul>
                    <Button type="button" size="sm" onClick={() => {
                      setPart(null);
                      setBrief((b) => [b.trim(), ...checks.map((c) => c.fix).filter((fix) => !b.includes(fix))].filter(Boolean).join("\n"));
                    }}>Ask for fixes</Button>
                  </div>
                )}

                {current && (
                  <div className="space-y-1.5">
                    <p className="nv-label">Part</p>
                    <div role="radiogroup" aria-label="Part to write" className="flex flex-wrap gap-1.5">
                      {[{ key: null, label: "Whole card" }, ...schema.fields].map((f) => {
                        const on = (part || null) === f.key;
                        return (
                          <Button
                            key={f.key || "all"}
                            type="button"
                            size="sm"
                            selected={on}
                            role="radio"
                            aria-checked={on}
                            data-on={on ? "1" : undefined}
                            onClick={() => setPart(f.key)}
                          >
                            {f.label}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <Block>
                  <Row label="Written by" value={activityModelLabel(settings, writer)} onClick={() => setShowModel(true)} />
                  <ToggleRow title="Interview questions" sub="It asks a few questions before it writes."
                    on={interview} onClick={() => { setInterview(!interview); store({ interview: !interview }); }} />
                  <div className="nv-set-pad">
                  <p className="text-sm">Writing prompt</p>
                  <Segmented value={promptMode} options={promptOptions}
                    onChange={(id) => { setPromptMode(id); store({ promptMode: id }); }} />
                  {custom && <>
                    <Field label="Custom writing prompt">
                      <TextArea rows={6} value={promptText} onChange={(e) => editPrompt(e.target.value)} />
                    </Field>
                    <Button type="button" icon={Upload} onClick={() => promptFile.current?.click()}>Load prompt file</Button>
                    <input ref={promptFile} type="file" accept=".txt,.md,text/plain,text/markdown" className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        try {
                          const text = await file.text();
                          if (text.trim()) editPrompt(text);
                          else setFileError("This prompt file is empty.");
                        } catch { setFileError("Could not read the prompt file."); }
                      }} />
                    {fileError && <p role="alert" className="nv-form-error">{fileError}</p>}
                  </>}
                  </div>
                </Block>
              </>}

              {noKey && <p className="nv-form-error" role="status">Add a provider and key in Settings first.</p>}

              {running ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2" role="status">
                    <PenLine size={13} className="shrink-0 text-[var(--nv-key)]" />
                    <p className="text-sm flex-1 min-w-0 truncate">{job.phase || "Writing…"}</p>
                    {job.percent != null && <p className="nv-meta nv-num">{job.percent}%</p>}
                    <Button type="button" size="sm" onClick={stop} className="shrink-0">Stop</Button>
                  </div>
                  {reasoning && (
                    <div className="nv-block">
                      <button type="button" onClick={() => setShowReasoning((v) => !v)} aria-expanded={showReasoning} className="w-full min-h-11 flex items-center gap-2 px-3.5 text-left">
                        <p className="nv-meta flex-1">Thinking…</p>
                        <ChevronRight size={13} className="text-zinc-600 nv-chevron" data-angle="90" data-open={showReasoning ? "1" : "0"} />
                      </button>
                      <Disclosure open={showReasoning}>
                        <div>
                          {showReasoning && <Reasoning text={reasoning} />}
                        </div>
                      </Disclosure>
                    </div>
                  )}
                </div>
              ) : (
                <AccBtn
                  disabled={noKey || (!pending && ((!current && !brief.trim()) || (custom && !promptText.trim())))}
                  onClick={write}
                  size="lg"
                  icon={Wand2}
                  className="w-full"
                >
                  {pending ? "Finish card" : current ? (field ? `Rewrite ${field.label.toLowerCase()}` : "Rewrite") : `Write the ${label}`}
                </AccBtn>
              )}

              {error && <p role="alert" className="nv-form-error">{error}</p>}
            </section>
        </Modal>
      )}

      {showModel && (
        <ModelPicker
          settings={settings}
          current={writer}
          onPick={(id) => onSettings?.(writerModelPatch(settings, id))}
          onChange={(patch) => onSettings?.(patch)}
          onClose={() => setShowModel(false)}
        />
      )}
    </>
  );
}

/* the model's thinking, streamed while it writes; kept small */
function Reasoning({ text }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <div ref={ref} className="max-h-28 overflow-y-auto px-3 pb-2">
      <p className="nv-meta leading-relaxed whitespace-pre-wrap">{text}</p>
    </div>
  );
}
