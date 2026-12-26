/* ---------- a server on your own machine ----------

   What a local server has loaded, read the way SillyTavern reads KoboldCpp
   when it connects: the model (/v1/models), KoboldCpp's version and what it
   can do (/api/extra/version), and the context it was started with
   (/api/extra/true_max_context_length), or llama.cpp's (/props), and the
   sampler it was started with. Kept per
   address and asked again once it is stale, so the history window, the
   model row and the reply's progress all read the same numbers.

   After each reply the server's own timings (/api/extra/perf) are kept too:
   how fast it read the prompt is what the next "Reading prompt" estimate
   uses. */

import { LOCAL_PRESETS } from "./providers.js";

const STALE_MS = 30000;
const cache = new Map();
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());

/* an address typed without http:// would be fetched as a page of Nova's own */
export const rootOf = (base) => String(base || "").trim().replace(/^(?!$|[a-z][a-z\d+.-]*:\/\/)/i, "http://").replace(/\/+$/, "").replace(/\/v1$/, "");
export const localServerOf = (base) => cache.get(rootOf(base))?.info || null;
/* what a server that does not say its name is, by the port its program uses */
const byPort = (base) => {
  const port = (u) => { try { return new URL(rootOf(u)).port; } catch { return ""; } };
  return LOCAL_PRESETS.find((p) => port(p.base) === port(base))?.name || "";
};
/* The name of a server on your own machine: the one it was given by hand, or
   what it is. An entry still called after one program may point at another. */
export function localName(p) {
  const info = localServerOf(p?.base);
  if (p?.name && p.name !== "Your server" && !LOCAL_PRESETS.some((x) => x.name === p.name)) return p.name;
  if (info?.online) return { koboldcpp: "KoboldCpp", "llama.cpp": "llama.cpp" }[info.kind] || info.server;
  return byPort(p?.base) || "Local server";
}
export const subscribeLocal = (f) => { listeners.add(f); return () => listeners.delete(f); };

async function getJson(url, key, ms = 4000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: ctl.signal });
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
    const [models, version, ctx, props, story] = await Promise.all([
      getJson(`${root}/v1/models`, key),
      getJson(`${root}/api/extra/version`, key),
      getJson(`${root}/api/extra/true_max_context_length`, key),
      getJson(`${root}/props`, key),
      getJson(`${root}/api/extra/preloadstory`, key),
    ]);
    const kobold = version?.result === "KoboldCpp";
    const info = {
      online: !!(models || version || props),
      kind: kobold ? "koboldcpp" : props ? "llama.cpp" : "server",
      server: kobold ? `KoboldCpp ${version.version || ""}`.trim() : props ? "llama.cpp" : ["Ollama", "LM Studio"].find((n) => n === byPort(root)) || "Local server",
      model: cleanModelName(models?.data?.[0]?.id || models?.data?.[0]?.name || props?.model_alias || ""),
      ctx: Number(ctx?.value) || Number(props?.default_generation_settings?.n_ctx) || null,
      vision: kobold ? !!version.vision : null,
      /* false: it ignores the thinking switch in chat completions */
      jinja: kobold ? version.jinja ?? null : null,
      template: templateFromChat(props?.chat_template),
      /* the generation settings the server gives, under its own names:
         KoboldCpp's come with the save file it was started with
         (--preloadstory), since it never tells anyone its --gendefaults */
      sampler: (kobold ? story?.savedsettings : props?.default_generation_settings) || null,
      perf: hit?.info?.perf || null,
    };
    cache.set(root, { info, at: Date.now() });
    notify();
    return info;
  })();
  cache.set(root, { ...(hit || {}), pending });
  return pending;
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

export function _resetLocalServers() { cache.clear(); }
