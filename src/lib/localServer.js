/* ---------- a server on your own machine ----------

   What a local server has loaded, read the way SillyTavern reads KoboldCpp
   when it connects: the model (/v1/models), KoboldCpp's version and what it
   can do (/api/extra/version), and the context it was started with
   (/api/extra/true_max_context_length), or llama.cpp's (/props), and the
   sampler it was started with. Kept per
   address and asked again once it is stale, so the history window, the
   model row and the reply's progress all read the same numbers.

   After each reply the server's own timings (KoboldCpp's /api/extra/perf, or
   the ones on a chat completion's last frame) are kept too: how fast it read
   the prompt is what the next "Reading prompt" estimate uses. */

import { strataName } from "./bridgeFind.js";
import { LOCAL_PRESETS } from "./providers.js";
import { providerFetch } from "./providerTransport.js";

const STALE_MS = 30000;
const cache = new Map();
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());

/* an address typed without http:// would be fetched as a page of Nova's own */
export const rootOf = (base) => String(base || "").trim().replace(/^(?!$|[a-z][a-z\d+.-]*:\/\/)/i, "http://").replace(/\/+$/, "").replace(/\/v1$/, "");
export const localServerOf = (base) => cache.get(rootOf(base))?.info || null;
/* what a server that does not say its name is, by the port its program uses */
const byPort = (base, name = "") => {
  const port = (u) => { try { return new URL(rootOf(u)).port; } catch { return ""; } };
  const fits = LOCAL_PRESETS.filter((p) => port(p.base) === port(base));
  return (fits.find((p) => p.name === name) || fits[0])?.name || "";
};
/* The name of a server on your own machine: the one it was given by hand, or
   what it is. An entry still called after one program may point at another. */
export function localName(p) {
  const info = localServerOf(p?.base);
  if (p?.name && !["Your server", "Local server"].includes(p.name) && !LOCAL_PRESETS.some((x) => x.name === p.name)) return p.name;
  if (info?.online) return { koboldcpp: "KoboldCpp", "llama.cpp": "llama.cpp", strata: "Strata", polystrata: "PolyStrata", ollama: "Ollama", lmstudio: "LM Studio" }[info.kind] || info.server;
  return byPort(p?.base, p?.name) || "Local server";
}
/* servers that say how far through the prompt they are when asked (return_progress) */
export const tellsProgress = (base) => ["llama.cpp", "strata", "polystrata"].includes(localServerOf(base)?.kind);
export const subscribeLocal = (f) => { listeners.add(f); return () => listeners.delete(f); };

async function getJson(url, key, ms = 4000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await providerFetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: ctl.signal });
    return res.ok ? await res.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

/* the loaded file's name without its folder, "koboldcpp/" or ".gguf" */
export const cleanModelName = (raw) => String(raw || "").split(/[\\/]/).pop().replace(/\.gguf$/i, "").trim();

export async function fetchLocalServer(base, key = "", { fresh = false } = {}) {
  const root = rootOf(base);
  if (!root) return null;
  const hit = cache.get(root);
  if (!fresh && hit?.info && Date.now() - hit.at < STALE_MS) return hit.info;
  if (!fresh && hit?.pending) return hit.pending;
  const pending = (async () => {
    const [models, version, ctx, props, story, health] = await Promise.all([
      getJson(`${root}/v1/models`, key),
      getJson(`${root}/api/extra/version`, key),
      getJson(`${root}/api/extra/true_max_context_length`, key),
      getJson(`${root}/props`, key),
      getJson(`${root}/api/extra/preloadstory`, key),
      getJson(`${root}/health`, key),
    ]);
    const kobold = version?.result === "KoboldCpp";
    const strata = health?.service === "strata" && await strataName(root);
    const m0 = models?.data?.[0];
    const portName = byPort(root);
    const kind = kobold ? "koboldcpp"
      : strata ? strata.toLowerCase()
      : props ? "llama.cpp"
      : portName === "Ollama" ? "ollama"
      : portName === "LM Studio" ? "lmstudio"
      : "server";
    const modelCtx = Number(m0?.context_length || m0?.max_model_len || m0?.max_context_length || m0?.meta?.n_ctx || health?.max_context) || null;
    const info = {
      online: !!(models || version || props || health),
      kind,
      server: kobold ? `KoboldCpp ${version.version || ""}`.trim()
        : strata ? strata
        : props ? "llama.cpp"
        : ["Ollama", "LM Studio"].includes(portName) ? portName
        : "Local server",
      model: cleanModelName(m0?.id || m0?.name || health?.model || props?.model_alias || ""),
      ctx: Number(ctx?.value) || Number(props?.default_generation_settings?.n_ctx) || modelCtx || null,
      vision: kobold ? !!version.vision : strata ? !!health.images : null,
      /* false: it ignores the thinking switch in chat completions */
      jinja: kobold ? version.jinja ?? null : null,
      template: templateFromChat(props?.chat_template),
      /* the generation settings the server gives, under its own names:
         KoboldCpp's come with the save file it was started with
         (--preloadstory), since it never tells anyone its --gendefaults */
      sampler: (kobold ? story?.savedsettings : props?.default_generation_settings) || null,
      perf: hit?.info?.perf || null,
    };
    /* stopped, or another model: nothing it had read is kept */
    if (!info.online || (hit?.info && hit.info.model !== info.model)) reads.delete(root);
    cache.set(root, { info, at: Date.now() });
    notify();
    return info;
  })();
  cache.set(root, { ...(hit || {}), pending });
  return pending;
}

