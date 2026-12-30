import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, Upload } from "lucide-react";
import { clamp } from "./theme.jsx";
import { AccBtn, Block, Button, Field, Modal, NovaMark, Row, Segmented, Slider, TextArea, TextInput, ToggleRow, useBackLayer } from "./ui.jsx";
import { DeleteRow } from "./DeleteRow.jsx";
import { ThinkingRow } from "./ThinkingRow.jsx";
import { Disclosure } from "./motion/Disclosure.jsx";
import { pageSlide } from "./motion/effects.js";
import { KOBOLD_IGNORES, activeModel, endpointFor, loadCatalogue, sentSampler } from "../lib/api.js";
import { useLocalServer } from "./LocalServer.jsx";
import { ADVANCED_TUNING, DEFAULT_ADVANCED_SAMPLERS, DEFAULT_STYLE, STYLE_PRESETS, outputLimit, STYLE_TUNING, activeCustomStyle, activePreset, customStyleList, parseStyleImport, presetFeatures, samplerPreset, savedTuning, styleDefaults, styleTuning, thinkingOn, withThinking, withTuning } from "../lib/styles.js";
import { formatTokens, styleTokens } from "../lib/tokens.js";
import { mergeRegex, regexFile, stPresetJson } from "../lib/tavern.js";
import { DEFAULT_PRESET_ID } from "../lib/defaultPreset.js";
import { useWide } from "../lib/wide.js";

/* counted once per saved prompt: the list redraws while a slider moves */
const SIZES = new WeakMap();
const sizeOf = (c) => {
  if (!c) return 0;
  if (!SIZES.has(c)) SIZES.set(c, styleTokens(c));
  return SIZES.get(c);
};

/* How much a prompt adds to every request, beside its name. Nothing for none. */
function PromptSize({ tokens }) {
  if (!tokens) return null;
  return <span className="nv-meta nv-num" data-prompt-tokens={tokens} data-tip={`About ${tokens} tokens sent with every reply`}>~{formatTokens(tokens)}</span>;
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true });
const SCRIPT_KINDS = { regex: "sent", display: "shown", saved: "saved" };
const hasParts = (c) => !!c && ((c.st?.blocks || []).some((b) => !b.marker) || Object.keys(SCRIPT_KINDS).some((k) => Array.isArray(c[k]) && c[k].length));

/* A preset's parts and scripts, in order, each with its switch. Saved
   straight away through save(item). */
function PresetParts({ c, save }) {
  const blocks = (c.st?.blocks || []).map((b, i) => ({ b, i })).filter((x) => !x.b.marker);
  /* Nova's Default shows only its switches, writing and graphics apart: its scripts follow them */
  const builtIn = c.id === DEFAULT_PRESET_ID;
  const groups = builtIn
    ? [["Writing", blocks.filter((x) => x.b.group !== "graphics")], ["Graphics", blocks.filter((x) => x.b.group === "graphics")]]
    : [["Parts", blocks]];
  const scripts = builtIn ? [] : Object.keys(SCRIPT_KINDS)
    .flatMap((k) => (Array.isArray(c[k]) ? c[k] : []).map((r, i) => ({ k, i, r })))
    .sort((a, b) => byName(a.r, b.r));
  return (
    <div className="space-y-5" data-preset-parts>
      {groups.map(([title, list]) => list.length > 0 && (
        <Block key={title} title={`${title} · ${list.filter((x) => x.b.on).length} of ${list.length} on`}>
          {list.map(({ b, i }) => (
            <ToggleRow key={i} title={b.name} on={!!b.on} onClick={() => save({ ...c, st: { ...c.st, blocks: c.st.blocks.map((x, j) => (j === i ? { ...x, on: !x.on } : x)) } })} />
          ))}
        </Block>
      ))}
      {scripts.length > 0 && (
        <Block title={`Scripts · ${scripts.filter((x) => !x.r.disabled).length} of ${scripts.length} on`}>
          {scripts.map(({ k, i, r }) => (
            <ToggleRow key={`${k}${i}`} title={r.name} sub={`Changes what is ${SCRIPT_KINDS[k]}`} on={!r.disabled} onClick={() => save({ ...c, [k]: c[k].map((x, j) => (j === i ? { ...x, disabled: !x.disabled } : x)) })} />
          ))}
        </Block>
      )}
    </div>
  );
}

