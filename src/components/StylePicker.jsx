import { Disclosure } from "./motion/Disclosure.jsx";
import { MotionList } from "./motion/MotionList.jsx";
import React, { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ChevronRight, SlidersHorizontal, Code, Layers, ListChecks, MousePointerClick, Plus, Regex, Upload } from "lucide-react";
import { clamp } from "./theme.jsx";
import { AccBtn, Button, Field, PickRow, Segmented, TextArea, TextInput, Toggle } from "./ui.jsx";
import { KOBOLD_IGNORES, activeModel, endpointFor, loadCatalogue, sentSampler, thinkingControl, thinkingFor } from "../lib/api.js";
import { useLocalServer } from "./LocalServer.jsx";
import { ADVANCED_TUNING, DEFAULT_ADVANCED_SAMPLERS, DEFAULT_STYLE, STYLE_PRESETS, outputLimit, STYLE_TUNING, activeCustomStyle, activePreset, customStyleList, parseStyleImport, presetFeatures, samplerPreset, savedTuning, styleDefaults, stylePrompt, styleTuning, thinkingOn, withThinking, withTuning } from "../lib/styles.js";
import { estimateTokens, formatTokens, styleTokens } from "../lib/tokens.js";
import { mergeRegex, regexFile, stPresetJson } from "../lib/tavern.js";
import { DEFAULT_PRESET_ID } from "../lib/defaultPreset.js";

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
  return (
    <span className="shrink-0 text-[11px] tabular-nums" style={{ opacity: .6 }} data-prompt-tokens={tokens} title={`About ${tokens} tokens sent with every reply`}>
      ~{formatTokens(tokens)}
    </span>
  );
}

const FEATURE_ICONS = { regex: Regex, tracker: ListChecks, hover: MousePointerClick, html: Code, post: ArrowDownToLine, depth: Layers };

/* Small icons beside a prompt's name for what it brings; hovering one says "<it> included". */
function Features({ list }) {
  if (!list.length) return null;
  return (
    <span className="inline-flex items-center gap-1 shrink-0" style={{ opacity: .6 }}>
      {list.map((f) => {
        const Icon = FEATURE_ICONS[f.id];
        return <span key={f.id} role="img" title={`${f.label} included`} aria-label={`${f.label} included`} className="inline-flex"><Icon size={12} /></span>;
      })}
    </span>
  );
}

/* Nova's own mark, in the colour of the row's text, beside the built-in Default */
function NovaGlyph() {
  const url = `url(${import.meta.env?.BASE_URL || "/"}logo.png)`;
  return (
    <span role="img" aria-label="Nova's own prompt" title="Nova's own prompt" className="inline-block shrink-0"
      style={{ width: 15, height: 15, background: "currentColor", WebkitMaskImage: url, maskImage: url, WebkitMaskSize: "contain", maskSize: "contain", WebkitMaskRepeat: "no-repeat", maskRepeat: "no-repeat", WebkitMaskPosition: "center", maskPosition: "center" }} />
  );
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true });
const SCRIPT_KINDS = { regex: "sent", display: "shown", saved: "saved" };

/* The selected prompt's parts and scripts, open, in order, each with its
   switch. Saved straight away through save(item). */