/* What each server read last, and how fast: it keeps a chat it has read, so a
   prompt that starts the same costs only what is new. `ppSpeed` comes from a
   read long enough to measure.
   shortcut: two prompts a server, as many as KoboldCpp's --smartcache 1 and
   PolyStrata keep; ask the server once one can say what it still holds. */
const reads = new Map();
const shared = (a, b) => {
  const end = Math.min(a.length, b.length);
  let n = 0;
  while (n < end && a.charCodeAt(n) === b.charCodeAt(n)) n++;
  return n;
};
export function planRead(base, text, tokens) {
  const root = rootOf(base);
  const known = reads.get(root);
  const kept = Math.max(0, ...(known?.prompts || []).map((p) => shared(p, text)));
  return {
    readTokens: text.length ? Math.max(1, Math.round(tokens * (1 - kept / text.length))) : tokens,
    ppSpeed: known?.ppSpeed || 0,
    /* the prompt went in, and `reply` was written after it */
    done: (reply = "") => {
      const now = text + reply;
      const others = (reads.get(root)?.prompts || []).filter((p) => shared(p, now) < p.length / 2);
      reads.set(root, { ...reads.get(root), prompts: [now, ...others].slice(0, 2) });
    },
    timed: (ppSpeed, n) => {
      const was = reads.get(root);
      if (ppSpeed > 0 && n >= Math.min(200, was?.timedOn || 50)) reads.set(root, { ...was, ppSpeed, timedOn: n });
    },
  };
}

/* KoboldCpp's own timings for the reply that just finished */
export async function fetchLocalPerf(base, key = "") {
  const root = rootOf(base);
  const p = await getJson(`${root}/api/extra/perf`, key);
  if (!p) return null;
  const perf = {
    promptTokens: Number(p.last_input_count) || 0,
    tokens: Number(p.last_token_count) || 0,
    ppSpeed: Number(p.last_process_speed) || 0,
    speed: Number(p.last_eval_speed) || 0,
  };
  const hit = cache.get(root);
  if (hit?.info) { hit.info = { ...hit.info, perf }; notify(); }
  return perf;
}

/* How many tokens KoboldCpp counts in `text`; null where it cannot say. */
export async function countLocalTokens(base, key, text) {
  try {
    const res = await fetch(`${rootOf(base)}/api/extra/tokencount`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ prompt: text }),
    });
    const j = res.ok ? await res.json() : null;
    return Number(j?.value) || null;
  } catch { return null; }
}

/* The instruct template whose markers the model's own chat template uses, or
   null. `[gMASK]` and not `<|user|>` for GLM: Phi and Zephyr have that one too. */
export function templateFromChat(chat) {
  const c = typeof chat === "string" ? chat : "";
  if (c.includes("<|turn>")) return "Gemma 4";
  if (c.includes("<start_of_turn>")) return "Gemma";
  if (c.includes("<|start_header_id|>")) return "Llama 3";
  if (c.includes("[SYSTEM_PROMPT]")) return "Mistral V7";
  if (c.includes("<|im_start|>")) return c.includes("enable_thinking") ? "Qwen" : "ChatML";
  return c.includes("[gMASK]") ? "GLM-4" : null;
}

/* the instruct template a loaded model's name points to, as SillyTavern's
   "derive template from model" does it */
export function templateForModel(name) {
  const n = String(name || "").toLowerCase();
  if (/muse|glimmer|glummer/.test(n)) return "Muse";
  if (/gemma-?4|(^|[^a-z\d])g4-/.test(n)) return "Gemma 4";
  if (/gemma/.test(n)) return "Gemma";
  if (/glm-?4/.test(n)) return "GLM-4";
  if (/(?<!deep)hermes/.test(n)) return "ChatML"; // before Llama: Hermes-3-Llama-3.1 speaks ChatML
  if (/llama-?3|l3[.-]|stheno|lunaris/.test(n)) return "Llama 3";
  if (/mistral|magistral|rocinante|cydonia/.test(n)) return "Mistral V7";
  if (/qwen-?(3\.[5-9]|[4-9])/.test(n)) return "Qwen";
  if (/qwen|chatml|mag-?mell/.test(n)) return "ChatML";
  return null;
}

export function _resetLocalServers() { cache.clear(); reads.clear(); }