const TEMPERATURES = [{ label: "Focused", value: 0.7 }, { label: "Balanced", value: 1 }, { label: "Wild", value: 1.3 }];
/* a value between the names is a stop of its own, so the slider never claims a name it is not on */
const temperatureStops = (v) => (TEMPERATURES.some((s) => s.value === v) ? TEMPERATURES : [...TEMPERATURES, { label: String(v), value: v }].sort((a, b) => a.value - b.value));

/* One fine-tuning value: a slider for feel, and a box for typing an exact
   number, since 0.95 is hard to land on with a thumb. The box keeps its own
   text while it is being typed in and commits on blur or Enter. */
/* `off`: a value the server in use does not read, greyed out with the reason */
export function TuneRow({ field, value, onChange, off = "" }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft == null) return;
    const v = parseFloat(draft.replace(",", "."));
    if (Number.isFinite(v)) onChange(clamp(v, field.min, field.max));
    setDraft(null);
  };
  const stops = field.key === "temperature" ? temperatureStops(value) : null;
  return (
    <div className={`nv-tune ${off ? "opacity-40 pointer-events-none" : ""}`} aria-disabled={off ? true : undefined}>
      <div className="flex items-center justify-between gap-3">
        <span className="nv-row-label min-w-0">
          {field.label}
          {(off || field.hint) && <span className="nv-meta"> {off || field.hint}</span>}
        </span>
        <input
          type="text" inputMode="decimal"
          value={draft ?? String(value)}
          aria-label={`${field.label}, exact value`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="nv-field nv-num nv-tune-number"
        />
      </div>
      {stops
        ? <><Slider bare label={field.label} stops={stops} value={value} onChange={onChange} /><span className="nv-tune-names" aria-hidden="true">{stops.map((s) => <span key={s.value} data-on={s.value === value ? "1" : undefined}>{s.label}</span>)}</span></>
        : <Slider bare label={field.label} min={field.min} max={field.max} step={field.step} value={value} onChange={onChange} />}
    </div>
  );
}

const SAMPLER_GROUPS = [
  ["DRY Repetition Penalty", ["dry_multiplier", "dry_base", "dry_allowed_length"]],
  ["Top-A Sampling", ["top_a"]],
  ["Mirostat", ["mirostat_mode", "mirostat_tau", "mirostat_eta"]],
  ["Classifier-Free Guidance", ["cfg_scale"]],
  ["Dynamic Temperature", ["dynatemp_min", "dynatemp_max", "dynatemp_exponent"]],
  ["XTC", ["xtc_probability", "xtc_threshold"]],
  ["Typical P and tail free", ["typical_p", "tfs"]],
  ["Smoothing", ["smoothing_factor", "smoothing_curve"]],
  ["Top n sigma", ["nsigma"]],
];

export function AdvancedSamplersSection({ values = {}, onChange, disabled = false, ignored = null }) {
  const [open, setOpen] = useState(false);
  const v = (k) => values[k] ?? DEFAULT_ADVANCED_SAMPLERS[k];
  const isActive =
    ["xtc_probability", "smoothing_factor", "nsigma", "dry_multiplier", "top_a", "mirostat_mode", "dynatemp_min", "dynatemp_max"].some((k) => v(k) > 0) ||
    v("typical_p") < 1 || v("tfs") < 1 || v("cfg_scale") > 1;
  return (
    <div>
      <button type="button" onClick={() => setOpen((x) => !x)} className="nv-row nv-row--ui nv-fold-row" aria-expanded={open}>
        <span className="nv-row-text"><span className="nv-row-label">Advanced Samplers (DRY, Mirostat, CFG)</span></span>
        <span className="nv-row-value">{isActive ? "active" : "off"}</span>
        <ChevronRight size={16} className="shrink-0 nv-chevron" data-angle="90" data-open={open ? "1" : "0"} aria-hidden />
      </button>
      <Disclosure open={open}>
        <div className={disabled ? "opacity-40 pointer-events-none" : ""}>
          {open && SAMPLER_GROUPS.map(([title, keys]) => (
            <div key={title}>
              <p className="nv-label nv-tune-title">{title}</p>
              {keys.filter((k) => !/^mirostat_(tau|eta)$/.test(k) || v("mirostat_mode") > 0).map((k) => (
                <TuneRow key={k} field={ADVANCED_TUNING.find((f) => f.key === k)} off={ignored?.has(k) ? ignored.why : ""} value={v(k)} onChange={(x) => onChange({ [k]: x })} />
              ))}
            </div>
          ))}
        </div>
      </Disclosure>
    </div>
  );
}