function PresetParts({ c, save }) {
  const blocks = (c.st?.blocks || []).map((b, i) => ({ b, i })).filter((x) => !x.b.marker);
  const scripts = Object.keys(SCRIPT_KINDS)
    .flatMap((k) => (Array.isArray(c[k]) ? c[k] : []).map((r, i) => ({ k, i, r })))
    .sort((a, b) => byName(a.r, b.r));
  if (!blocks.length && !scripts.length) return null;
  const row = (key, label, tag, on, flip, num) => (
    <li key={key} className="flex items-center gap-2 min-h-9">
      {num != null && <span className="text-[10px] tabular-nums text-zinc-600 w-4 shrink-0 text-right">{num}</span>}
      <span className={`text-[13px] truncate min-w-0 flex-1 ${on ? "text-zinc-200" : "text-zinc-500"}`}>{label}</span>
      {tag && <span className="text-[10px] text-zinc-600 shrink-0">{tag}</span>}
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={flip} className="p-1 rounded-full shrink-0"><Toggle on={on} /></button>
    </li>
  );
  const head = (t, n) => <p className="nv-label pt-1 flex justify-between"><span>{t}</span><span className="opacity-60">{n}</span></p>;
  return (
    <div className="px-3.5 pb-1 space-y-0.5" data-preset-parts>
      {blocks.length > 0 && head("Parts", `${blocks.filter((x) => x.b.on).length} of ${blocks.length} on`)}
      <ul>{blocks.map(({ b, i }, n) => row(`b${i}`, b.name, null, !!b.on, () => save({ ...c, st: { ...c.st, blocks: c.st.blocks.map((x, j) => (j === i ? { ...x, on: !x.on } : x)) } }), n + 1))}</ul>
      {scripts.length > 0 && head("Scripts", `${scripts.filter((x) => !x.r.disabled).length} of ${scripts.length} on`)}
      <ul>{scripts.map(({ k, i, r }) => row(`${k}${i}`, r.name, SCRIPT_KINDS[k], !r.disabled, () => save({ ...c, [k]: c[k].map((x, j) => (j === i ? { ...x, disabled: !x.disabled } : x)) })))}</ul>
    </div>
  );
}

