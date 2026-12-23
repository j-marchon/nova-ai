/* ---------- a server on your own machine ----------

   What a local server has loaded, read the way SillyTavern reads KoboldCpp
   when it connects: the model (/v1/models), KoboldCpp's version and what it
   can do (/api/extra/version), and the context it was started with
   (/api/extra/true_max_context_length), or llama.cpp's (/props). Kept per
   address and asked again once it is stale, so the history window, the
   model row and the reply's progress all read the same numbers.

   After each reply the server's own timings (/api/extra/perf) are kept too:
   how fast it read the prompt is what the next "Reading prompt" estimate
   uses. */

const STALE_MS = 30000;
const cache = new Map();
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());

export const rootOf = (base) => String(base || "").trim().replace(/\/+$/, "").replace(/\/v1$/, "");
export const localServerOf = (base) => cache.get(rootOf(base))?.info || null;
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
    const [models, version, ctx, props] = await Promise.all([
      getJson(`${root}/v1/models`, key),
      getJson(`${root}/api/extra/version`, key),
      getJson(`${root}/api/extra/true_max_context_length`, key),
      getJson(`${root}/props`, key),
    ]);
    const kobold = version?.result === "KoboldCpp";
    const info = {
      online: !!(models || version || props),
      kind: kobold ? "koboldcpp" : props ? "llama.cpp" : "server",
      server: kobold ? `KoboldCpp ${version.version || ""}`.trim() : props ? "llama.cpp" : "Local server",
      model: cleanModelName(models?.data?.[0]?.id || models?.data?.[0]?.name || props?.model_alias || ""),
      ctx: Number(ctx?.value) || Number(props?.default_generation_settings?.n_ctx) || null,
      vision: kobold ? !!version.vision : null,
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

/* the instruct template a loaded model's name points to, as SillyTavern's
   "derive template from model" does it */
export function templateForModel(name) {
  const n = String(name || "").toLowerCase();
  if (/muse|glimmer|glummer/.test(n)) return "Muse";
  if (/gemma-?4/.test(n)) return "Gemma 4";
  if (/gemma/.test(n)) return "Gemma";
  if (/llama-?3|l3[.-]|stheno|lunaris/.test(n)) return "Llama 3";
  if (/mistral|rocinante|cydonia/.test(n)) return "Mistral V7";
  if (/qwen-?(3\.[5-9]|[4-9])/.test(n)) return "Qwen";
  if (/qwen|chatml|hermes|mag-?mell/.test(n)) return "ChatML";
  return null;
}

export function _resetLocalServers() { cache.clear(); }