/* The fine-tuning switch and values for one style, on the selected model.
   Each model keeps its own values, so the switch names the model. The values
   show only while it is on, so a scroll past them cannot nudge a slider that
   does nothing. Every change passes closes=false so an open sheet stays open. */
export function StyleTuner({ settings, preset, onChange }) {
  const tune = styleTuning(settings, preset);
  const ep = endpointFor(settings);
  const { src } = ep;
  /* KoboldCpp reads all but a couple of these: those are greyed out */
  const { info } = useLocalServer(src === "local" ? ep.base : "", ep.key);
  const ignored = info?.kind === "koboldcpp" ? Object.assign(new Set(KOBOLD_IGNORES), { why: "KoboldCpp ignores it" }) : null;
  const model = activeModel(settings);
  const save = (patch) => onChange(withTuning(settings, preset.id, { ...tune, ...patch }), false);
  return (
    <Block>
      <ToggleRow on={!!tune.on} onClick={() => save({ on: !tune.on })} title="Fine tune" sub={model && model !== "local" ? `Only for ${model.split("/").pop()}` : null} />
      {tune.on && STYLE_TUNING.map((f) => (
        <TuneRow key={f.key} field={f.key === "max_tokens" ? { ...f, max: outputLimit(model) } : f} off={ignored?.has(f.key) ? ignored.why : ""} value={tune[f.key]} onChange={(v) => save({ [f.key]: v })} />
      ))}
      {tune.on && <AdvancedSamplersSection values={tune} onChange={(patch) => save(patch)} ignored={ignored} />}
      {tune.on && src === "openrouter" && <ToggleRow on={!!tune.strict} onClick={() => save({ strict: !tune.strict })} title="Only providers that support every value" />}
      {tune.on && <Row label="Reset to defaults" chevron={false} onClick={() => save(styleDefaults(preset, src))} />}
    </Block>
  );
}

const fmt = (v) => String(Math.round(Number(v) * 1000) / 1000);
/* the value at which a sampler does nothing */
const NEUTRAL = { top_p: 1, top_k: 0, min_p: 0, frequency_penalty: 0, presence_penalty: 0, repetition_penalty: 1 };

/* What one style sends on the selected model and service, whether fine tuning
   is on or not. It is for feedback only: the values come from sentSampler,
   the function the request itself is built from, so a value a service does
   not take shows as not sent rather than as set. */