/* runs once as it appears: the Prompt tab opening its editor */
function OnShow({ run }) {
  useEffect(() => { run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/* One folded card for the selected prompt, with a switch between its parts
   and scripts, the generation settings it sends, and fine tuning. */
function PresetSettings({ c, save, settings, onChange, styleId, prompt = null, editing = false }) {
  const [open, setOpen] = useState(false);
  const hasParts = !!c && ((c.st?.blocks || []).some((b) => !b.marker) || Object.keys(SCRIPT_KINDS).some((k) => Array.isArray(c[k]) && c[k].length));
  const [tab, setTab] = useState(prompt ? "prompt" : hasParts ? "parts" : "gen");
  /* opening the editor brings up its tab */
  useEffect(() => { if (editing) { setOpen(true); setTab("prompt"); } }, [editing]);
  const tabs = [...(prompt ? [{ id: "prompt", label: "Prompt" }] : []), ...(hasParts ? [{ id: "parts", label: "Toggles" }] : []), { id: "gen", label: "Generation" }];
  const now = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  return (
    /* a drawer hanging off the preset above (indented, a rule down its side, no card), so it never reads as another preset */
    <div className="ml-4 pl-3 border-l border-[var(--nv-line)]">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-1.5 min-h-[44px] -my-1.5 text-xs text-[var(--nv-muted)] hover:text-[var(--nv-ink)] text-left">
        <SlidersHorizontal size={13} strokeWidth={1.6} className="shrink-0" aria-hidden />
        <span>Preset settings</span>
        <ChevronRight size={13} className="shrink-0 nv-chevron" data-angle="90" data-open={open ? "1" : "0"} aria-hidden />
      </button>
      <Disclosure open={open}>
        <div>
          <div className="pt-2 pb-1 space-y-2">
            {tabs.length > 1 && <div className="px-3.5"><Segmented options={tabs} value={now} onChange={setTab} /></div>}
            {/* only while open: the prompt tab opens its editor as it appears */}
            {open && now === "prompt" && <div className="px-3.5">{prompt}</div>}
            {now === "parts" && <PresetParts c={c} save={save} />}
            {now === "gen" && (
              <>
                <GenSettings settings={settings} styleId={styleId} />
                <StyleTuner bare settings={settings} preset={samplerPreset(settings)} onChange={onChange} />
              </>
            )}
          </div>
        </div>
      </Disclosure>
    </div>
  );
}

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
  return (
    <div className={off ? "opacity-40 pointer-events-none" : ""} aria-disabled={off ? true : undefined}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase min-w-0 truncate">
          {field.label}
          {(off || field.hint) && <span className="normal-case tracking-normal text-zinc-600 font-normal"> · {off || field.hint}</span>}
        </span>
        <input
          type="text" inputMode="decimal"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="w-16 px-2 py-0.5 rounded-md bg-[var(--nv-control)] border border-zinc-800 text-xs text-right tabular-nums outline-none focus:border-zinc-600"
          style={{ color: "var(--acc)" }}
        />
      </div>
      <input
        type="range" min={field.min} max={field.max} step={field.step} value={value} aria-label={field.label}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="nv-range"
      />
    </div>
  );
}

/* The fine-tuning switch and values for one style, on the selected model.
   Each model keeps its own values, so the header names the model. The switch and the
   values are apart: the values sit folded away until opened, even while
   tuning is on, so a scroll past them cannot nudge a slider. Every change
   passes closes=false so the in-chat sheet stays open while tuning. */

export function AdvancedSamplersSection({ values = {}, onChange, disabled = false, ignored = null }) {
  const offNote = (k) => (ignored?.has(k) ? ignored.why : "");
  const [open, setOpen] = useState(false);

  const dry_multiplier = values.dry_multiplier ?? 0;
  const dry_base = values.dry_base ?? 1.75;
  const dry_allowed_length = values.dry_allowed_length ?? 2;
  const top_a = values.top_a ?? 0;
  const mirostat_mode = values.mirostat_mode ?? 0;
  const mirostat_tau = values.mirostat_tau ?? 5.0;
  const mirostat_eta = values.mirostat_eta ?? 0.1;
  const cfg_scale = values.cfg_scale ?? 1.0;
  const dynatemp_min = values.dynatemp_min ?? 0;
  const dynatemp_max = values.dynatemp_max ?? 0;
  const dynatemp_exponent = values.dynatemp_exponent ?? 1.0;

  const v = (k) => values[k] ?? DEFAULT_ADVANCED_SAMPLERS[k];
  const group = (title, keys) => (
    <div className="space-y-2 pt-1 border-t border-[var(--nv-edge-ink)]">
      <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">{title}</div>
      {keys.map((k) => (
        <TuneRow key={k} field={ADVANCED_TUNING.find((f) => f.key === k)} value={v(k)} onChange={(x) => onChange({ [k]: x })} />
      ))}
    </div>
  );

  const isActive =
    v("xtc_probability") > 0 || v("typical_p") < 1 || v("tfs") < 1 || v("smoothing_factor") > 0 || v("nsigma") > 0 ||
    dry_multiplier > 0 ||
    top_a > 0 ||
    mirostat_mode > 0 ||
    (cfg_scale != null && cfg_scale > 1.0) ||
    dynatemp_min > 0 ||
    dynatemp_max > 0;

  return (
    <div className="rounded-2xl border border-[var(--nv-line)] bg-[var(--nv-control)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left"
        aria-expanded={open}
      >
        <div className="flex items-center gap-2 min-w-0">
          <ChevronRight
            size={14}
            className="text-zinc-500 shrink-0 nv-chevron" data-angle="90" data-open={open ? "1" : "0"}
          />
          <span className="text-xs font-medium text-zinc-200 truncate">
            Advanced Samplers (DRY, Mirostat, CFG)
          </span>
        </div>
        <span
          className="text-[11px] shrink-0 tabular-nums"
          style={{ color: isActive ? "var(--acc)" : "var(--color-zinc-600)" }}
        >
          {isActive ? "active" : "off"}
        </span>
      </button>

      <Disclosure open={open}>
        <div>
          <div className={`px-3.5 pb-3.5 space-y-3.5 border-t border-[var(--nv-line)] pt-3 ${disabled ? "opacity-40 pointer-events-none" : ""}`}>
            {/* DRY Repetition Penalty */}
            <div className="space-y-2">
              <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                DRY Repetition Penalty
              </div>
              <TuneRow
                field={{ key: "dry_multiplier", label: "DRY Multiplier", min: 0, max: 2, step: 0.01, hint: "0 = off" }}
                value={dry_multiplier}
                onChange={(v) => onChange({ dry_multiplier: v })}
              />
              <TuneRow
                field={{ key: "dry_base", label: "DRY Base", min: 1, max: 3, step: 0.01 }}
                value={dry_base}
                onChange={(v) => onChange({ dry_base: v })}
              />
              <TuneRow
                field={{ key: "dry_allowed_length", label: "DRY Allowed Length", min: 1, max: 10, step: 1, hint: "tokens" }}
                value={dry_allowed_length}
                onChange={(v) => onChange({ dry_allowed_length: v })}
              />
            </div>

            {/* Top-A */}
            <div className="space-y-2 pt-1 border-t border-[var(--nv-edge-ink)]">
              <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                Top-A Sampling
              </div>
              <TuneRow
                field={{ key: "top_a", label: "Top-A", min: 0, max: 1, step: 0.01, hint: "0 = off" }}
                value={top_a}
                onChange={(v) => onChange({ top_a: v })}
              />
            </div>

            {/* Mirostat */}
            <div className="space-y-2 pt-1 border-t border-[var(--nv-edge-ink)]">
              <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                Mirostat
              </div>
              <TuneRow
                field={{ key: "mirostat_mode", label: "Mirostat Mode", min: 0, max: 2, step: 1, hint: "0 = off, 1 = v1, 2 = v2" }}
                value={mirostat_mode}
                onChange={(v) => onChange({ mirostat_mode: v })}
              />
              {mirostat_mode > 0 && (
                <>
                  <TuneRow
                    field={{ key: "mirostat_tau", label: "Target Entropy (Tau)", min: 0, max: 10, step: 0.1 }}
                    value={mirostat_tau}
                    onChange={(v) => onChange({ mirostat_tau: v })}
                  />
                  <TuneRow
                    field={{ key: "mirostat_eta", label: "Learning Rate (Eta)", min: 0, max: 1, step: 0.01 }}
                    value={mirostat_eta}
                    onChange={(v) => onChange({ mirostat_eta: v })}
                  />
                </>
              )}
            </div>

            {/* CFG Scale */}
            <div className="space-y-2 pt-1 border-t border-[var(--nv-edge-ink)]">
              <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                Classifier-Free Guidance
              </div>
              <TuneRow
                field={{ key: "cfg_scale", label: "CFG Scale", min: 1, max: 5, step: 0.1, hint: "1 = off" }}
                off={offNote("cfg_scale")}
                value={cfg_scale}
                onChange={(v) => onChange({ cfg_scale: v })}
              />
            </div>

            {/* Dynamic Temperature */}
            <div className="space-y-2 pt-1 border-t border-[var(--nv-edge-ink)]">
              <div className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
                Dynamic Temperature
              </div>
              <TuneRow
                field={{ key: "dynatemp_min", label: "Dynamic Temp Min", min: 0, max: 2, step: 0.01, hint: "0 = off" }}
                value={dynatemp_min}
                onChange={(v) => onChange({ dynatemp_min: v })}
              />
              <TuneRow
                field={{ key: "dynatemp_max", label: "Dynamic Temp Max", min: 0, max: 2, step: 0.01, hint: "0 = off" }}
                value={dynatemp_max}
                onChange={(v) => onChange({ dynatemp_max: v })}
              />
              <TuneRow
                field={{ key: "dynatemp_exponent", label: "Dynamic Temp Exponent", min: 0.1, max: 5, step: 0.1 }}
                value={dynatemp_exponent}
                onChange={(v) => onChange({ dynatemp_exponent: v })}
              />
            </div>
            {group("XTC", ["xtc_probability", "xtc_threshold"])}
            {group("Typical P and tail free", ["typical_p", "tfs"])}
            {group("Smoothing", ["smoothing_factor", "smoothing_curve"])}
            {group("Top n sigma", ["nsigma"])}
          </div>
        </div>
      </Disclosure>
    </div>
  );
}

export function StyleTuner({ settings, preset, onChange, bare = false }) {
  const tune = styleTuning(settings, preset);
  const ep = endpointFor(settings);
  const { src } = ep;
  /* KoboldCpp reads all but a couple of these: those are greyed out */
  const { info } = useLocalServer(src === "local" ? ep.base : "", ep.key);
  const ignored = info?.kind === "koboldcpp" ? Object.assign(new Set(KOBOLD_IGNORES), { why: "KoboldCpp ignores it" }) : null;
  const [open, setOpen] = useState(bare);
  const model = activeModel(settings);
  const save = (patch) => onChange(withTuning(settings, preset.id, { ...tune, ...patch }), false);
  return (
    <div className={bare ? "" : "rounded-2xl border border-[var(--nv-line)] bg-[var(--nv-control)]"}>
      <div className="flex items-center gap-2 pl-3.5 pr-2 py-2">
        <button
          onClick={() => !bare && setOpen((v) => !v)}
          className="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left"
          aria-expanded={open}
        >
          {!bare && <ChevronRight size={15} className="text-zinc-500 shrink-0 nv-chevron" data-angle="90" data-open={open ? "1" : "0"} />}
          <span className="min-w-0">
            <span className="block text-sm text-zinc-100 truncate">Fine tune {preset.name}</span>
            {model && <span className="block text-[11px] text-zinc-500 truncate">for {model.split("/").pop()}</span>}
          </span>
          <span className="text-[11px] shrink-0" style={{ color: tune.on ? "var(--acc)" : "var(--color-zinc-600)" }}>{tune.on ? "on" : "off"}</span>
        </button>
        <button
          onClick={() => save({ on: !tune.on })}
          role="switch"
          aria-checked={!!tune.on}
          data-on={tune.on ? "1" : undefined}
          aria-label={`Fine tune ${preset.name}`}
          className="p-1.5 rounded-full"
        >
          <Toggle on={!!tune.on} />
        </button>
      </div>
      <Disclosure open={bare ? !!tune.on : open}>
        <div>
          <div className={`px-3.5 pb-3.5 space-y-3 border-t border-[var(--nv-line)] pt-3 ${tune.on ? "" : "opacity-40 pointer-events-none"}`}>
            {STYLE_TUNING.map((f) => (
              <TuneRow key={f.key} field={f.key === "max_tokens" ? { ...f, max: outputLimit(model) } : f} off={ignored?.has(f.key) ? ignored.why : ""} value={tune[f.key]} onChange={(v) => save({ [f.key]: v })} />
            ))}
            <AdvancedSamplersSection values={tune} onChange={(patch) => save(patch)} disabled={!tune.on} ignored={ignored} />
            {src === "openrouter" && (
              <button
                onClick={() => save({ strict: !tune.strict })}
                role="switch"
                aria-checked={!!tune.strict}
                data-on={tune.strict ? "1" : undefined}
                className="w-full flex items-center justify-between gap-3 pt-1 text-left"
              >
                <p className="text-xs text-zinc-200 min-w-0">Only providers that support every value</p>
                <Toggle on={!!tune.strict} />
              </button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => save(styleDefaults(preset, src))}
              className="text-zinc-400 hover:text-zinc-200"
            >
              Reset to defaults
            </Button>
          </div>
        </div>
      </Disclosure>
    </div>
  );
}

const fmt = (v) => String(Math.round(Number(v) * 1000) / 1000);
/* the value at which a sampler does nothing */
const NEUTRAL = { top_p: 1, top_k: 0, min_p: 0, frequency_penalty: 0, presence_penalty: 0, repetition_penalty: 1 };

/* What one style sends on the selected model and service, folded under it,
   whether fine tuning is on or not. It is for feedback only: the values come
   from sentSampler, the function the request itself is built from, so a
   value a service does not take shows as not sent rather than as set. */
export function GenSettings({ settings, styleId }) {
  const { style, ep, sent } = sentSampler({ ...settings, stylePreset: styleId });
  const wanted = style.tuned || { temperature: style.temperature, max_tokens: style.max_tokens };
  const source = style.tuned?.on ? "fine tune" : style.tuned ? "preset" : "style defaults";
  const known = new Set([...STYLE_TUNING.map((f) => f.key), "rep_pen"]);
  const extras = Object.entries(sent).filter(([k]) => !known.has(k));
  const rows = STYLE_TUNING.map((f) => {
    const v = sent[f.key] ?? (f.key === "repetition_penalty" ? sent.rep_pen : undefined);
    if (v != null) return { f, text: f.key === "max_tokens" ? `${fmt(v)} tokens` : fmt(v), sent: true };
    const w = wanted[f.key];
    if (w != null && w !== NEUTRAL[f.key]) return { f, text: fmt(w), sent: false, note: `not sent, ${ep.name} does not take it` };
    return { f, text: w != null ? "off" : "service default", sent: false };
  });
  const summary = [
    sent.temperature != null ? `temp ${fmt(sent.temperature)}` : "",
    sent.top_p != null ? `top P ${fmt(sent.top_p)}` : "",
    sent.max_tokens != null ? `${fmt(sent.max_tokens)} tokens` : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className="px-3.5 pb-2">
      <p className="flex justify-between gap-2 text-[11px] pb-1.5">
        <span className="text-zinc-500 truncate min-w-0">{summary}</span>
        <span className="shrink-0" style={{ color: style.tuned?.on ? "var(--acc)" : "var(--color-zinc-600)" }}>{source}</span>
      </p>
      <div className="space-y-1">
            {rows.map(({ f, text, sent: on, note }) => (
              <div key={f.key} className="flex items-baseline justify-between gap-3 text-[11px]">
                <span className="text-zinc-500 min-w-0 truncate">{f.label}</span>
                <span className="tabular-nums text-right shrink-0" style={{ color: on ? "var(--color-zinc-200)" : "var(--color-zinc-600)" }}>
                  <span className={note ? "line-through" : ""}>{text}</span>
                  {note && <span className="block text-[10px]">{note}</span>}
                </span>
              </div>
            ))}
            {extras.length > 0 && (
              <p className="text-[10px] text-zinc-600 leading-snug pt-0.5">
                Also sent: {extras.map(([k, v]) => `${k} ${typeof v === "number" ? fmt(v) : JSON.stringify(v)}`).join(", ")}
              </p>
            )}
            <p className="text-[10px] text-zinc-600 leading-snug pt-0.5">
              Sent to {ep.name}{activeModel(settings) ? ` for ${activeModel(settings).split("/").pop()}` : ""}.
              {" "}{style.tuned?.on ? "From this style's fine tuning." : style.tuned ? "The preset's own settings; fine tuning is off." : "This style's own settings; fine tuning is off."}
              {thinkingOn(settings) ? " The cap gets extra room while thinking is on." : ""}
            </p>
      </div>
    </div>
  );
}

/* The one reply-style picker, used in Settings and from inside a chat.

   onChange(next, closes) — closes is false for changes that should leave an
   open sheet open, so flipping the thinking switch does not dismiss it. */
export function StyleChips({ settings, onChange }) {
  const ep = endpointFor(settings);
  /* OpenRouter's catalogue says what each model's thinking takes */
  const [, learned] = useState(0);
  useEffect(() => {
    if (ep.src !== "openrouter") return;
    let live = true;
    loadCatalogue().then(() => { if (live) learned((n) => n + 1); }, () => {});
    return () => { live = false; };
  }, [ep.src]);
  return (
    <div className="space-y-2">
      <CustomStyles settings={settings} onChange={onChange} />
      <ThinkingControl settings={settings} onChange={(v) => onChange(withThinking(settings, v), false)} />
    </div>
  );
}

const THINK_LABELS = { off: "Off", auto: "Auto", low: "Low", medium: "Medium", high: "High" };

/* A switch, levels or neither, as the active model takes it (api.js thinkingControl) */
function ThinkingControl({ settings, onChange }) {
  const control = thinkingControl(settings);
  const value = thinkingFor(settings, control);
  if (control.levels.length) {
    const ids = [...(control.off ? ["off"] : []), "auto", ...control.levels];
    return (
      <div className="px-3.5 py-3 rounded-2xl border border-[var(--nv-line)] bg-[var(--nv-control)] space-y-2.5">
        <span className="block text-sm text-zinc-100">Model thinking</span>
        <Segmented
          options={ids.map((id) => ({ id, label: THINK_LABELS[id] }))}
          value={value === true ? "auto" : value || "off"}
          onChange={(id) => onChange(id === "auto" ? true : id === "off" ? false : id)}
        />
      </div>
    );
  }
  const fixed = control.fixed;
  const think = fixed ? !control.off : !!value;
  return (
    <button
      onClick={() => onChange(!think)}
      role="switch"
      aria-checked={think}
      aria-disabled={fixed ? true : undefined}
      disabled={!!fixed}
      data-on={think ? "1" : undefined}
      className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl border border-[var(--nv-line)] bg-[var(--nv-control)] hover:border-zinc-700 text-left ${fixed ? "opacity-40" : ""}`}
    >
      <span className="min-w-0">
        <span className="block text-sm text-zinc-100">Model thinking</span>
        {fixed && <span className="block text-[11px] text-zinc-500">{fixed}</span>}
      </span>
      <Toggle on={think} />
    </button>
  );
}

/* The list behind Custom: pick a prompt, add one by pasting text or loading
   a .txt or .json file, edit or delete it. Everything is saved into
   settings, on the device. */
export function CustomStyles({ settings, onChange }) {
  const list = customStyleList(settings);
  const selected = list.find((x) => x.id === settings.customStyleId) || list[0];
  const isCustom = activePreset(settings).custom;
  const none = STYLE_PRESETS.find((p) => !p.custom);
  const noneOn = activePreset(settings).id === none.id;
  const usable = activeCustomStyle(settings);
  /* the editor: null when closed, otherwise the draft being written */
  const [draft, setDraft] = useState(null);
  const [err, setErr] = useState("");
  const fileRef = useRef(null);

  const saved = Array.isArray(settings.customStyles) ? settings.customStyles : [];
  const newId = () => `imp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  const open = (d) => { setErr(""); setDraft(d); };
  /* picking another prompt closes the one being edited, unsaved changes and all */
  const leave = (id) => { if (draft?.id && draft.id !== id) { setErr(""); setDraft(null); } };

  /* Upserts each item by id; the last one becomes the selected prompt. */
  const commit = (items) => {
    let next = [...saved];
    for (const it of items) {
      const i = next.findIndex((x) => x.id === it.id);
      if (i >= 0) next[i] = it;
      else next.push(it);
    }
    onChange({ ...settings, stylePreset: "custom", customStyles: next, customStyleId: items[items.length - 1].id }, false);
    setDraft(null);
    setErr("");
  };

  /* The box holds the raw text (a SillyTavern preset as its JSON) and is read again on save. */
  const save = () => {
    try {
      const fallback = draft.name.trim() || "Imported prompt";
      const parsed = parseStyleImport(draft.text, fallback);
      if (parsed.length > 1 && !draft.id) {
        commit(parsed.map((x) => ({ ...x, id: newId(), importedAt: Date.now() })));
        return;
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
    } catch (e) {
      setErr(e.message || String(e));
    }
  };

  /* A file goes through the same reader as pasted text. One prompt lands in
     the editor to be checked before saving; several are saved straight away.
     A file of generation settings alone, loaded while a prompt is open,
     gives that prompt its settings and leaves the text as it is. */
  const loadFile = async (file) => {
    try {
      const raw = await file.text();
      /* a preset's regex file: its scripts join the open prompt, or the selected one */
      const scripts = regexFile(raw);
      if (scripts) {
        const withScripts = (s) => ({ ...s, regex: mergeRegex(s.regex, scripts.regex), display: mergeRegex(s.display, scripts.display), saved: mergeRegex(s.saved, scripts.saved) });
        if (draft) { setErr(""); setDraft(withScripts); }
        else if (selected) commit([withScripts(selected)]);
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
      setDraft((d) => (!x.text && !x.st
        /* settings only: the open prompt takes them, its text stays */
        ? { ...d, sampler: x.sampler, temperature: x.temperature, maxTokens: x.maxTokens }
        /* a new prompt: the file's raw text replaces the old one and its parts; the open prompt's settings stay */
        : { id: d?.id, name: x.name, text: raw.replace(/^﻿/, "").trim(), sampler: d?.sampler, temperature: d?.temperature, maxTokens: d?.maxTokens }));
    } catch (e) {
      setErr(`${file.name}: ${e.message || e}`);
    }
  };

  const remove = (id) => {
    const next = saved.filter((x) => x.id !== id);
    const s2 = { ...settings, customStyles: next };
    if (!customStyleList(s2).some((x) => x.id === s2.customStyleId)) s2.customStyleId = s2.customStyles?.[0]?.id || "";
    onChange(s2, false);
  };

  /* The editor, opened right under the prompt being edited (or at the end
     for a new one), and tall enough to read a whole prompt in. */
  const editor = () => (
    <div className="nv-fade p-3.5 rounded-2xl border border-[var(--nv-line)] bg-[var(--nv-control)] space-y-3">
      <Field label="Name">
        <TextInput
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="Name this prompt"
        />
      </Field>
      <Field label="Prompt">
        <TextArea
          rows={16}
          value={draft.text}
          spellCheck={false}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          placeholder={"Paste the prompt as plain text, or paste JSON.\n{{char}} and {{user}} are filled in."}
        />
      </Field>
      {draft.post != null && !draft.st && (
        <Field label="After the chat">
          <TextArea
            rows={6}
            value={draft.post}
            onChange={(e) => setDraft({ ...draft, post: e.target.value })}
            placeholder="Sent after the newest message, the last thing the model reads."
          />
        </Field>
      )}
      {err && <p className="text-[11px] text-zinc-100 leading-snug">{err}</p>}
      <div className="flex items-center gap-2">
        <Button icon={Upload} onClick={() => fileRef.current?.click()}>
          Load file
        </Button>
        <div className="flex-1" />
        <Button variant="ghost" onClick={() => { setDraft(null); setErr(""); }} className="text-zinc-400 hover:text-zinc-100">
          Cancel
        </Button>
        <AccBtn onClick={save} disabled={!draft.text.trim()}>Save</AccBtn>
      </div>
    </div>
  );

  return (
    <div className="space-y-2">
      {!usable && (
        <p className="text-[11px] leading-snug px-1" style={{ color: "var(--nv-ink)" }}>
          {selected?.name || "This prompt"} is empty; replies use {STYLE_PRESETS.find((p) => p.id === DEFAULT_STYLE).name} for now.
        </p>
      )}

      <PickRow
        compact
        on={noneOn}
        glow
        onPick={() => { leave(null); onChange({ ...settings, stylePreset: none.id }, false); }}
        leading={<span className="w-2 h-2 rounded-full shrink-0" style={{ background: "var(--acc)", opacity: noneOn ? 1 : 0.35 }} />}
        title={<><span className="min-w-0 truncate">{none.name}</span><span className="flex-1" />{savedTuning(settings, none.id)?.on && <span className="text-[10px] shrink-0">tuned</span>}</>}
      />
      {noneOn && <PresetSettings settings={settings} onChange={onChange} styleId={none.id} />}

      <MotionList className="space-y-2">{list.map((c) => {
        const on = isCustom && selected?.id === c.id;
        const empty = !c.text?.trim() && !c.st;
        const features = presetFeatures(c);
        const builtIn = c.id === DEFAULT_PRESET_ID;
        const edit = () => open({ id: c.id, name: c.name, text: c.st ? stPresetJson(c) : c.text || "", sampler: c.sampler, temperature: c.temperature, maxTokens: c.maxTokens, post: c.post, inject: c.inject, regex: c.regex, display: c.display, saved: c.saved, layout: c.layout, modes: c.modes, formats: c.formats, st: c.st });
        const editing = draft?.id === c.id;
        return (
          <React.Fragment key={c.id}>
          <PickRow
            on={on}
            glow={builtIn}
            className="shadow-[inset_3px_0_0_var(--acc)]"
            onPick={() => {
              leave(c.id);
              if (empty) { onChange({ ...settings, customStyleId: c.id }, false); open({ id: c.id, name: c.name, text: "" }); }
              else onChange({ ...(c.thinking && !thinkingOn(settings) ? withThinking(settings, true) : settings), stylePreset: "custom", customStyleId: c.id }, false);
            }}
            title={<>
              {builtIn && <NovaGlyph />}
              <span className="min-w-0 truncate">{c.name}</span>
              {!builtIn && <Features list={features} />}
              <span className="flex-1" />
              <PromptSize tokens={sizeOf(c)} />
            </>}
            onRemove={builtIn ? undefined : () => remove(c.id)}
            removeLabel={c.name}
          >
            {on && !builtIn && features.length > 0 && <span className="block text-[10px] mt-0.5" style={{ opacity: .75 }}>{features.map((f) => f.label).join(", ")} included</span>}
          </PickRow>
          {on && usable && (
            <PresetSettings c={c} save={(item) => commit([item])} settings={settings} onChange={onChange} styleId="custom" editing={editing}
              prompt={builtIn ? null : editing ? editor() : <OnShow run={edit} />} />
          )}
          {editing && !(on && usable) && editor()}
          </React.Fragment>
        );
      })}</MotionList>

      <input
        ref={fileRef}
        type="file"
        accept=".json,.txt,.md,application/json,text/plain,text/markdown"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) loadFile(f); }}
      />

      {draft && !draft.id ? (
        editor()
      ) : (
        <div className="flex items-center gap-2">
          <Button icon={Plus} onClick={() => open({ name: "", text: "" })} className="flex-1">
            Paste a prompt
          </Button>
          <Button icon={Upload} onClick={() => fileRef.current?.click()} className="flex-1">
            Import file
          </Button>
        </div>
      )}
    </div>
  );
}