export function GenSettings({ settings, styleId }) {
  const { style, ep, sent } = sentSampler({ ...settings, stylePreset: styleId });
  const wanted = style.tuned || { temperature: style.temperature, max_tokens: style.max_tokens };
  const known = new Set([...STYLE_TUNING.map((f) => f.key), "rep_pen"]);
  const extras = Object.entries(sent).filter(([k]) => !known.has(k));
  const rows = STYLE_TUNING.map((f) => {
    const v = sent[f.key] ?? (f.key === "repetition_penalty" ? sent.rep_pen : undefined);
    if (v != null) return { f, text: f.key === "max_tokens" ? `${fmt(v)} tokens` : fmt(v), sent: true };
    const w = wanted[f.key];
    if (w != null && w !== NEUTRAL[f.key]) return { f, text: fmt(w), sent: false, note: `${ep.name} does not take it` };
    return { f, text: w != null ? "off" : "service default", sent: false };
  });
  return (
    <section aria-label="What is sent">
      <h3 className="nv-label nv-block-title">Sent to {ep.name}</h3>
      <dl className="nv-sent">
        {rows.map(({ f, text, sent: on, note }) => (
          <div key={f.key} data-sent={on ? "1" : undefined}>
            <dt>{f.label}</dt>
            <dd className="nv-num">{note && <span>{note} </span>}<span className={note ? "line-through" : ""}>{text}</span></dd>
          </div>
        ))}
        {extras.map(([k, v]) => <div key={k} data-sent="1"><dt>{k}</dt><dd className="nv-num">{typeof v === "number" ? fmt(v) : JSON.stringify(v)}</dd></div>)}
      </dl>
      {thinkingOn(settings) && <p className="nv-meta px-4 pt-2">The length gets extra room while thinking is on.</p>}
    </section>
  );
}

/* phones only: back leaves the preset's page before it leaves what is under it */
function BackLayer({ onBack, el }) {
  useBackLayer(onBack, el);
  return null;
}

/* The one reply-style picker, used in Settings and from inside a chat: the
   list, and a page for each preset. `bare` fills its container and scrolls
   by itself, for the chat's side panel.

   onChange(next, closes) gets the whole settings; closes is false for changes
   that should leave an open sheet open, so flipping the thinking switch does
   not dismiss it. */
export function StyleChips({ settings, onChange, bare = false }) {
  const ep = endpointFor(settings);
  /* OpenRouter's catalogue says what each model's thinking takes */
  const [, learned] = useState(0);
  useEffect(() => {
    if (ep.src !== "openrouter") return;
    let live = true;
    loadCatalogue().then(() => { if (live) learned((n) => n + 1); }, () => {});
    return () => { live = false; };
  }, [ep.src]);
  const list = <CustomStyles settings={settings} onChange={onChange} title={bare ? undefined : "Reply style"} />;
  return bare ? <div className="nv-style-bare">{list}</div> : list;
}

const draftOf = (c) => ({ id: c.id, name: c.name, text: c.st ? stPresetJson(c) : c.text || "", sampler: c.sampler, temperature: c.temperature, maxTokens: c.maxTokens, post: c.post, inject: c.inject, regex: c.regex, display: c.display, saved: c.saved, layout: c.layout, modes: c.modes, formats: c.formats, st: c.st });

/* Pick a prompt, add one by pasting text or loading a .txt or .json file,
   edit or delete it. Everything is saved into settings, on the device. */
const NEW = "new";
export function CustomStyles({ settings, onChange, title }) {
  const wide = useWide();
  const list = customStyleList(settings);
  const selected = list.find((x) => x.id === settings.customStyleId) || list[0];
  const isCustom = activePreset(settings).custom;
  const none = STYLE_PRESETS.find((p) => !p.custom);
  const noneOn = activePreset(settings).id === none.id;
  const usable = activeCustomStyle(settings);
  /* the preset whose page is open; one deleted meanwhile falls back to the list */
  const [at, setAt] = useState(null);
  const open = list.find((x) => x.id === at);
  const page = at === NEW || at === none.id || open ? at : null;
  const [tab, setTab] = useState("parts");
  /* unsaved changes to the open prompt, null when there are none */
  const [draft, setDraft] = useState(null);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef(null);
  const host = useRef(null);
  const first = useRef(true);
  const stored = useMemo(() => (open ? draftOf(open) : { name: "", text: "" }), [open]);
  const text = draft || stored;
  const edit = (patch) => setDraft({ ...text, ...patch });

  const saved = Array.isArray(settings.customStyles) ? settings.customStyles : [];
  const newId = () => `imp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    let box = host.current?.parentElement;
    while (box && box.scrollTop <= 0) box = box.parentElement;
    if (box && host.current.getBoundingClientRect().top < box.getBoundingClientRect().top) host.current.scrollIntoView?.({ block: "start" });
    pageSlide(host.current, { back: page == null });
  }, [page]);

  const visit = (id) => { setErr(""); setDraft(null); setTab("parts"); setAt(id); };
  const leave = () => { setErr(""); setDraft(null); setAt(null); };
  const back = () => (draft && (draft.text.trim() || draft.name.trim()) ? setAsking(true) : leave());

  /* Upserts each item by id. A new prompt becomes the one in use; saving one
     that is already there leaves the choice alone. */
  const commit = (items) => {
    let next = [...saved];
    for (const it of items) {
      const i = next.findIndex((x) => x.id === it.id);
      if (i >= 0) next[i] = it;
      else next.push(it);
    }
    const last = items[items.length - 1].id;
    const added = !saved.some((x) => x.id === last);
    onChange({ ...settings, customStyles: next, ...(added ? { stylePreset: "custom", customStyleId: last } : {}) }, false);
    setDraft(null);
    setErr("");
    if (page === NEW) setAt(null);
  };

  /* The box holds the raw text (a SillyTavern preset as its JSON) and is read again on save. */
  const save = () => {
    const draft = text;
    try {
      const fallback = draft.name.trim() || "Imported prompt";
      const parsed = parseStyleImport(draft.text, fallback);
      if (parsed.length > 1 && !draft.id) {
        commit(parsed.map((x) => ({ ...x, id: newId(), importedAt: Date.now() })));
        return true;
      }
      const x = parsed[0];
      /* settings found in the box win; otherwise the ones loaded or saved
         with this prompt are kept, so editing its text does not lose them */
      const found = x.sampler || x.temperature != null || x.maxTokens != null;
      const sampler = found ? x.sampler : draft.sampler;
      const temperature = found ? x.temperature : draft.temperature;
      const maxTokens = found ? x.maxTokens : draft.maxTokens;
      /* A SillyTavern preset pasted in brings its own blocks; plain text keeps
         a plain prompt's after-chat block and drops a replaced preset's. */
      const st = x.st || x.post || x.inject || x.layout || x.modes ? x : draft.st ? {} : draft;
      /* regex scripts live beside the text (the preset's JSON leaves them out), so they are kept */
      const scripts = (k) => mergeRegex(draft[k], x[k] || []);
      commit([{
        id: draft.id || newId(),
        /* a name typed in the box wins over one found in the JSON */
        name: draft.name.trim() || x.name,
        text: x.text,
        ...(sampler ? { sampler } : {}),
        ...(!sampler && temperature != null ? { temperature } : {}),
        ...(!sampler && maxTokens != null ? { maxTokens } : {}),
        ...(st.post?.trim() ? { post: st.post } : {}),
        ...(st.inject?.length ? { inject: st.inject } : {}),
        ...Object.fromEntries(["regex", "display", "saved"].map((k) => [k, scripts(k)]).filter(([, v]) => v.length)),
        ...(st.layout?.length ? { layout: st.layout } : {}),
        ...(st.modes ? { modes: st.modes } : {}),
        ...(st.formats ? { formats: st.formats } : {}),
        ...(x.st ? { st: x.st } : {}),
        importedAt: Date.now(),
      }]);
      return true;
    } catch (e) {
      setErr(e.message || String(e));
    }
  };

  /* A file goes through the same reader as pasted text. One prompt lands in
     the editor to be checked before saving; several are saved straight away.
     A file of generation settings alone, loaded while a prompt is open,
     gives that prompt its settings and leaves the text as it is. */
  const loadFile = async (file) => {
    const draft = page == null ? null : text;
    try {
      const raw = await file.text();
      /* a preset's regex file: its scripts join the open prompt, or the selected one */
      const scripts = regexFile(raw);
      if (scripts) {
        const withScripts = (s) => ({ ...s, regex: mergeRegex(s.regex, scripts.regex), display: mergeRegex(s.display, scripts.display), saved: mergeRegex(s.saved, scripts.saved) });
        if (draft) { setErr(""); setDraft(withScripts(draft)); }
        /* Default always comes from the app, so scripts added to it would be dropped */
        else if (selected && selected.id !== DEFAULT_PRESET_ID) commit([withScripts(selected)]);
        else throw new Error("Import the preset first, then load its regex file into it.");
        return;
      }
      const base = file.name.replace(/\.[^.]+$/, "") || "Imported prompt";
      const parsed = parseStyleImport(raw, base, { allowEmpty: !!draft?.text?.trim() });
      if (parsed.length > 1 && !draft?.id) {
        commit(parsed.map((x) => ({ ...x, id: newId(), importedAt: Date.now() })));
        return;
      }
      const x = parsed[0];
      setErr("");
      if (page == null) visit(NEW);
      const d = draft;
      setDraft(!x.text && !x.st
        /* settings only: the open prompt takes them, its text stays */
        ? { ...d, sampler: x.sampler, temperature: x.temperature, maxTokens: x.maxTokens }
        /* a new prompt: the file's raw text replaces the old one and its parts; the open prompt's settings and scripts stay */
        : { id: d?.id, name: x.name, text: raw.replace(/^﻿/, "").trim(), sampler: d?.sampler, temperature: d?.temperature, maxTokens: d?.maxTokens, regex: d?.regex, display: d?.display, saved: d?.saved });
    } catch (e) {
      setErr(`${file.name}: ${e.message || e}`);
    }
  };

  const remove = (id) => {
    const next = saved.filter((x) => x.id !== id);
    const s2 = { ...settings, customStyles: next };
    if (!customStyleList(s2).some((x) => x.id === s2.customStyleId)) s2.customStyleId = s2.customStyles?.[0]?.id || "";
    onChange(s2, false);
    leave();
  };

  const file = (
    <input
      ref={fileRef}
      type="file"
      accept=".json,.txt,.md,application/json,text/plain,text/markdown"
      className="hidden"
      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) loadFile(f); }}
    />
  );
  const problem = err && <p role="alert" className="nv-form-error">{err}</p>;

  if (page != null) {
    const c = page === NEW ? null : list.find((x) => x.id === page);
    const isNone = page === none.id;
    const builtIn = page === DEFAULT_PRESET_ID;
    const tabs = page === NEW ? [] : [
      ...(hasParts(c) ? [{ id: "parts", label: "Toggles" }] : []),
      ...(!isNone && !builtIn ? [{ id: "prompt", label: "Prompt" }] : []),
      { id: "gen", label: "Generation" },
    ];
    const now = page === NEW ? "prompt" : tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
    /* the page shows this preset's own numbers whether or not it is the one in use */
    const mine = isNone ? { ...settings, stylePreset: none.id } : { ...settings, stylePreset: "custom", customStyleId: page };
    return (
      <div ref={host} className="nv-style-page">
        {!wide && <BackLayer onBack={back} el={() => host.current} />}
        <div className="nv-style-head">
          <Button variant="icon" icon={ChevronLeft} onClick={back} aria-label="Back to reply styles" className="-ml-2" />
          <h3 className="truncate">{page === NEW ? "New prompt" : isNone ? none.name : c?.name}</h3>
        </div>
        {tabs.length > 1 && <Segmented options={tabs} value={now} onChange={setTab} />}
        {now === "prompt" && (
          <div className="space-y-4">
            <Field label="Name">
              <TextInput value={text.name} onChange={(e) => edit({ name: e.target.value })} placeholder="Name this prompt" />
            </Field>
            <Field label="Prompt">
              <TextArea
                rows={16}
                value={text.text}
                spellCheck={false}
                onChange={(e) => edit({ text: e.target.value })}
                placeholder={"Paste the prompt as plain text, or paste JSON.\n{{char}} and {{user}} are filled in."}
              />
            </Field>
            {text.post != null && !text.st && (
              <Field label="After the chat">
                <TextArea rows={6} value={text.post} onChange={(e) => edit({ post: e.target.value })} placeholder="Sent after the newest message, the last thing the model reads." />
              </Field>
            )}
            {problem}
            <div className="flex items-center gap-2">
              <Button icon={Upload} onClick={() => fileRef.current?.click()}>Load file</Button>
              <div className="flex-1" />
              <AccBtn onClick={save} disabled={!text.text.trim() || (page !== NEW && !draft)}>Save</AccBtn>
            </div>
          </div>
        )}
        {/* the draft holds the old switches, so it is settled before one is flipped */}
        {now === "parts" && <PresetParts c={c} save={(item) => (draft ? setAsking(true) : commit([item]))} />}
        {now === "gen" && (
          <>
            <StyleTuner settings={mine} preset={samplerPreset(mine)} onChange={(next) => onChange({ ...next, stylePreset: settings.stylePreset, customStyleId: settings.customStyleId }, false)} />
            <GenSettings settings={mine} styleId={mine.stylePreset} />
          </>
        )}
        {c && !builtIn && <Block><DeleteRow label="Delete this prompt" onConfirm={() => remove(c.id)} /></Block>}
        {file}
        {asking && (
          <Modal title="Save this prompt?" popup onClose={() => setAsking(false)}>
            <p className="text-sm leading-relaxed" style={{ color: "var(--nv-muted)" }}>Your changes are not saved yet.</p>
            <div className="flex items-center gap-2 mt-5">
              <Button onClick={() => { setAsking(false); leave(); }} className="flex-1">Discard</Button>
              <AccBtn onClick={() => { setAsking(false); if (save()) leave(); }} disabled={!draft?.text.trim()} className="flex-1">Save</AccBtn>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  const row = ({ id, name, on, size, sub, mark, pick }) => (
    <Row
      key={id}
      data-on={on ? "1" : undefined}
      aria-current={on || undefined}
      label={<span className="nv-style-name">{mark && <NovaMark size={16} />}<span className="truncate">{name}</span>{size}</span>}
      sub={sub || null}
      value={on ? <Check size={16} aria-label="In use" style={{ color: "var(--nv-ink)" }} /> : null}
      onClick={pick}
      trailing={<Button size="sm" variant="ghost" onClick={() => visit(id)} aria-label={`Edit ${name}`}>Edit</Button>}
    />
  );
  return (
    <div ref={host} className="space-y-5">
      {!usable && (
        <p className="nv-form-error" role="status">
          {selected?.name || "This prompt"} is empty. Replies use {STYLE_PRESETS.find((p) => p.id === DEFAULT_STYLE).name} for now.
        </p>
      )}
      <Block>
        <ToggleRow on={settings.cardInstructions !== false} onClick={() => onChange({ ...settings, cardInstructions: settings.cardInstructions === false }, false)} title="Use card instructions" sub="A card can bring its own prompt" />
        <ThinkingRow settings={settings} onChange={(v) => onChange(withThinking(settings, v), false)} />
      </Block>
      <Block title={title}>
        {row({
          id: none.id, name: none.name, on: noneOn, sub: savedTuning(settings, none.id)?.on ? "Fine tuned" : "Only the card and the chat",
          pick: () => onChange({ ...settings, stylePreset: none.id }, false),
        })}
        {list.map((c) => {
          const builtIn = c.id === DEFAULT_PRESET_ID;
          return row({
            id: c.id, name: c.name, mark: builtIn, on: isCustom && selected?.id === c.id,
            size: <PromptSize tokens={sizeOf(c)} />,
            sub: builtIn ? "" : presetFeatures(c).map((f) => f.label).join(", "),
            pick: () => {
              if (!c.text?.trim() && !c.st) { onChange({ ...settings, customStyleId: c.id }, false); visit(c.id); setTab("prompt"); }
              else onChange({ ...(c.thinking && !thinkingOn(settings) ? withThinking(settings, true) : settings), stylePreset: "custom", customStyleId: c.id }, false);
            },
          });
        })}
      </Block>
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Button icon={Plus} onClick={() => visit(NEW)} className="flex-1">Paste a prompt</Button>
          <Button icon={Upload} onClick={() => fileRef.current?.click()} className="flex-1">Import file</Button>
        </div>
        {problem}
        {file}
      </div>
    </div>
  );
}
