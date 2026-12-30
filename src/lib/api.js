import { createMeter, serverFrame } from "./streamMeter.js";
import { providerFetch, abortError, NULL_BODY, nativePlugins, nativeStream, checkProviderUrl, localHost, ProviderAddressError } from "./providerTransport.js";
import { NON_CHAT } from "./models.js";
import { ModelJsonError, parseModelJson, repairJsonRequest } from "./json.js";
import { PROVIDERS, activeProvider, bridgeTrusted, isLocalProvider, presetOf } from "./providers.js";
import { findBridgeOnce, pageHost } from "./bridgeFind.js";
import { STYLE_TUNING, genParams, lightSampler, thinkingValue, writesNotes } from "./styles.js";
import { LOCAL_THINKING_ROOM, makeThinkFilter, thinkDirective } from "./thinking.js";
import { activityModelLabel, startActivity } from "./activity.js";
import { PLACEHOLDER, postProcess, PROMPT_PROCESSING } from "./stPrompt.js";
import { INSTRUCT_TEMPLATES, canThink, renderInstruct, templateOf } from "./instruct.js";
import { countLocalTokens, fetchLocalPerf, fetchLocalServer, localServerOf, planRead, tellsProgress, templateForModel } from "./localServer.js";
import { candidateKey, clearCooling, coolingUntil, isExhausted, isRefusal, markExhausted, noteLimit, openFallbackCard, serviceKey, tally } from "./fallback.js";
import { NOTES_TOKENS } from "./defaultPreset.js";
import { showToast } from "./toast.js";
import { uid } from "./util.js";
import { msgTokens } from "./window.js";

/* A supplied handle belongs to its caller, which may still need to save the result. */
export async function withRequestActivity({ activity, signal, ...meta }, request) {
  const borrowed = typeof activity?.progress === "function";
  const handle = borrowed ? activity : startActivity({ kind: "Model request", ...meta, ...activity });
  const controller = signal && signal !== handle.signal ? new AbortController() : null;
  const abort = () => controller.abort();
  if (controller) {
    signal.addEventListener("abort", abort, { once: true });
    handle.signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted || handle.signal.aborted) abort();
  }
  const merged = controller?.signal || handle.signal;
  try {
    if (merged.aborted) throw abortError();
    const result = await request(handle, merged);
    if (merged.aborted) throw abortError();
    if (!borrowed) handle.done();
    return result;
  } catch (err) {
    const error = merged.aborted ? abortError() : err;
    if (!borrowed) handle.fail(error);
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
    handle.signal.removeEventListener("abort", abort);
  }
}

/* What the local server has loaded, asked before a prompt is built: its model
   picks the format, its context the history window. */
export const readLocalServer = (settings) => { const ep = endpointFor(settings); return fetchLocalServer(ep.base, ep.key); };

function modelActivityRequest(opts, request, maxTokens, model = activeModel(opts.settings)) {
  return withRequestActivity({ activity: opts.activity, signal: opts.signal, model: activityModelLabel(opts.settings, model) }, (handle, signal) => {
    let chars = 0;
    let phase;
    const setPhase = (text) => { if (phase !== text) { phase = text; handle.phase(text); } };
    const expected = opts.expectedTokens > 0 ? opts.expectedTokens : maxTokens * 0.6;
    const writing = (value) => {
      if (!value) return;
      wrote = true;
      chars = typeof value === "number" ? value : chars + value.length;
      setPhase("Writing");
      handle.progress(Math.min(95, chars / 3.5 / expected * 100));
    };
    /* once anything of the reply has arrived, it is this service's reply */
    let started = false;
    let wrote = false;
    const once = async (settings) => { if (endpointFor(settings).protocol === "text") await readLocalServer(settings); return request({
      ...opts, settings, signal,
      onToken: (text) => { if (text) started = true; writing(text); opts.onToken?.(text); },
      onProgress: (value) => { if (value) started = true; writing(value); opts.onProgress?.(value); },
      onReasoning: (text) => { if (text) { started = true; setPhase("Thinking"); } opts.onReasoning?.(text); },
      /* what Nova Bridge says it is waiting on ("Waiting for a free Gemini slot") */
      onStatus: (text) => { if (text) setPhase(text); opts.onStatus?.(text); },
      /* a local server's stage, while nothing has been written yet */
      onStats: (st) => { if (st.stage === "sending") setPhase("Sending"); if (st.stage === "reading") setPhase("Reading prompt"); opts.onStats?.(st); },
    }); };
    /* only the chat model has a fallback; the card writer's own model is counted */
    if (model !== activeModel(opts.settings)) return counted(opts.settings, model, once);
    return withFallback(opts.settings, once, { started: () => started, wrote: () => wrote, signal, onSwitch: (c) => handle.phase?.(`Trying ${c.provider}`) });
  });
}

/* ---------- auto fallback ----------

   The user's list (fallback.js) minus the model in use, in order or shuffled. */
const BRIDGE_SERVICE_NAMES = { antigravity: "Antigravity", hoplite: "Hoplite", zed: "Zed", opencode: "OpenCode", kilo: "Kilo", claude: "Claude", openai: "ChatGPT", "gemini-web": "Gemini app" };

export function fallbackCandidates(settings, here = null) {
  const out = [];
  for (const e of settings?.fallbackList || []) {
    const p = (settings.providers || []).find((x) => x.id === e.providerId);
    if (!p || !e.model || (here && candidateKey(e) === candidateKey(here))) continue;
    const bridge = p.preset === "nova-bridge";
    out.push({ providerId: p.id, model: e.model, name: e.model.split("/").pop(), provider: bridge ? BRIDGE_SERVICE_NAMES[e.model.split("/")[0]] || "Subscriptions" : p.name || presetOf(p.preset).name, bridge });
  }
  if (settings?.fallbackMode === "random") for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/* the settings a request uses to ask `c` instead: nothing is saved */
export const settingsFor = (settings, c) => ({
  ...settings,
  activeProvider: c.providerId,
  providers: (settings.providers || []).map((p) => (p.id === c.providerId ? { ...p, model: c.model } : p)),
});

const countKey = (settings, model) => serviceKey(providerOf(settings), model);

async function counted(settings, model, once) {
  try {
    const r = await once(settings);
    tally(countKey(settings, model), r);
    return r;
  } catch (e) {
    if (isExhausted(e)) noteLimit(countKey(settings, model), e.message);
    throw e;
  }
}

/* one notice per switch, not one per reply */
let lastNotice = { key: "", at: 0 };
const WHY = { "ran out": "ran out", refused: "refused to answer", empty: "sent nothing" };
function noticeSwitch(from, to, why) {
  const key = `${from.provider}>${candidateKey(to)}>${why}`;
  if (lastNotice.key === key && Date.now() - lastNotice.at < COOLDOWN_NOTICE_MS) return;
  lastNotice = { key, at: Date.now() };
  showToast(`${from.provider} ${WHY[why]}. Using ${to.name} on ${to.provider}.`, { action: { label: "Fallback", run: openFallbackCard }, ms: 9000 });
}
const COOLDOWN_NOTICE_MS = 5 * 60 * 1000;

async function withFallback(settings, once, { started, wrote, signal, onSwitch }) {
  const model = activeModel(settings);
  const bridged = providerOf(settings).preset === "nova-bridge";
  const here = { providerId: providerOf(settings).id, model, provider: bridged ? BRIDGE_SERVICE_NAMES[model.split("/")[0]] || "Subscriptions" : endpointFor(settings).name };
  const on = settings?.serviceFallback !== false;
  const tried = new Set();
  let at = here;
  let current = settings;
  const next = () => (on ? fallbackCandidates(settings, here).find((c) => !tried.has(candidateKey(c)) && !coolingUntil(candidateKey(c))) : undefined);
  /* the service asked for ran out a moment ago: go straight to the next */
  if (on && coolingUntil(candidateKey(here))) {
    const c = next();
    if (c) {
      noticeSwitch(here, c, "ran out");
      at = c;
      current = settingsFor(settings, c);
    }
  }
  for (;;) {
    tried.add(candidateKey(at));
    let why, failure;
    try {
      const r = await once(current);
      /* nothing came back: a refusal by the model's own filter, or an empty reply */
      if (!on || wrote() || r?.text) {
        tally(countKey(current, at.model), r);
        clearCooling(candidateKey(at));
        return r;
      }
      why = r?.finishReason === "content_filter" ? "refused" : "empty";
      const c = next();
      if (!c) return r;
      failure = c;
    } catch (e) {
      why = isExhausted(e) ? "ran out" : isRefusal(e) ? "refused" : null;
      if (!why) throw e;
      if (why === "ran out") {
        noteLimit(countKey(current, at.model), e.message);
        markExhausted(candidateKey(at), e.retryAfter);
      }
      if (!on || started() || wrote() || signal?.aborted) throw e;
      failure = next();
      if (!failure) throw e;
    }
    noticeSwitch(at, failure, why);
    onSwitch?.(failure);
    at = failure;
    current = settingsFor(settings, failure);
  }
}

/* ---------- where replies come from ----------

   The saved provider marked active in settings (see lib/providers.js).
   Everything that has to know which one is in play asks here rather than
   reading the fields.

   `src` is the provider's preset id ("openrouter", "google", "groq", …),
   except that a custom provider is "local" when it is someone's own machine
   and "custom" otherwise. OpenRouter's routing extras, Google's thinking
   switch and the local server's sampler names all key off it. */

export const GOOGLE_BASE = "https://generativelanguage.googleapis.com/v1beta";

/* Google's alias for its newest Flash, so a fresh setup answers without
   anyone having to know this month's version number. */
export const DEFAULT_GOOGLE_MODEL = "gemini-flash-latest";

/* No provider saved at all reads as an OpenRouter with no key, so every
   caller gets the same "add a key" path. */
const NO_PROVIDER = { id: "", preset: "openrouter", name: "OpenRouter", base: "https://openrouter.ai/api/v1", protocol: "openai", key: "", model: "" };

export function providerOf(settings) {
  return activeProvider(settings) || NO_PROVIDER;
}

/* An address typed without its scheme: a server at home speaks http, a service https. */
function baseOf(p) {
  const base = String(p.base || presetOf(p.preset).base || "").trim().replace(/\/+$/, "");
  if (!base || /^[a-z][a-z\d+.-]*:\/\//i.test(base)) return base;
  let host = "";
  try { host = new URL(`http://${base}`).hostname; } catch {}
  return `${localHost(host) ? "http" : "https"}://${base}`;
}
const isLocalBase = (p) => isLocalProvider({ ...p, base: baseOf(p) });

export function sourceOf(settings) {
  const p = providerOf(settings);
  if (p.preset === "custom") return isLocalBase(p) ? "local" : "custom";
  /* nova-bridge is a named local preset, not a generic custom server.
     It speaks plain OpenAI format -- no KoboldCpp/DRY params -- so it
     falls through to the standard "other provider" path in streamChat. */
  if (p.preset === "nova-bridge") return "nova-bridge";
  return p.preset;
}

export function activeModel(settings) {
  const p = providerOf(settings);
  return p.model || (p.preset === "custom" ? p.models?.[0] || "local" : "");
}

/* The generation settings the server or service gives for the model in use,
   under its own names, or null: a local server's own, or what OpenRouter and
   Google list for the model. Read by styles.js samplerPreset. */
export function givenSampler(settings) {
  const p = providerOf(settings);
  const src = sourceOf(settings);
  if (src === "local") return localServerOf(baseOf(p))?.sampler || null;
  if (src !== "openrouter" && src !== "google") return null;
  const model = activeModel(settings);
  learnSaved(model, p);
  return SAMPLERS.get(model) || null;
}

/* A custom address may not need a key at all; every listed service does.
   nova-bridge needs no key either: it signs in to the subscriptions itself. */
/* The model as a person reads it: a local server's loaded model by its name, not "local". */
export function shownModel(settings) {
  const id = activeModel(settings);
  return id === "local" ? localServerOf(providerOf(settings)?.base)?.model || "Local model" : id;
}

export function hasKey(settings) {
  const p = activeProvider(settings);
  if (!p) return false;
  /* the subscriptions entry is in every library; it counts once a Bridge was found or set up */
  if (p.preset === "nova-bridge") return !!p.base && !!(p.key || settings.bridgeLan || (p.model && p.model !== "auto"));
  if (p.preset === "custom") return !!p.base;
  return !!p.key;
}

export function endpointFor(settings) {
  const p = providerOf(settings);
  const pre = presetOf(p.preset);
  return {
    src: sourceOf(settings),
    credentialBase: p.pairedBase || "",
    credentialAlso: p.pairedAlso || [],
    base: baseOf(p),
    key: (p.key || "").trim(),
    protocol: p.protocol || "openai",
    name: p.name || pre.name,
    preset: pre,
    provider: p,
  };
}

/* ---------- services that refuse web pages ----------

   A service marked `cors: false` sends no CORS headers, so the WebView blocks
   every request to it and it fails exactly like a dropped connection. In the
   Android app those requests go native, where the browser's cross-origin
   rules do not apply: through Nova's own NovaHttp plugin, which streams the
   reply and can be stopped, or, in a build without it, through Capacitor's
   native HTTP, which hands the body back whole. The SSE parsing reads either
   the same way. Everything else, and every request in a plain browser, is an
   ordinary fetch. */
const NO_CORS_HOSTS = new Set(
  PROVIDERS.filter((p) => p.cors === false).map((p) => new URL(p.base).hostname),
);

export function needsNative(url) {
  let host = "";
  try { host = new URL(url).hostname; } catch { return false; }
  return NO_CORS_HOSTS.has(host);
}

/* fetch cannot tell how much of a request body has gone; an upload that
   wants to show it (Sync's Send) goes by XMLHttpRequest instead, shaped like
   fetch: a Response back, a TypeError when the network fails, an AbortError
   when stopped, and no redirects followed. */
function xhrFetch(url, { method = "GET", headers = {}, body = null, signal, onUploadProgress } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.responseType = "blob";
    for (const [k, v] of new Headers(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onUploadProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.responseURL && xhr.responseURL !== url) return reject(new TypeError("The server redirected the request."));
      const h = new Headers();
      for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const i = line.indexOf(":");
        if (i > 0) try { h.append(line.slice(0, i).trim(), line.slice(i + 1).trim()); } catch {}
      }
      resolve(new Response(NULL_BODY.has(xhr.status) ? null : xhr.response, { status: xhr.status, headers: h }));
    };
    xhr.onerror = () => reject(new TypeError("Network request failed"));
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => reject(abortError());
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export async function send(url, init = {}) {
  checkProviderUrl(url);
  const plugins = needsNative(url) && nativePlugins();
  if (!plugins && init.onUploadProgress && typeof XMLHttpRequest === "function") return xhrFetch(url, init);
  if (!plugins) return providerFetch(url, init);
  if (plugins.NovaHttp && (init.body == null || typeof init.body === "string")) {
    return nativeStream(plugins.NovaHttp, url, init);
  }
  const http = plugins.CapacitorHttp;
  if (!http) return fetch(url, { ...init, redirect: "error" });

  const { signal } = init;
  if (signal?.aborted) throw abortError();
  /* Capacitor's JSON body handling for string data differs between versions,
     so a JSON string still goes over as the object; anything else as is. */
  let data = init.body ?? undefined;
  if (typeof data === "string" && /json/i.test(new Headers(init.headers || {}).get("content-type") || "")) {
    try { data = JSON.parse(data); } catch {}
  }
  const request = http.request({
    url,
    method: init.method || "GET",
    headers: init.headers || {},
    data,
    responseType: "text",
    disableRedirects: true,
  });
  /* native HTTP cannot be cancelled; a stopped reply just stops waiting */
  const aborted = new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  });
  const r = await Promise.race([request, aborted]);
  const body = typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? "");
  return new Response(body, { status: r.status, headers: r.headers || {} });
}

/* A request to the active provider. Nova Bridge moves when the router gives
   the computer a new address; a request that cannot reach it looks for it
   once and goes there instead. The app hears of the new address through a
   "nova-bridge-moved" event and saves it. */
export async function sendTo(ep, settings, path, init = {}) {
  const trusted = (b) => bridgeTrusted({ pairedBase: ep.credentialBase, pairedAlso: ep.credentialAlso }, b);
  if (ep.src === "nova-bridge" && !trusted(ep.base)) throw new Error("Request device access again for the new Bridge address.");
  try {
    return await send(`${ep.base}${path}`, init);
  } catch (e) {
    if (e instanceof ProviderAddressError || e.name === "AbortError" || ep.src !== "nova-bridge") throw e;
    const hit = await findBridgeOnce({ saved: ep.base, lan: settings?.bridgeLan, tailnet: settings?.bridgeTailnet, pageHost: pageHost(), signal: init.signal });
    if (!hit || init.signal?.aborted) throw e;
    if (new Headers(init.headers || {}).has("Authorization") && hit.base !== ep.base && !(ep.credentialBase && trusted(hit.base))) throw new Error("Nova Bridge did not accept this device. It may have been removed in the Bridge window, or the Bridge is at a new address. Request access again in Settings → Connection.");
    globalThis.window?.dispatchEvent?.(new CustomEvent("nova-bridge-moved", { detail: hit }));
    ep.base = hit.base;
    return send(`${hit.base}${path}`, init);
  }
}

/* Chats deleted on this device: the Bridge deletes (or archives) their
   threads on the services that keep one. Best effort: a Bridge that is off
   or older just keeps them. */
export function forgetBridgeChats(settings, chats) {
  const ep = endpointFor(settings);
  if (ep.src !== "nova-bridge" || !chats.length) return;
  const headers = { "Content-Type": "application/json", ...(ep.key ? { Authorization: `Bearer ${ep.key}` } : {}) };
  sendTo(ep, settings, "/chats/forget", { method: "POST", headers, body: JSON.stringify({ chats }) }).catch(() => {});
}

/* What the Nova Bridge's subscriptions have left, from its /usage. Same
   credential and address rules as every other Bridge request: the device key
   goes only to the saved, paired address (sendTo refuses a moved one). */
export async function fetchBridgeUsage(settings, { signal } = {}) {
  const ep = endpointFor(settings);
  if (ep.src !== "nova-bridge") throw new Error("Nova Bridge is not the provider in use.");
  const headers = ep.key ? { Authorization: `Bearer ${ep.key}` } : {};
  let res;
  try {
    res = await sendTo(ep, settings, "/usage", { headers, signal });
  } catch (e) {
    if (e.name === "AbortError" || !(e instanceof TypeError)) throw e;
    throw new Error(unreachable(ep));
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) throw new Error("The Bridge did not accept this device. Request access again in Settings → Connection.");
  if (res.status === 404) throw new Error("This Bridge does not report usage. Update Nova Bridge.");
  if (!res.ok) throw new Error(unwrapError(data)?.error?.message || `The Bridge answered with error ${res.status}.`);
  return { providers: data?.providers && typeof data.providers === "object" ? data.providers : {}, bridge: data?.bridge || null };
}

/* Gemini always thinks a little. The newer models cannot turn it off, only
   down, and "low" is the lowest setting every version accepts — the nearest
   thing to off. On, the model decides how much, and its thoughts are asked
   for so they show in the thinking panel like any other model's. Google
   rejects a request carrying both fields, and Gemma has no switch at all. */
export function googleThinking(model, on) {
  if (!/gemini/i.test(model)) return {};
  return on
    ? { extra_body: { google: { thinking_config: { include_thoughts: true } } } }
    : { reasoning_effort: "low" };
}

/* Gemini counts its thinking against max_tokens, so a budget sized for the
   reply alone gets eaten and comes back empty. This is room on top. */
export const googleThinkingRoom = (on) => (on ? 6000 : 1500);

/* Google's errors come back as a one-element array on this endpoint, and as
   a plain object everywhere else. */
export const unwrapError = (payload) => (Array.isArray(payload) ? payload[0] : payload);

/* Google words its errors for developers. Its 429 is always your own quota,
   never a busy provider, and a bad key is a 400 rather than a 401. */
export function googleError(res, payload, model) {
  const status = res?.status || 0;
  const upstream = unwrapError(payload)?.error?.message || "";
  const wait = upstream.match(/retry in ([\d.]+)s/i)?.[1];
  let msg = upstream || `Error ${status}`;

  if (/api key/i.test(upstream) || status === 401) {
    msg = "Google rejected the key. Copy it again from AI Studio into Settings.";
  } else if (status === 403) {
    msg = `Google refused this request: ${upstream || "the key is not allowed to use the Gemini API."}`;
  } else if (status === 404) {
    msg = `Google has no model called ${model}. Pick another one in the model list.`;
  } else if (status === 429) {
    msg = /per ?day/i.test(upstream)
      ? `You have used today's free requests for ${model}. Google resets them at midnight Pacific time. Pick another model, or add billing to the key's project.`
      : `You are sending faster than Google allows for ${model} on your plan.` +
        (wait ? ` Try again in about ${Math.ceil(Number(wait))}s.` : " Wait a minute and try again.");
  } else if (status === 500 || status === 503) {
    msg = "Google's servers are overloaded right now. Try again in a moment.";
  }

  const e = new Error(msg);
  e.status = status;
  e.rateLimited = status === 429;
  e.fromProvider = false;
  e.model = model;
  e.resetAt = null;
  e.retryAfter = wait ? Number(wait) : null;
  return e;
}

/* Every model on the key that can hold a conversation. The OpenAI-style
   /models on Google lists bare ids only, so this asks the native endpoint,
   which also has names, context sizes and descriptions. */
export const GOOGLE_NON_CHAT = /(audio|live|veo|imagen|robotics|computer-use|aqa)/i;

export async function fetchGoogleModels(key) {
  let res;
  try {
    res = await providerFetch(`${GOOGLE_BASE}/models?pageSize=1000`, { headers: { "x-goog-api-key": key } });
  } catch {
    throw new Error("Could not reach Google. Check your connection.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const m = data?.error?.message || "";
    const badKey = /api key/i.test(m); // a 400 from Google
    throw Object.assign(new Error(badKey ? "Google rejected that key." : m || "Could not load Google's models."), { status: badKey ? 401 : res.status });
  }
  const gemini = (m) => (/gemini/i.test(m.id) ? 0 : 1);
  return (data?.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .filter((m) => !NON_CHAT.test(m.name) && !GOOGLE_NON_CHAT.test(m.name))
    .map((m) => ({
      id: m.name.replace(/^models\//, ""),
      name: m.displayName || googleLabel(m.name),
      ctx: m.inputTokenLimit,
      sampler: { temperature: m.temperature, topP: m.topP, topK: m.topK },
      description: m.description || "",
    }))
    /* Gemini ahead of Gemma, and newest version first within each */
    .sort((a, b) => gemini(a) - gemini(b) || b.name.localeCompare(a.name, undefined, { numeric: true }));
}

/* "gemini-flash-latest" -> "Gemini Flash Latest", for ids with no display
   name to hand. */
export const googleLabel = (id) =>
  String(id || "").replace(/^models\//, "").split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/* ---------- OpenRouter ---------- */

/* Stand-in for a Headers object on the mid-stream error path, where there is
   no HTTP response to read headers from. */
export const emptyHeaders = { get: () => null };

/* What a service said went wrong, wherever it puts it: error.message, a plain
   string, KoboldCpp's detail.msg, or FastAPI's list of details. */
function upstreamWords(payload) {
  const said = (v) => (Array.isArray(v) ? v.map(said).filter(Boolean).join("; ") : typeof v === "string" ? v : said1(v?.message) || said1(v?.msg));
  const said1 = (v) => (typeof v === "string" ? v : "");
  const body = unwrapError(payload);
  return said(body?.error) || said(body?.message) || said(body?.detail);
}

/* The status of an error that came inside a 200 answer. */
function errorStatus(err) {
  const code = Number(err?.code);
  if (code >= 400 && code < 600) return code;
  return /rate.?limit|quota|too many requests/i.test(`${err?.type} ${err?.code} ${err?.message || err}`) ? 429 : 500;
}

function localError(res, payload, model) {
  const status = res?.status || 0;
  const upstream = upstreamWords(payload);
  let msg = upstream || `Your server answered with error ${status}.`;
  if (status === 401) msg = "Your server rejected the key. Clear the key field, or match KoboldCpp's --password.";
  else if (status === 503 && /loading/i.test(upstream)) msg = "Your server is still loading the model. Try again in a moment.";
  else if (status === 503 || status === 429) msg = "Your server is busy with another request.";
  else if (status === 404 && !/model/i.test(upstream)) msg = "Server reached, but no model answered. Check the address ends in /v1.";
  return Object.assign(new Error(msg), { status, rateLimited: status === 429, fromProvider: false, model, resetAt: null, retryAfter: null });
}

/* Turn a failed response into a message that says what actually went wrong.

   The 429 case is the reason this exists. OpenRouter distinguishes its own
   platform caps from an upstream provider being at capacity, and the two need
   completely different responses from the user — wait a day versus pick a
   different model — but the previous code replaced both with one sentence
   about waiting a moment. */
export function apiError(res, payload, { isLocal, isGoogle, strict, model, other } = {}) {
  if (isGoogle) return googleError(res, payload, model);
  if (isLocal) return localError(res, payload, model);
  if (other) return providerError(res, payload, { name: other, model });
  const status = res?.status || 0;
  const h = res?.headers || emptyHeaders;
  const err = payload?.error || {};
  const meta = err.metadata || {};
  const upstream = upstreamWords(payload);

  const limit = h.get?.("X-RateLimit-Limit");
  const remaining = h.get?.("X-RateLimit-Remaining");
  const reset = h.get?.("X-RateLimit-Reset");
  const retryAfter = h.get?.("Retry-After");

  let msg = upstream || `Error ${status}`;

  if (status === 401) {
    msg = "Invalid API key. Check it in Settings.";
  } else if (status === 402) {
    msg = "This model needs OpenRouter credits. Pick a free model, or top up your account. A negative balance blocks free models too, even by a cent." +
      (upstream ? ` (${upstream})` : "");
  } else if (status === 403) {
    msg = upstream
      ? `The provider refused this request: ${upstream}`
      : "The provider refused this request, usually because of its own content filter. Try a less filtered model.";
  } else if (status === 404) {
    msg = strict && (!upstream || /parameter/i.test(upstream))
      ? `No provider for ${short(model)} supports every fine-tuned value. Set Top K, Min P or repetition penalty back to off, or turn off "Only providers that support every value".`
      /* anything else a 404 says is about a setting, a picture or the account, not the model */
      : !upstream || /no endpoints found for |model.*(not found|not exist|not available|not a valid)|not a valid model/i.test(upstream)
      ? "This model is no longer available on OpenRouter. Pick another one."
      : `OpenRouter: ${upstream}`;
  } else if (status === 429) {
    /* provider_code present means the upstream provider rejected it, not us */
    const fromProvider = !!meta.provider_code || !limit;
    const wait = retryAfter ? ` Try again in about ${Math.ceil(Number(retryAfter))}s.` : "";
    if (fromProvider) {
      msg =
        `Every provider for ${short(model)} is busy right now. This is their capacity, not your quota. ` +
        `Free endpoints for popular models sit saturated for hours at a time.${wait} Pick another model, or try again later.`;
    } else {
      const left = remaining === "0" || remaining === 0;
      msg =
        `You have hit OpenRouter's own limit for free models` +
        (limit ? ` (${limit} per window, ${remaining} left)` : "") + `.` +
        (left ? " Free models are capped at 20 requests a minute, and 1000 a day once you have bought $10 of credit." : "") +
        wait;
    }
  } else if (status === 502 || status === 503) {
    msg = "No provider could serve this model right now. Try another model, or again in a minute.";
  }

  const e = new Error(msg);
  e.status = status;
  e.rateLimited = status === 429;
  e.fromProvider = status === 429 && (!!meta.provider_code || !limit);
  e.model = model;
  e.resetAt = reset ? Number(reset) : null;
  e.retryAfter = retryAfter ? Number(retryAfter) : null;
  return e;
}

/* Every service that is not OpenRouter, Google or a local server. They share
   no error vocabulary beyond the HTTP status, so the message names the
   service and passes on whatever it said. Anthropic's errors use the same
   { error: { message } } shape, so they land here too. */
export function providerError(res, payload, { name, model }) {
  const status = res?.status || 0;
  const h = res?.headers || emptyHeaders;
  const upstream = upstreamWords(payload);
  const retryAfter = h.get?.("Retry-After");
  let msg = upstream ? `${name}: ${upstream}` : `${name} answered with error ${status}.`;

  /* the Bridge words its errors for Nova's user (a lost Gemini sign-in is a 401, not a bad key) */
  if (name === "Subscriptions" && upstream) {
    msg = upstream;
  } else if (status === 401) {
    msg = `${name} rejected the key. Check it in Settings → Connection.`;
  } else if (status === 402) {
    msg = `${name} says the account is out of credit, or this model is not on your plan.`;
  } else if (status === 403) {
    msg = upstream ? `${name} refused this request: ${upstream}` : `${name} refused this request. The key may not be allowed to use ${short(model)}.`;
  } else if (status === 404) {
    msg = `${name} has no model called ${model}. Pick another one in the model list.`;
  } else if (status === 429) {
    msg = `${name} is limiting how fast you can send.` +
      (retryAfter ? ` Try again in about ${Math.ceil(Number(retryAfter))}s.` : " Wait a moment and try again.") +
      (upstream ? ` (${upstream})` : "");
  } else if (status >= 500) {
    msg = `${name} is having trouble right now. Try again in a moment.` + (upstream ? ` (${upstream})` : "");
  }

  const e = new Error(msg);
  e.status = status;
  e.rateLimited = status === 429;
  e.fromProvider = false;
  e.model = model;
  e.resetAt = null;
  e.retryAfter = retryAfter ? Number(retryAfter) : null;
  return e;
}

/* What a failed fetch (no response at all) means, per source. From a
   browser, a service that does not allow web pages to call it fails exactly
   like a dropped connection, so that is said too. */
export function unreachable(ep) {
  if (ep.src === "nova-bridge") return "Could not find Nova Bridge. Is the computer on, with Nova (or the Nova Bridge window) open? Check that the address here matches the one shown in the Bridge window.";
  if (ep.src === "local") return "Could not reach your server. Is it running, and can this device reach its address?";
  if (ep.src === "google") return "Could not reach Google. Check your connection.";
  if (ep.src === "openrouter") return "Network error. Check your connection.";
  return `Could not reach ${ep.name}. Check your connection and the address; some services also block requests made from a browser.`;
}

export const noModel = (ep) => `No model picked for ${ep.name} yet. Choose one in Settings → Connection.`;

export const short = (id) => (id || "the model").split("/").pop().replace(":free", "");

/* Whether a reply came from a different model than the one asked for — the
   fallback chain, or the auto-router. Providers report ids with and without
   the :free suffix and sometimes with a dated one, so compare base ids and let
   either extend the other. */
export function servedElsewhere(asked, served) {
  if (!asked || !served) return false;
  const base = (id) => id.toLowerCase().replace(/:.*$/, "");
  const a = base(asked);
  const b = base(served);
  return !(a === b || b.startsWith(`${a}-`) || a.startsWith(`${b}-`));
}

/* The OpenRouter account's credit: total_credits bought, total_usage spent,
   and the balance between them. Null when the key may not read it. */
export async function fetchCredits(apiKey) {
  const res = await providerFetch("https://openrouter.ai/api/v1/credits", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) return null;
  const d = (await res.json())?.data || {};
  const bought = Number(d.total_credits || 0);
  const spent = Number(d.total_usage || 0);
  return { bought, spent, balance: bought - spent };
}

export const money = (n) =>
  n == null ? "–" : n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;

/* Per-million-token price, which is how every model page and community post
   quotes it. The API gives per-token, which is unreadable at these scales. */
export function priceLabel(pricing) {
  if (!pricing) return null;
  const i = pricing.prompt * 1e6;
  const o = pricing.completion * 1e6;
  if (!i && !o) return "Free";
  const f = (v) => (v >= 1 ? v.toFixed(2) : v.toFixed(3).replace(/0+$/, "").replace(/\.$/, ""));
  return `$${f(i)} in / $${f(o)} out per 1M`;
}

/* The text-generation samplers (DRY, Top A, Mirostat, CFG, dynamic
   temperature) a reply carries when set. Only where they are understood:
   OpenRouter, local servers, custom addresses and the hosts marked "full";
   every other API either ignores them or answers with an error. A value at
   its "off" setting is never sent. */
export function attachAdvancedSamplers(body, style, ep) {
  if (ep.protocol === "anthropic") return;
  if (!["openrouter", "local", "custom"].includes(ep.src) && ep.preset?.samplers !== "full") return;
  const p = style?.tuned || style;
  if (!p) return;

  if (p.dry_multiplier > 0) {
    body.dry_multiplier = p.dry_multiplier;
    if (p.dry_base != null) body.dry_base = p.dry_base;
    if (p.dry_allowed_length != null) body.dry_allowed_length = p.dry_allowed_length;
    if (Array.isArray(p.dry_sequence_breakers) && p.dry_sequence_breakers.length) body.dry_sequence_breakers = p.dry_sequence_breakers;
  }
  if (p.top_a > 0) body.top_a = p.top_a;
  if (p.mirostat_mode > 0) {
    body.mirostat_mode = Math.round(p.mirostat_mode);
    if (p.mirostat_tau != null) body.mirostat_tau = p.mirostat_tau;
    if (p.mirostat_eta != null) body.mirostat_eta = p.mirostat_eta;
  }
  /* CFG needs a negative prompt and KoboldCpp started with --enableguidance */
  if (p.cfg_scale > 1 && !isKobold(ep)) body.cfg_scale = p.cfg_scale;
  if (p.dynatemp_min > 0 || p.dynatemp_max > 0) {
    body.dynatemp_min = p.dynatemp_min;
    body.dynatemp_max = p.dynatemp_max;
    body.dynatemp_exponent = p.dynatemp_exponent;
  }
  /* under every name SillyTavern sends them by, since backends differ
     (typical_p / typical, nsigma / top_n_sigma) */
  if (p.xtc_probability > 0) {
    body.xtc_threshold = p.xtc_threshold;
    body.xtc_probability = p.xtc_probability;
  }
  if (p.typical_p < 1) body.typical_p = body.typical = p.typical_p;
  if (p.tfs < 1) body.tfs = p.tfs;
  if (p.smoothing_factor > 0) {
    body.smoothing_factor = p.smoothing_factor;
    body.smoothing_curve = p.smoothing_curve;
  }
  if (p.nsigma > 0) body.nsigma = body.top_n_sigma = p.nsigma;
}

/* ---------- the sampler on the wire ----------

   The sampler fields of a chat request in OpenAI's format, for the style
   settings genParams gives and the service they go to. streamChat sends
   exactly this, and the style picker shows it, so what the panel says is
   what was sent. The cap is the reply's own; streamChat adds room for
   thinking on top. */
export function samplerBody(style, ep) {
  const { src } = ep;
  const isLocal = src === "local";
  const isGoogle = src === "google";
  const isOR = src === "openrouter";
  const body = { temperature: style.temperature, max_tokens: style.max_tokens };

  /* No sampler of its own: the light one for this service (styles.js). A
     provider that does not support a value ignores it. */
  const light = lightSampler(src, style.bare, style.given);
  if ((isOR || (isLocal && style.given)) && !style.tuned) for (const { key } of STYLE_TUNING) if (light[key] != null) body[key] = light[key];

  /* Fine tuning on: the style's whole sampler, exactly as set, in place of
     the light one. Google's endpoint
     rejects fields it does not know, so it gets only Top P on top of the
     temperature and cap every source takes. The strict first-party APIs
     (OpenAI, Mistral, Groq…) take the two penalties as well, and only
     OpenRouter, local servers and the vLLM-style hosts take the rest. */
  const tuned = style.tuned;
  if (tuned) {
    body.top_p = tuned.top_p;
    if (!isGoogle) {
      /* KoboldCpp has presence but no frequency penalty */
      if (!isKobold(ep)) body.frequency_penalty = tuned.frequency_penalty;
      body.presence_penalty = tuned.presence_penalty;
    }
    if (isOR || isLocal || ep.preset?.samplers === "full") {
      if (tuned.top_k > 0) body.top_k = Math.round(tuned.top_k);
      body.min_p = tuned.min_p;
      body.repetition_penalty = tuned.repetition_penalty;
    }
  }

  if (isLocal) {
    /* KoboldCpp's name for the repetition penalty */
    body.rep_pen = body.repetition_penalty = (tuned || light).repetition_penalty ?? 1; // llama.cpp and vLLM read the long name
    body.rep_pen_range = 2048;
    if (!tuned) body.min_p = light.min_p ?? 0;
  }
  attachAdvancedSamplers(body, tuned || { ...style, ...light }, ep);
  return body;
}

/* ---------- KoboldCpp, as SillyTavern sends it ----------

   What SillyTavern's KoboldCpp text-completion connection adds to a request
   (textgen-settings.js createTextGenGenerationData). Every sampler goes at an
   explicit value, since KoboldCpp fills a missing one with its own default
   (top_k 100, top_p 0.9, DRY and repetition ranges of 320) and the reply
   would not be the one the panel describes. KoboldCpp's own names for dynamic temperature and
   Mirostat, its sampler order, trim_stop, and the ban list as phrases it
   backs out of while writing, in place of a rewrite afterwards. */
export const KOBOLDCPP_ORDER = [6, 0, 1, 3, 4, 2, 5];
/* a local server known to be KoboldCpp (localServer.js has asked it) */
export const isKobold = (ep) => ep?.src === "local" && localServerOf(ep.base)?.kind === "koboldcpp";
/* the sampler fields KoboldCpp does not read, greyed out in the panel */
export const KOBOLD_IGNORES = new Set(["frequency_penalty", "cfg_scale"]);
const KOBOLD_NEUTRAL = { top_p: 1, top_k: 0, typical: 1, tfs: 1, top_a: 0, min_p: 0, rep_pen: 1, rep_pen_range: 0, rep_pen_slope: 1, xtc_threshold: 0.1, xtc_probability: 0, nsigma: 0, smoothing_factor: 0, dry_multiplier: 0, dry_penalty_last_n: 0 };

export function koboldBody(body, bannedPhrases = "") {
  const out = { ...body };
  for (const [k, v] of Object.entries(KOBOLD_NEUTRAL)) if (out[k] == null) out[k] = v;
  out.mirostat = out.mirostat_mode ?? 0;
  if (out.dynatemp_min > 0 || out.dynatemp_max > 0) {
    out.temperature = (out.dynatemp_min + out.dynatemp_max) / 2;
    out.dynatemp_range = (out.dynatemp_max - out.dynatemp_min) / 2;
  }
  out.sampler_order = KOBOLDCPP_ORDER;
  out.trim_stop = true;
  const bans = [...new Set(String(bannedPhrases || "").split("\n").map((s) => s.trim()).filter((s) => s.length >= 2))];
  if (bans.length) out.banned_strings = bans;
  return out;
}

/* KoboldCpp keeps writing after the connection closes, so a stopped reply
   tells it to stop, as SillyTavern's server does (/api/extra/abort). By the
   request's own key: without one it stops whatever is running, or nothing at
   all while another request waits, and with one a request still waiting is
   dropped when its turn comes. */
function koboldAbort(ep, headers, genkey) {
  send(`${ep.base.replace(/\/v1$/, "")}/api/extra/abort`, { method: "POST", headers, body: JSON.stringify({ genkey }) }).catch(() => {});
}

/* ---------- pictures in a message ----------

   A message with pictures attached goes out as OpenAI content parts. A model
   not known to see gets a line naming each picture instead, so the turn still
   makes sense to it and the request is not refused. */
const VISION = /claude|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-4-turbo|gpt-4-vision|gpt-[5-9]|\bo[134]\b|gemini|gemma-?[34]|llama-4|grok-(2-vision|4)|vision|-vl\b|-vl-|pixtral|llava|internvl|minicpm-v|glm-4(\.\d)?v|glm-(5\.[4-9]|[6-9])|kimi-k(2\.[5-9]|[3-9])|qwen-?3\.[5-9]|mistral-(large-[34]|medium-3|small-(3\.[12]|4))|minimax-m[4-9]|deepseek-flash|cogvlm|omni/i;
/* what the model's own service says it reads (learnModels), else its name */
export const supportsVision = (model) => !model || (INPUTS.get(String(model))?.includes("image") ?? VISION.test(String(model)));

const imageNote = (img) => `[Attached image: ${typeof img === "string" ? "image" : img.name || "image"}]`;

export function formatOpenAIMessages(messages = [], model, sees = supportsVision(model)) {
  return messages.map((m) => {
    if (!m?.images?.length) return m;
    const { images, ...rest } = m;
    if (!sees) return { ...rest, content: [m.content, ...images.map(imageNote)].filter(Boolean).join("\n") };
    return {
      ...rest,
      content: [
        ...(String(m.content || "").trim() ? [{ type: "text", text: m.content }] : []),
        ...images.map((img) => ({ type: "image_url", image_url: { url: typeof img === "string" ? img : img.url } })),
      ],
    };
  });
}

/* The sampler a reply in the current settings is sent with, in either
   format, for showing next to the styles. */
export function sentSampler(settings) {
  const style = genParams(settings);
  const ep = endpointFor(settings);
  if (ep.protocol === "anthropic") {
    const tuned = style.tuned;
    return {
      style,
      ep,
      sent: {
        ...anthropicSampling(activeModel(settings) || "", { temperature: style.temperature, topP: tuned ? tuned.top_p : null, topK: tuned ? tuned.top_k : 0 }),
        max_tokens: style.max_tokens,
      },
    };
  }
  return { style, ep, sent: samplerBody(style, ep) };
}

/* ---------- what thinking control a model has ----------

   Models differ: some never think, some have a switch, some take an amount,
   some cannot stop. This says which one the active model is, for the picker
   and for the request:

     levels   the amounts it takes, [] when it is only on or off
     off      whether it can be switched off
     fixed    why there is nothing to choose, else "" */
const LEVELS = ["low", "medium", "high"];
const SWITCH = { levels: [], off: true, fixed: "" };
const STEPS = { levels: LEVELS, off: false, fixed: "" };
const ALWAYS = { levels: [], off: false, fixed: "Always on for this model" };
const noThinking = (fixed) => ({ levels: [], off: true, fixed });

export function thinkingControl(settings) {
  const ep = endpointFor(settings);
  const model = String(activeModel(settings) || "").replace(/^models\//, "");
  /* notes are part of the reply, so any model can write them */
  if (writesNotes(settings, true)) return SWITCH;
  if (ep.protocol === "text") {
    const tpl = textTemplateOf(ep.provider);
    return canThink(tpl) ? SWITCH : noThinking(`No switch in the ${tpl.name} format`);
  }
  if (!model) return SWITCH;
  if (ep.protocol === "anthropic") return CLAUDE_ADAPTIVE.test(model) ? { ...STEPS, off: !!claudeOff(model) } : noThinking("No switch for this model");
  if (ep.src === "openrouter") {
    const r = catalogueReasoning(model, ep.provider);
    if (r === undefined) return SWITCH;
    if (!r) return noThinking("This model does not think");
    return r.levels.length || r.off ? { ...r, fixed: "" } : ALWAYS;
  }
  if (ep.src === "google") {
    if (!/gemini-(2\.5|[3-9]|flash|pro|helium)/.test(model) || /-image/.test(model)) return noThinking("No switch for this model");
    return { ...STEPS, levels: /gemini-3-pro/.test(model) ? ["low", "high"] : LEVELS, off: /gemini-2\.5-flash/.test(model) || GEMINI_MINIMAL.test(model) };
  }
  if (ep.src === "nova-bridge") return bridgeThinking(model);
  if (ep.src === "local") {
    const info = localServerOf(ep.base);
    const name = info?.model || model;
    const tpl = INSTRUCT_TEMPLATES.find((t) => t.name === (info?.template || templateForModel(name)));
    if (tpl && !canThink(tpl) && !thinkDirective(name, true)) return noThinking("This model does not think");
    /* without --jinja KoboldCpp drops the switch from a chat completion */
    return info?.jinja === false ? noThinking("KoboldCpp was started without --jinja, so it can't switch thinking. Use text completion, or start it with --jinja.") : SWITCH;
  }
  if (EFFORT_MODELS.test(model)) return STEPS;
  if (isThinker(ep, model)) return ALWAYS_THINKS.test(model) ? STEPS : ep.src === "nanogpt" ? { ...STEPS, off: true } : SWITCH;
  if (thinkDirective(model, true)) return SWITCH;
  return /reason|think|magistral|(^|[/-])r1/i.test(model) ? ALWAYS : noThinking("No switch for this model");
}

/* Nova Bridge: the services whose request carries an amount (subBridge.js,
   bridge.mjs); the others think as their own app or the picked row says. */
function bridgeThinking(model) {
  const slash = model.indexOf("/");
  const id = model.slice(slash + 1);
  const service = slash > 0 ? model.slice(0, slash) : /^claude/i.test(id) ? "claude" : /^(gpt|codex|o\d)/i.test(id) ? "codex" : "antigravity";
  if (["claude", "codex", "chatgpt", "openai", "zed"].includes(service)) return STEPS;
  const tiered = /-(low|medium|high)$/i.test(id) || /^gemini-4-argon/i.test(id);
  if (service === "antigravity" && /^gemini-(2\.5|[3-9])/i.test(id) && !tiered) return STEPS;
  return noThinking("Set by the model you pick");
}

/* The saved choice as this model can take it: false, true (its own amount)
   or a level. A model that cannot stop thinking gets its least for "off". */
export function thinkingFor(settings, control = thinkingControl(settings)) {
  const v = thinkingValue(settings);
  if (!v) return control.off ? false : control.levels[0] || true;
  return typeof v === "string" && !control.levels.includes(v) ? true : v;
}

/* Thinking counts against the reply's cap, so it gets room on top. */
const claudeRoom = (model, think) => (!CLAUDE_ADAPTIVE.test(model) ? 0 : think === "high" ? 12000 : think ? 6000 : 2000);
function thinkingRoom(ep, model, think) {
  if (ep.protocol === "anthropic") return claudeRoom(model, think);
  if (ep.src === "google" || (ep.src === "nova-bridge" && /gemini/i.test(model))) return think === "high" ? 12000 : googleThinkingRoom(think);
  if (!think) return 0;
  if (ep.src === "local") return LOCAL_THINKING_ROOM;
  return { low: 1200, high: 8000 }[think] || 3000;
}

/* What the server is asked for: a model writing notes in its reply does no
   thinking of its own, and the notes get their room beside the reply. */
const serverThinking = (settings) => !writesNotes(settings) && thinkingFor(settings);
const replyRoom = (ep, settings) => (writesNotes(settings) ? NOTES_TOKENS : thinkingRoom(ep, activeModel(settings) || "", thinkingFor(settings)));

/* DeepSeek, GLM and Kimi think unless told not to: on their makers' own
   services, known by address since most are typed in as custom ones, and on
   NanoGPT, which serves them all. The newest GLM and Kimi cannot stop. */
const THINKER = /(^|\/)(deepseek-(?!r1|reasoner)|glm-(4\.[5-9]|[5-9])|kimi-k(2\.[5-9]|[3-9]))(?!.*think)[^/]*$/i;
const ALWAYS_THINKS = /(^|\/)(glm-(5\.[3-9]|[6-9])|kimi-k[3-9])[^/]*$/i;
const MAKER = /^https?:\/\/([\w-]+\.)*(deepseek\.com|z\.ai|bigmodel\.cn|moonshot\.(ai|cn)|kimi\.(ai|com))(:|\/|$)/i;
const isThinker = (ep, model) => THINKER.test(model) && (ep.src === "nanogpt" || (ep.src !== "local" && MAKER.test(ep.base)));
/* services whose switch thinkingFields writes for the helpers too */
const ownSwitch = (ep, model) => ep.src === "local" || isThinker(ep, model) || (ep.src === "nanogpt" && EFFORT_MODELS.test(model));
/* thinks at least a little whatever is asked, so its cap always needs the room */
const mustThink = (ep, model) => (isThinker(ep, model) && ALWAYS_THINKS.test(model)) || (["openai", "nanogpt"].includes(ep.src) && EFFORT_MODELS.test(model));

/* The thinking switch of a service that is neither OpenRouter nor Google. */
function thinkingFields(ep, model, think) {
  /* the first is for the model's own chat template (llama.cpp, KoboldCpp, vLLM), the second is Ollama's */
  if (ep.src === "local") return { chat_template_kwargs: { enable_thinking: !!think }, ...(think ? {} : { reasoning_effort: "none" }) };
  if (ep.src === "nanogpt" && ownSwitch(ep, model)) return think === true ? {} : { reasoning: { effort: think || "none" } };
  if (isThinker(ep, model) && !ALWAYS_THINKS.test(model)) return { thinking: { type: think ? "enabled" : "disabled" } };
  return typeof think === "string" ? { reasoning_effort: think } : {};
}

/* A one-shot helper's thinking on those services, from the effort it asked
   for, and the room it needs on top of the answer. */
const helperThink = (ep, model, effort) => (effort === "low" ? mustThink(ep, model) && "low" : effort === "inherit" || effort);
const helperRoom = (ep, model, effort) =>
  ep.protocol === "openai" && (ownSwitch(ep, model) || mustThink(ep, model)) ? thinkingRoom(ep, model, helperThink(ep, model, effort)) : 0;

/* OpenRouter's own field. A model that cannot stop refuses `enabled: false`. */
function openRouterReasoning(model, think, provider) {
  if (typeof think === "string") return { effort: think };
  if (think) return { enabled: true };
  const r = catalogueReasoning(model, provider);
  return r && !r.off ? (r.levels.length ? { effort: r.levels[0] } : {}) : { enabled: false };
}

/* The body as a strict service takes it. */
function fitBody(ep, body) {
  const strictOpenAI = ep.src === "openai" && EFFORT_MODELS.test(body.model);
  const fixedKimi = MAKER.test(ep.base) && /kimi-k(2\.6|[3-9])/i.test(body.model);
  if (!strictOpenAI && !fixedKimi) return body;
  const { temperature, top_p, ...rest } = body;
  if (!strictOpenAI) return rest;
  const { max_tokens, frequency_penalty, presence_penalty, ...out } = rest;
  return { ...out, max_completion_tokens: max_tokens };
}

/* who an error is from, for apiError */
const errorFrom = (ep, model, strict) => ({
  isLocal: ep.src === "local", isGoogle: ep.src === "google", strict, model,
  other: ["openrouter", "google", "local"].includes(ep.src) ? null : ep.name,
});

/* One request to /chat/completions; a refusal is thrown in the reader's
   words. An OpenRouter model that will not run without thinking is
   remembered and asked once more with the least of it. */
async function postChat({ ep, settings, body, signal, strict }) {
  const headers = { "Content-Type": "application/json" };
  if (ep.key) headers.Authorization = `Bearer ${ep.key}`;
  /* OpenRouter only: Google's CORS check refuses a header it does not know */
  if (ep.src === "openrouter") headers["X-Title"] = "Nova";
  let res;
  try {
    res = await sendTo(ep, settings, "/chat/completions", { method: "POST", signal, headers, body: JSON.stringify(fitBody(ep, body)) });
  } catch (e) {
    if (e.name === "AbortError" || e instanceof ProviderAddressError) throw e;
    throw new Error(unreachable(ep));
  }
  if (res.ok) return res;
  const raw = await res.text().catch(() => "");
  if (ep.src === "openrouter" && res.status === 400 && body.reasoning?.enabled === false && /reasoning is mandatory/i.test(raw)) {
    REASONING.set(body.model, { off: false, levels: ["low"] });
    return postChat({ ep, settings, signal, strict, body: { ...body, reasoning: { effort: "low" }, max_tokens: body.max_tokens + thinkingRoom(ep, body.model, "low") } });
  }
  let payload = null;
  try { payload = JSON.parse(raw); } catch {}
  throw apiError(res, payload, errorFrom(ep, body.model, strict));
}

/* Every JSON frame of an answer, handed to `onFrame(frame, whole)`. The last
   line counts without its line break, and an answer that was plain JSON all
   along is one frame with `whole` set.
   A service that goes silent for five minutes is given up on, as the Android
   app already does. Not a local server or the Bridge: both can rightly read
   or queue for longer without a word. */
const STREAM_SILENCE = 5 * 60 * 1000;
async function readFrames(ep, res, onFrame) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const timed = !["local", "nova-bridge"].includes(ep.src);
  const next = () => (!timed ? reader.read() : new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      reject(new Error(`${ep.name} stopped answering. Try again.`));
      reader.cancel().catch(() => {});
    }, STREAM_SILENCE);
    reader.read().then(resolve, reject).finally(() => clearTimeout(t));
  }));
  const parse = (text, whole) => {
    let f;
    try { f = JSON.parse(text); } catch { return; }
    for (const x of Array.isArray(f) ? f : [f]) if (x && typeof x === "object") onFrame(x, whole);
  };
  let buffer = "", plain = "", streamed = false;
  const line = (l) => {
    const t = l.trim();
    if (t.startsWith("data:")) { streamed = true; parse(t.slice(5), false); } else if (!streamed) plain += `${l}\n`;
  };
  while (true) {
    const { done, value } = await next();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    lines.forEach(line);
  }
  if (buffer) line(buffer);
  if (!streamed) parse(plain, true);
}

/* The error in a frame: a limit hit after the stream opened cannot come back
   as an HTTP 429, since the 200 was already sent. Some services answer 200
   with nothing but a message. */
const frameError = (f, whole) => f.error || f.choices?.[0]?.error || (whole && !f.choices && f.message ? f : null);

/* The text and the thinking in a delta or a message. Services disagree on
   the thinking's name, and Mistral sends `content` as a list of both. */
function readDelta(d) {
  const parts = Array.isArray(d?.content) ? d.content : null;
  const words = (v) => (Array.isArray(v) ? v.map(words).join("") : typeof v === "string" ? v : v?.text || "");
  return {
    text: parts ? words(parts.filter((p) => p?.type !== "thinking")) : d?.content || "",
    thought: d?.reasoning || d?.reasoning_content || (parts ? words(parts.filter((p) => p?.type === "thinking").map((p) => p.thinking)) : ""),
  };
}

/* Claude through OpenRouter caches only what is marked */
const marksCache = (ep, model) => ep.src === "openrouter" && /(^|\/)(anthropic|claude)/i.test(model);

/* the part of the prompt read from the provider's cache; null when it is not reported */
const cachedOf = (usage) => {
  const n = usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens;
  return n == null ? null : Number(n);
};

export function streamChat(opts) {
  const ep = endpointFor(opts.settings);
  const cap = genParams(opts.settings).max_tokens + replyRoom(ep, opts.settings);
  return modelActivityRequest(opts, streamChatRequest, cap);
}

/* ---------- prompt post-processing ----------

   SillyTavern's per-connection fix-up (stPrompt.js postProcess), chosen in
   Settings or left on Auto: Claude and Gemini have their own conversion;
   Nova Bridge and everything else in OpenAI's format get the strict form,
   since a local chat template (Gemma, Mistral) or a host behind OpenRouter
   errors out on a system message mid-chat or a chat opening with the
   character's greeting. */
export function promptProcessingFor(settings, ep = endpointFor(settings)) {
  /* the app-wide choice, else the active preset's own */
  const picked = settings?.promptProcessing || genParams(settings).st?.options?.prompt_processing;
  if (PROMPT_PROCESSING.includes(picked)) return picked;
  /* the Bridge converts for each service itself, as an API does */
  if (ep.protocol === "anthropic" || ep.src === "google" || ep.src === "nova-bridge") return "none";
  return "strict";
}

/* A speaker named in OpenAI's `name` field, written into the text the way
   SillyTavern's Claude and Gemini conversions write it, since neither API
   has the field. Example lines already carry theirs (stPrompt.js). */
export const namedText = (m, text) =>
  m?.name && m.role !== "system" && !/^example_/.test(m.name) && !String(text).startsWith(`${m.name}: `) ? `${m.name}: ${text}` : text;

/* The active imported preset's "Use system prompt" (Claude, Gemini). Off,
   every system message goes as the user's, as SillyTavern sends it; a
   preset that does not say keeps the system field. */
export const usesSystem = (settings) => genParams(settings).st?.options?.use_sysprompt !== false;

/* How a preset's "start the reply with" line goes (stPrompt.js): as the
   start of Claude's turn, as the user's on a Claude model that refuses a
   prefill, and not at all elsewhere, as SillyTavern sends it. */
export function prefillMode(settings) {
  if (endpointFor(settings).protocol !== "anthropic") return false;
  return CLAUDE_ADAPTIVE.test(activeModel(settings) || "") ? "user" : true;
}

async function streamChatRequest({ settings, messages, onSent, onToken, onReasoning, onStatus, onStats, signal, sessionId, names }) {
  const ep = endpointFor(settings);
  if (!activeModel(settings)) throw new Error(noModel(ep));
  messages = postProcess(messages, promptProcessingFor(settings, ep));
  /* what goes out, and to whom: after a fallback switch this is called again */
  onSent?.(messages, { model: activeModel(settings), provider: ep.name });
  if (ep.protocol === "text") return streamTextCompletion({ settings, ep, messages, onToken, onReasoning, onStats, signal, names });
  if (ep.protocol === "anthropic" || ep.src === "google") {
    const meter = createMeter(onStats, { promptTokens: messages.reduce((n, m) => n + msgTokens(m), 0), key: `${ep.base} ${activeModel(settings)}` });
    const run = ep.protocol === "anthropic" ? streamAnthropic : streamGoogle;
    try {
      const res = await run({
        settings, ep, messages, signal, meter,
        onToken: (t) => { meter.out("writing", t); onToken(t); },
        onReasoning: (t) => { meter.out("thinking", t); onReasoning?.(t); },
      });
      meter.done();
      return res;
    } finally { meter.stop(); }
  }
  const style = genParams(settings);
  const thinking = serverThinking(settings);
  const { src, base } = ep;
  const isLocal = src === "local";
  /* the routing and sampler extras below are OpenRouter's own fields */
  const isOR = src === "openrouter";

  learnSaved(activeModel(settings), ep.provider);
  const body = {
    model: activeModel(settings),
    /* a local server says itself whether it was started with its picture reader, and refuses the whole turn without one */
    messages: formatOpenAIMessages(messages, activeModel(settings), isLocal && localServerOf(base)?.vision === false ? false : undefined),
    stream: true,
  };
  /* The sampler, then the cap: when thinking is allowed it has to have its
     own room, or it eats the reply's budget and the visible answer is empty
     or truncated. */
  Object.assign(body, samplerBody(style, ep));
  body.max_tokens = style.max_tokens + replyRoom(ep, settings);
  /* a local context gives the reply what the prompt left, as in localTextRequest */
  const ctx = isLocal ? localServerOf(base)?.ctx : null;
  if (ctx) body.max_tokens = Math.max(128, Math.min(body.max_tokens, ctx - messages.reduce((n, m) => n + msgTokens(m), 0) - 8));
  const tuned = style.tuned;

  /* OpenRouter's switch for models that expose one. Sent on the request as
     well as via the system directive, because between them they cover every
     model: some read only one, some only the other. Sent to every model,
     because a list of the ones that think was always a release behind (MiMo,
     newer GLMs); OpenRouter drops the field for a model with no switch. */
  if (isOR) body.reasoning = openRouterReasoning(body.model, thinking, ep.provider);
  else Object.assign(body, thinkingFields(ep, body.model, thinking));
  /* the card, persona and lorebook stay the same between turns, and a cached read costs a tenth */
  if (marksCache(ep, body.model)) body.cache_control = { type: "ephemeral" };

  /* ---------- provider routing ----------

     This one is a real latency lever, unlike the sampler above.

     Left alone, OpenRouter orders providers for a model by price and balances
     load across them, which on a free model means it will happily hand a
     request to a saturated endpoint to save money that is already zero. Asking
     for throughput order sends it to whichever provider is actually serving
     fastest right now.

     Free models only, deliberately. On a paid model the price ordering is
     doing something you want, and sorting by throughput can quietly route to a
     more expensive provider — a surprise on the bill is worse than a second of
     latency. allow_fallbacks keeps a saturated first choice from turning into
     an outright failure. */
  if (isOR && /:free$/.test(body.model || "")) {
    body.provider = { sort: "throughput", allow_fallbacks: true };
  }

  /* ---------- sticky routing ----------

     The system block is the same bytes on every turn of a chat, and it is the
     expensive part of the prompt — the character, the persona, the style. A
     provider that has already processed it holds it in a KV cache and can skip
     straight to the new message, which is prefill time you do not pay twice.

     The catch is that the cache lives on one specific endpoint, and without a
     hint OpenRouter is free to send turn 2 somewhere else, where the prefix is
     cold again. `session_id` is a ten-minute best-effort pin back to whichever
     endpoint answered last, so the cache is there when the next turn arrives.

     The chat id is exactly the right key: it is stable for the life of the
     conversation and different for every other one, so two chats open side by
     side do not fight over the same pin.

     This does nothing for the first message of a chat. There is no cache to
     return to yet, and nothing here changes that. */
  if (isOR && sessionId && settings.stickySession !== false) {
    body.session_id = String(sessionId);
  }

  /* ---------- bounding the queue ----------

     Distinct from the throughput sort above, and it is the one that addresses
     waiting before anything happens at all rather than slow streaming once it
     does.

     A provider that is oversubscribed does not refuse the request, it accepts
     it and parks it. Nothing arrives, no error is raised, and the app can only
     show a spinner. `preferred_max_latency` reads OpenRouter's own rolling
     five-minute percentiles and promotes the endpoints currently answering
     inside the threshold to the front of the candidate list.

     Deliberately soft, which is why it is safe to send on paid models too
     where `sort: throughput` is not: providers that miss the threshold are
     demoted, not removed, so when every endpoint is congested the request
     still runs on the best available one instead of failing. It does not
     override price ordering, it reorders within it.

     2.5s at p90 is a starting point, not a tuned number. Raise it if replies
     start failing over to the fallback chain more than they used to. */
  if (isOR && settings.latencyRouting !== false) {
    body.provider = { ...(body.provider || {}), preferred_max_latency: { p90: 2.5 } };
  }

  /* Fine tuning's strict switch. Without it a provider that does not support
     a value (Top K, Min P and repetition penalty are the usual ones) drops it
     silently and the reply comes back as if it had never been set. This tells
     OpenRouter to route only to providers that honour every value sent; when
     none do, the request fails with a 404 rather than quietly ignoring them. */
  const strict = isOR && !!tuned?.strict;
  if (strict) body.provider = { ...(body.provider || {}), require_parameters: true };

  /* Gemini behind OpenRouter: Google's filters off, as SillyTavern sends it */
  if (isOR && /(^|\/)gemini|google\//i.test(body.model || "")) body.safety_settings = GEMINI_SAFETY;
  /* token counts, from the services known to accept the field */
  if (ep.preset.usage) body.stream_options = { include_usage: true };
  /* a reply someone is waiting on goes ahead of background requests in the Bridge's queue */
  if (ep.preset.id === "nova-bridge") {
    body.nova_priority = "reply";
    /* who is who, for a subscription that takes the chat as one script */
    if (names?.user || names?.char) body.nova_names = names;
    /* the chat a reply belongs to: the Bridge keeps one thread per chat on services that hold one */
    if (sessionId) body.nova_chat = String(sessionId);
  }

  /* The clock starts here, before the request leaves.

     It used to start after the fetch had already resolved, which meant every
     number the app has ever reported excluded the wait for response headers —
     and on a congested endpoint that wait *is* the queue. A reply that took
     eighteen seconds to begin could be logged as two. The measurement was
     quietly hiding the thing it was there to measure. */
  const t0 = Date.now();
  let ttfb = null;
  const estPrompt = messages.reduce((n, m) => n + msgTokens(m), 0);
  /* how long a local server should take to read it, as for a text completion */
  const plan = isLocal ? planRead(base, body.messages.map((m) => `\n${m.role}\n${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`).join(""), estPrompt) : null;
  let reply = "";
  const progress = isLocal && tellsProgress(base);
  if (progress) Object.assign(body, { return_progress: true, timings_per_token: true });
  const meter = createMeter(onStats, { promptTokens: estPrompt, readTokens: plan?.readTokens, ppSpeed: plan?.ppSpeed || 0, exact: isLocal, key: isLocal ? "" : `${base} ${body.model}`, uploadMs: isLocal ? 400 : 1500 });
  let timings = null;
  const tick = (stage, text) => meter.out(stage, text);

  const res = await postChat({ ep, settings, body, signal, strict }).catch((e) => { meter.stop(); throw e; });
  meter.accepted();
  const think = makeThinkFilter();
  let finishReason = null;
  let sawThinking = false;
  let streamError = null;
  /* the model that actually answered, which is not necessarily the one asked
     for once the fallback chain is in play */
  let servedBy = null;
  /* OpenRouter puts token counts and the real charge on the final frame of
     every response. It used to need an opt-in parameter; that is deprecated
     and it now arrives automatically, so this costs nothing to read. */
  let usage = null;
  /* Two numbers, not one, because "it takes forever to start" has two causes
     that want opposite fixes and the single number could not tell them apart.

       ttfb  time until the very first frame of anything arrives, thinking
             included. This is network + queue + prefill. Routing settings move
             it; the prompt and the model do not.

       ttft  time until the first word the user can actually read. On a
             reasoning model the gap between the two is the thinking phase.

     So ttfb high with a small gap means you sat in a queue — that is a routing
     problem. ttfb low with a large gap means the model is thinking — that is a
     model or a thinking-toggle problem. Before this split both looked
     identical from the outside, which is how you end up tuning the wrong one
     for a week. */
  let ttft = null;

  /* Thinking, however it arrives — its own field, or tags inside content. */
  const emitThinking = (s) => {
    if (!s) return;
    sawThinking = true;
    onReasoning?.(s);
  };

  await readFrames(ep, res, (frame, whole) => {
    /* Nova Bridge saying what it waits on: not the reply starting */
    if (typeof frame.nova_status === "string") { onStatus?.(frame.nova_status); return; }
    serverFrame(meter, frame);
    /* progress through the prompt is not the reply starting */
    if (frame.prompt_progress && !frame.choices?.[0]?.delta?.content) return;
    /* nor is the empty "assistant" frame PolyStrata opens with, before it has read anything */
    if (progress && ttfb === null && frame.choices?.[0]?.delta?.role && Object.values(frame.choices[0].delta).filter(Boolean).length === 1 && !frame.choices[0].finish_reason) return;
    /* Any frame at all ends the waiting phase — a thinking token counts,
       since by then the provider has accepted the work and started. */
    if (ttfb === null) { ttfb = Date.now() - t0; plan?.done(); }
    if (frame.model) servedBy = frame.model;
    if (frame.usage) usage = frame.usage;
    if (frame.timings) timings = frame.timings;
    const err = frameError(frame, whole);
    if (err) { streamError = err; return; }

    const choice = frame.choices?.[0];
    if (!choice) return;
    if (choice.finish_reason) finishReason = choice.finish_reason;

    const d = readDelta(choice.delta || (whole && choice.message));
    if (d.thought) { tick("thinking", d.thought); emitThinking(d.thought); }
    if (d.text) {
      if (ttft === null) ttft = Date.now() - t0;
      const out = think.push(d.text);
      if (out.text || out.reasoning?.trim()) tick(out.text ? "writing" : "thinking", out.text || out.reasoning);
      emitThinking(out.reasoning);
      if (out.text) { reply += out.text; onToken(out.text); }
    }
  });
  if (plan && !streamError) {
    plan.done(`\nassistant\n${reply}`);
    if (timings?.prompt_per_second != null) plan.timed(Number(timings.prompt_per_second), Number(timings.prompt_n) || 0);
    else if (ttfb > 0) plan.timed(plan.readTokens / (ttfb / 1000), plan.readTokens);
  }

  const tail = think.flush();
  emitThinking(tail.reasoning);
  if (tail.text) onToken(tail.text);
  const final = {};
  if (timings) {
    if (timings.prompt_n != null) Object.assign(final, { promptTokens: Number(timings.prompt_n), estimated: false });
    if (timings.prompt_per_second != null) final.ppSpeed = Number(timings.prompt_per_second);
    if (timings.predicted_per_second != null) final.tps = Number(timings.predicted_per_second);
    if (timings.predicted_n != null) Object.assign(final, { tokens: Number(timings.predicted_n), approx: false });
  }
  meter.done(final);
  /* Raised only now, so any text that did arrive before the failure is
     still handed back to the caller and saved. */
  if (streamError) throw apiError({ status: errorStatus(streamError), headers: emptyHeaders }, { error: streamError }, errorFrom(ep, body.model, strict));

  return {
    finishReason,
    sawThinking,
    servedBy,
    ttft,
    ttfb,
    cached: cachedOf(usage),
    /* only OpenRouter reports a price */
    cost: usage && usage.cost != null ? Number(usage.cost) : null,
    tokensIn: usage ? Number(usage.prompt_tokens || 0) : null,
    tokensOut: usage ? Number(usage.completion_tokens || 0) : null,
  };
}

/* ---------- one-shot JSON call, for the card helper ----------
   Same endpoint as the chat, but unstreamed and asked for strict JSON. Models
   like to wrap JSON in ```json fences or add a sentence of preamble no matter
   how firmly you ask them not to, so the response is scrubbed before parsing
   rather than trusted. */
/* The card writer is picked per provider (settings.writerModels, keyed by
   the provider's id), so switching providers never sends an id the new one
   does not have. Settings from before that map existed still read the old
   single writerModel; normalizeData moves it to the OpenRouter slot. */
export function writerModelOf(settings) {
  const p = providerOf(settings);
  const map = settings?.writerModels;
  if (map && typeof map === "object") return (typeof map[p.id] === "string" && map[p.id]) || activeModel(settings);
  return settings?.writerModel || activeModel(settings);
}

/* the settings patch that picks `id` as the writer for the active provider */
export function writerModelPatch(settings, id) {
  return { writerModels: { ...(settings?.writerModels || {}), [providerOf(settings).id]: id } };
}

/* Thinking room on top of the card's own budget, by requested effort. Only
   used when the caller supplies an output budget. */
const JSON_THINK_ROOM = { low: 2000, medium: 4000, high: 8000 };
const JSON_EFFORTS = new Set(["low", "medium", "high"]);

/* whether the card writer asks for thinking: where Nova knows the service's switch */
const writerThinks = (ep, model, settings) =>
  (["google", "openrouter"].includes(ep.src) || (ep.src !== "local" && ownSwitch(ep, model))) && settings.writerThinking !== false;

/* The card writer's output budget. `bodyMax` is what goes on the wire as
   max_tokens (or maxTokens for anthropicRequest, which adds its own room for
   adaptive Claude models); `cap` is the whole allowance, for progress. */
function jsonBudget(settings, opts = {}) {
  const ep = endpointFor(settings);
  const model = writerModelOf(settings);
  const think = settings.writerThinking !== false;
  const thinking = writerThinks(ep, model, settings);
  const adaptive = ep.protocol === "anthropic" && CLAUDE_ADAPTIVE.test(model);
  const effort = JSON_EFFORTS.has(opts.effort) ? opts.effort : null;
  if (!(opts.maxTokens > 0)) {
    const base = Math.max(16000, completionOutputBudget(settings, 8000));
    if (ep.protocol === "anthropic") return { bodyMax: base, cap: base + (adaptive ? think ? 6000 : 2000 : 0), effort: null };
    const room = ep.src === "google" ? googleThinkingRoom(thinking) : thinking || mustThink(ep, model) ? 4000 : 0;
    return { bodyMax: base + room, cap: base + room, effort: null };
  }
  const base = Math.round(opts.maxTokens);
  const wanted = JSON_THINK_ROOM[effort || "medium"];
  if (ep.protocol === "anthropic") {
    /* anthropicRequest adds 6000 when an adaptive model thinks; more effort gets the difference */
    const bodyMax = base + (adaptive && think ? Math.max(0, wanted - 6000) : 0);
    return { bodyMax, cap: bodyMax + (adaptive ? think ? 6000 : 2000 : 0), effort };
  }
  /* a provider that reasons when asked for an effort spends it out of max_tokens too */
  const reasons = thinking || mustThink(ep, model) || (think && effort && (ep.src === "nova-bridge" || EFFORT_MODELS.test(model)));
  const room = ep.src === "google" ? googleThinkingRoom(thinking) : reasons ? wanted : 0;
  const bodyMax = completionOutputBudget(settings, base) + room;
  return { bodyMax, cap: bodyMax, effort };
}

/* `maxTokens` and `effort` ("low" | "medium" | "high") are optional.
   Effort reaches only providers whose
   switch is known here: OpenRouter's reasoning.effort, and reasoning_effort
   for Nova Bridge and OpenAI-format reasoning ids. Gemini keeps its thinking
   flag (it rejects both at once) and Claude decides for itself; for those,
   only the budget changes. */
export function completeJson(opts) {
  const model = writerModelOf(opts.settings);
  return modelActivityRequest(opts, completeJsonRequest, jsonBudget(opts.settings, opts).cap, model);
}

async function completeJsonRequest({ settings, system, user, signal, onReasoning, onProgress, maxTokens, effort }) {
  const budget = jsonBudget(settings, { maxTokens, effort });
  const ep = endpointFor(settings);
  const model = writerModelOf(settings);
  if (!model) throw new Error(noModel(ep));
  const isGoogle = ep.src === "google";
  const isOR = ep.src === "openrouter";

  /* The card writer has its own model setting, falling back to the chat's
     when it is unset. Writing a card is a different job from playing a scene
     — one structured JSON reply where obeying the shape matters more than
     voice — and it is a single request, so a stricter or larger model here
     costs almost nothing over an evening. */

  /* ---------- why this thinks now, when the chat does not ----------

     The chat turns thinking off by default, and that is right: in a scene you
     are waiting on the reply and thinking is time spent before the first word
     appears.

     A card is the opposite. It is one request, it is not a conversation, and
     the work is structural — deciding what a person wants and how that
     conflicts with what they have, then writing it consistently across four
     fields. That is exactly what a reasoning pass is for, and there is nobody
     waiting mid-sentence for it.

     It also stops being dead time: the thinking is streamed to the sheet, so
     the wait shows the character being worked out rather than a spinner. */
  const thinking = writerThinks(ep, model, settings);
  const directive = thinkDirective(model, thinking);
  const sys = directive ? `${directive}\n\n${system}` : system;

  /* Anthropic's format: the same request, its own wire shape. Claude decides
     for itself how much to think, so the switch above only applies to the
     models that have one. */
  if (ep.protocol === "anthropic") {
    let text = "";
    const out = await anthropicRequest({
      ep, model, system: sys, messages: [{ role: "user", content: user }],
      maxTokens: budget.bodyMax, temperature: 0.8, thinking: settings.writerThinking !== false, signal,
      onText: (t) => { text += t; onProgress?.(text.length); },
      onThinking: (t) => onReasoning?.(t),
    });
    return parseJsonReply(text, out?.finishReason);
  }
  if (ep.protocol === "text") {
    let n = 0;
    const out = await helperText({ settings, ep, system: sys, user, maxTokens: budget.bodyMax, temperature: 0.8, signal, json: true, onReasoning, onProgress: (t) => { n += t.length; onProgress?.(n); } });
    return parseJsonReply(out.text, out.finishReason);
  }

  const res = await postChat({
    ep, settings, signal,
    body: {
      model,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      temperature: 0.8,
      /* 2000 was the real ceiling on how much the writer would produce, and
         it was not a deliberate one — it was sized for the old three-field
         card. A detailed character with several openings and example
         dialogue does not fit in it, so the model would either truncate
         mid-JSON (surfacing as "malformed") or, more often, quietly write
         short to stay inside the budget. Writing short to fit is invisible:
         the JSON parses, the card looks fine, and you conclude the model is
         just terse.

         Thinking gets its own allowance on top rather than eating the
         card's, which was the other half of the same bug. */
      max_tokens: budget.bodyMax,
      stream: true,
      ...(isOR ? { reasoning: thinking ? budget.effort ? { effort: budget.effort } : {} : openRouterReasoning(model, false, ep.provider) } : {}),
      ...(ownSwitch(ep, model) ? thinkingFields(ep, model, thinking ? budget.effort || true : mustThink(ep, model) && "low") : {}),
      /* the bridge and OpenAI-format reasoning ids take an effort level; off is the lowest */
      ...(budget.effort && !isOR && !isGoogle && ep.src !== "nanogpt" && (ep.src === "nova-bridge" || EFFORT_MODELS.test(model))
        ? { reasoning_effort: settings.writerThinking !== false ? budget.effort : "low" } : {}),
      ...(isGoogle ? googleThinking(model, thinking) : {}),
    },
  });

  /* Streamed purely so the thinking can be shown while it happens. The JSON
     itself is still assembled whole and parsed once at the end — a partial
     object is not worth trying to render. */
  let text = "";
  let streamError = null;
  let finishReason = null;
  await readFrames(ep, res, (frame, whole) => {
    const err = frameError(frame, whole);
    if (err) { streamError = err; return; }
    const choice = frame.choices?.[0];
    finishReason = choice?.finish_reason ?? finishReason;
    const d = readDelta(choice?.delta || (whole && choice?.message));
    if (d.thought) onReasoning?.(d.thought);
    if (d.text) { text += d.text; onProgress?.(text.length); }
  });
  if (streamError) throw apiError({ status: errorStatus(streamError), headers: emptyHeaders }, { error: streamError }, errorFrom(ep, model));

  return parseJsonReply(text, finishReason);
}

/* The card writer's reply, read through the shared model-JSON reader (src/lib/json.js). The result is the parsed
   object; when the reply was cut off at the token cap, a non-enumerable `truncated` flag says so. A failure is
   a ModelJsonError (`raw`, `reason`) with `truncated` set when the model stopped on length. */
export { repairJsonRequest };
function parseJsonReply(text, finishReason = null) {
  const cut = finishReason === "length";
  try {
    const { value, truncated } = parseModelJson(text, { root: "object" });
    Object.defineProperty(value, "truncated", { value: truncated || cut, enumerable: false, configurable: true });
    return value;
  } catch (e) {
    if (e instanceof ModelJsonError) e.truncated = cut;
    throw e;
  }
}

/* ---------- model lists ----------

   Every provider is asked for its own list. Only what the service itself
   reports is kept: a name, the context size where it gives one, and a price
   only in OpenRouter's per-token shape, which is the one format that can be
   read without guessing. Anything else shows no price rather than a wrong
   one. */

/* OpenRouter's per-token prices, as numbers, or null. Its routers report -1
   for "depends", which is no price at all. */
function readPricing(pr) {
  if (!pr || typeof pr !== "object") return null;
  const i = Number(pr.prompt);
  const o = Number(pr.completion);
  if (!Number.isFinite(i) || !Number.isFinite(o) || i < 0 || o < 0) return null;
  return { prompt: i, completion: o };
}

export async function fetchOpenAIModels(base, key, query = "") {
  const headers = key ? { Authorization: `Bearer ${key}` } : {};
  const res = await send(`${base.replace(/\/+$/, "")}/models${query}`, { headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = new Error(res.status === 401 || res.status === 403 ? "The key was rejected." : unwrapError(data)?.error?.message || `The model list answered with error ${res.status}.`);
    e.status = res.status;
    throw e;
  }
  const rows = Array.isArray(data) ? data : data?.data || data?.models || [];
  return rows
    .filter((m) => m && (m.id || m.name))
    .map((m) => {
      const id = String(m.id || m.name);
      const pricing = readPricing(m.pricing);
      return {
        id,
        name: String(m.name || id).replace(/\s*\(free\)\s*$/i, ""),
        ctx: m.context_length || m.context_window || m.max_model_len || m.max_context_length || null,
        modality: m.architecture?.output_modalities || null,
        input: m.architecture?.input_modalities || null,
        pricing,
        /* the settings its maker recommends, where the service lists them */
        sampler: m.default_parameters || null,
        /* OpenRouter dates the models it is withdrawing */
        expires: m.expiration_date || null,
        /* OpenRouter's thinking control (thinkingControl) */
        reasoning: m.reasoning ? { off: !m.reasoning.mandatory, levels: LEVELS.filter((x) => m.reasoning.supported_efforts?.includes(x)) } : null,
        free: id.endsWith(":free") || (!!pricing && pricing.prompt === 0 && pricing.completion === 0),
      };
    });
}

export function prettyCtx(n) {
  if (!n) return null;
  if (n >= 1000000) return `${Math.round(n / 1000000)}M context`;
  if (n >= 1000) return `${Math.round(n / 1000)}K context`;
  return `${n} context`;
}

/* Everything that reads text and writes only text — which is what a chat
   needs. Embedding, reranking and moderation endpoints are caught by id, and
   image or audio generators by their output where the service says. */
export function textModels(list) {
  return list.filter((m) =>
    !NON_CHAT.test(m.id) &&
    /* half price, but answered within a day rather than now */
    !/:batch$|\(batch\)/i.test(`${m.name || ""} ${m.id}`) &&
    (!m.modality || (m.modality.includes("text") && m.modality.every((x) => x === "text"))) &&
    (!m.input || m.input.includes("text"))
  );
}

/* The live OpenRouter catalogue, fetched once per app session and reused,
   so reopening the picker is instant. Ten minutes is plenty for prices that
   change weekly. It needs no key. */
export const CATALOGUE = new Map();

/* id → what OpenRouter says of its thinking (null: it has none), from the
   catalogue or the list saved on the device; undefined when neither has it. */
const REASONING = new Map();
/* id → the kinds of input a service lists for it */
const INPUTS = new Map();
/* id → the generation settings its service lists for it */
const SAMPLERS = new Map();
/* only OpenRouter's list speaks of thinking; the same id elsewhere says nothing about it */
const learnModels = (list, isOR) => {
  for (const m of list || []) {
    if (isOR && "reasoning" in m) REASONING.set(m.id, m.reasoning);
    if (m.input) INPUTS.set(m.id, m.input);
    if (m.sampler) SAMPLERS.set(m.id, m.sampler);
  }
};
let savedRead = null;
function learnSaved(model, provider) {
  const isOR = provider?.preset === "openrouter";
  if (!provider?.id || savedRead === provider.id || (isOR ? REASONING : INPUTS).has(model)) return;
  savedRead = provider.id;
  learnModels(savedProviderModels(provider), isOR);
}
function catalogueReasoning(model, provider) {
  learnSaved(model, provider);
  return REASONING.get(model);
}

/* One catalogue per kind of model: "text" (what a chat can use), "image" or
   "speech" (exactly what OpenRouter lists for that output). `fresh` asks
   again now. */
export function loadCatalogue(kind = "text", { fresh = false } = {}) {
  const hit = CATALOGUE.get(kind);
  if (!fresh && hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.promise;
  const base = "https://openrouter.ai/api/v1";
  const promise = kind === "text" ? fetchOpenAIModels(base).then(textModels) : fetchOpenAIModels(base, "", `?output_modalities=${encodeURIComponent(kind)}`);
  const entry = { at: Date.now(), promise };
  CATALOGUE.set(kind, entry);
  if (kind === "text") promise.then((l) => learnModels(l, true), () => {});
  promise.catch(() => { if (CATALOGUE.get(kind) === entry) CATALOGUE.delete(kind); });
  return promise;
}

/* The ids this OpenRouter key may use once its account's provider
   preferences, privacy settings and guardrails apply: a Set, or null when it
   cannot be told (no key, a failed call). A refused key throws: the public
   list answers without one, so nothing else would notice. */
export async function fetchAllowedModelIds(key) {
  if (!key) return null;
  let res;
  try { res = await send("https://openrouter.ai/api/v1/models/user", { headers: { Authorization: `Bearer ${key}` } }); } catch { return null; }
  if (res.status === 401) throw Object.assign(new Error("The key was rejected."), { status: 401 });
  if (!res.ok) return null;
  const rows = (await res.json().catch(() => null))?.data;
  return Array.isArray(rows) && rows.length ? new Set(rows.map((m) => m?.id).filter(Boolean)) : null;
}

async function fetchAnthropicModels(base, key, custom) {
  const out = [];
  let after = "";
  for (let page = 0; page < 10; page++) {
    const res = await providerFetch(`${base}/models?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ""}`, { headers: anthropicHeaders(key, custom) });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const e = new Error(res.status === 401 || res.status === 403 ? "The key was rejected." : data?.error?.message || `The model list answered with error ${res.status}.`);
      e.status = res.status;
      throw e;
    }
    for (const m of data?.data || []) {
      out.push({ id: m.id, name: m.display_name || m.id, ctx: m.max_input_tokens || null, pricing: null, free: false });
    }
    if (!data?.has_more || !data?.last_id) break;
    after = data.last_id;
  }
  return out;
}

/* Whether any provider has ever answered with its model list: the setup
   marker (Settings, its Model tab) stays until one has. */
export const SEEN_KEY = "nova-models-seen";
export const modelsSeen = () => { try { return localStorage.getItem(SEEN_KEY) === "1"; } catch { return false; } };
function markModelsSeen() {
  if (modelsSeen()) return;
  try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SEEN_KEY));
}

/* Per provider, keyed on everything that changes the answer, so a new key or
   address asks again. */
const MODEL_LISTS = new Map();

/* The last list each provider gave, kept on the device, so the picker shows
   it at once while the provider is asked again: the OpenRouter catalogue is
   close to a megabyte and took seconds on a cold connection. One record per
   provider and kind; it holds a hash of the address and key, never the key. */
const SAVED_LIST = "nova-models:";
const fingerprint = (provider, kind) => {
  const t = `${provider.base}|${provider.key}|${provider.protocol}|${kind}|${(provider.models || []).join(",")}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
};
export function savedProviderModels(provider, kind = "text") {
  try {
    const rec = JSON.parse(localStorage.getItem(`${SAVED_LIST}${provider.id}:${kind}`) || "null");
    return rec?.fp === fingerprint(provider, kind) && Array.isArray(rec.list) ? Object.assign(rec.list, { syncedAt: rec.at }) : null;
  } catch { return null; }
}
function saveProviderModels(provider, kind, list) {
  try { localStorage.setItem(`${SAVED_LIST}${provider.id}:${kind}`, JSON.stringify({ fp: fingerprint(provider, kind), at: list.syncedAt, list })); } catch { /* full or private: the list is only a head start */ }
}

/* One provider's chat models, for the picker and for "Test connection".
   Custom providers add the ids typed in by hand, first, for servers whose
   own list is missing or incomplete. */
export function fetchProviderModels(provider, { fresh = false, kind = "text" } = {}) {
  if (provider.preset === "nova-bridge" && !bridgeTrusted(provider, provider.base)) return Promise.reject(new Error("Request device access again for the new Bridge address."));
  const pre = presetOf(provider.preset);
  const base = baseOf(provider);
  const key = (provider.key || "").trim();
  const cacheKey = `${provider.id}|${base}|${key}|${provider.protocol}|${kind}`;
  const hit = MODEL_LISTS.get(cacheKey);
  /* the Bridge keeps its own list, so it is asked again soon: a service that was
     slow to answer the first time must not stay missing for ten minutes */
  const ttl = provider.preset === "nova-bridge" ? 60 * 1000 : 10 * 60 * 1000;
  if (!fresh && hit && Date.now() - hit.at < ttl) return hit.promise;

  const name = provider.name || pre.name;
  const load = async () => {
    let list;
    try {
      if (provider.preset === "openrouter") {
        const [all, allowed] = await Promise.all([loadCatalogue(kind, { fresh }), kind === "text" ? fetchAllowedModelIds(key) : null]);
        /* a model the key's account settings rule out is listed, but marked */
        list = allowed ? all.map((m) => (allowed.has(m.id) ? m : { ...m, blocked: true })) : all;
      } else if (kind !== "text") {
        /* pictures and speech: the OpenAI-style list, narrowed by id; a
           server without such a list leaves the ids typed in by hand */
        const pick = kind === "image" ? /image|dall-e|flux|diffusion|sdxl|imagen/i : /tts|speech|voice|audio/i;
        list = provider.protocol === "anthropic" || provider.preset === "google" || provider.preset === "nova-bridge" ? [] : (await fetchOpenAIModels(base, key)).filter((m) => pick.test(m.id));
      } else if (provider.preset === "google") {
        list = (await fetchGoogleModels(key)).map((m) => ({ id: m.id, name: m.name, ctx: m.ctx, sampler: m.sampler, pricing: null, free: false }));
        learnModels(list);
      }
      else if (provider.protocol === "anthropic") list = await fetchAnthropicModels(base, key, provider.preset === "custom");
      else {
        list = textModels(await fetchOpenAIModels(base, key));
        learnModels(list);
      }
    } catch (e) {
      if (e instanceof ProviderAddressError) throw e;
      if (e.status === 401 || e.status === 403) throw new Error(`${name} rejected the key.`);
      if (e.status) throw new Error(`${name}: ${e.message}`);
      throw new Error(unreachable({ src: provider.preset === "custom" && isLocalBase(provider) ? "local" : provider.preset, name }));
    }
    const typed = (provider.models || []).filter((id) => !list.some((m) => m.id === id));
    return Object.assign([...typed.map((id) => ({ id, name: id, ctx: null, pricing: null, free: false })), ...list], { syncedAt: Date.now() });
  };
  const promise = load();
  promise.then((l) => { if (l.length) saveProviderModels(provider, kind, l); if (l.length && kind === "text") markModelsSeen(); }, () => {});
  MODEL_LISTS.set(cacheKey, { at: Date.now(), promise });
  promise.catch(() => MODEL_LISTS.delete(cacheKey));
  return promise;
}

/* ---------- one-shot text, for the memory and scene notes ----------

   The chat's own source and model, thinking off, low temperature by
   default: bookkeeping, where getting the facts right matters. Returns the
   text and whatever usage the provider reported, so the ledger can count it.

   `stream: true` (the chat side jobs) reads the reply as it arrives. Nothing
   is faster end to end, but `onProgress` hears every chunk, so a caller can
   treat its timeout as "silent for too long" rather than "took too long".
   A server that ignores the flag and sends one JSON body is read the old
   way. */

/* OpenAI-format reasoning models that take an effort level; anything else
   could reject the field, so it is sent only to these ids. */
const EFFORT_MODELS = /(^|\/)(o[1-9](-|$)|gpt-[5-9]|gpt-oss)/i;
/* an unclosed one was cut off mid-thought: it goes too, to the end */
const stripThink = (s) => String(s || "").replace(/<(think|thinking|thought)>[\s\S]*?(<\/\1>|$)/gi, "").trim();

export function completionOutputBudget(settings, maxTokens, effort = "inherit") {
  const ep = endpointFor(settings);
  return maxTokens + ((ep.src === "google" || (ep.src === "nova-bridge" && /gemini/i.test(activeModel(settings)))) ? googleThinkingRoom(effort !== "low") : 0);
}

export function completeText(opts) {
  const ep = endpointFor(opts.settings);
  const model = activeModel(opts.settings);
  const maxTokens = opts.maxTokens ?? 900;
  const cap = ep.protocol === "anthropic" ? maxTokens + (CLAUDE_ADAPTIVE.test(model) ? 2000 : 0) : completionOutputBudget(opts.settings, maxTokens, opts.reasoningEffort ?? "low") + helperRoom(ep, model, opts.reasoningEffort ?? "low");
  return modelActivityRequest(opts, completeTextRequest, cap);
}

async function completeTextRequest({ settings, system, user, maxTokens = 900, signal, temperature = 0.3, stream = false, onProgress, onResponse, onReasoning, onStats, reasoningEffort = "low" }) {
  const ep = endpointFor(settings);
  if (!activeModel(settings)) throw new Error(noModel(ep));
  const isGoogle = ep.src === "google";
  const isOR = ep.src === "openrouter";

  const model = activeModel(settings);
  const directive = thinkDirective(model, reasoningEffort === "inherit" || reasoningEffort === "medium" || reasoningEffort === "high");
  const sys = directive ? `${directive}\n\n${system}` : system;
  if (ep.protocol === "anthropic") {
    let text = "";
    const res = await anthropicRequest({
      ep, model, system: sys,
      messages: [{ role: "user", content: user }],
      maxTokens, temperature, thinking: false, signal, cacheSystem: true,
      onText: (t) => { text += t; onProgress?.(t); },
      onThinking: onReasoning,
    });
    return { text: text.trim(), servedBy: res.servedBy, cost: null, tokensIn: res.tokensIn, tokensOut: res.tokensOut, finishReason: res.finishReason || null };
  }
  if (ep.protocol === "text") return helperText({ settings, ep, system: sys, user, maxTokens, temperature, signal, onProgress, onResponse, onReasoning, onStats });
  const body = {
    model,
    messages: [
      { role: "system", content: marksCache(ep, model) ? [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }] : sys },
      { role: "user", content: user },
    ],
    temperature,
    max_tokens: completionOutputBudget(settings, maxTokens, reasoningEffort) + helperRoom(ep, model, reasoningEffort),
    stream: !!stream,
    ...(stream && (isGoogle || ep.preset?.usage) ? { stream_options: { include_usage: true } } : {}),
    /* the bridge otherwise reasons at "medium" with no cap, which turns bookkeeping into minutes */
    ...(ep.src === "nova-bridge" && reasoningEffort !== "inherit" ? { reasoning_effort: reasoningEffort } : {}),
    ...(isOR && reasoningEffort !== "inherit" ? { reasoning: { effort: reasoningEffort } } : {}),
    ...(isGoogle && /gemini/i.test(model) && reasoningEffort !== "inherit" ? { reasoning_effort: reasoningEffort } : {}),
    ...(ownSwitch(ep, model) ? thinkingFields(ep, model, helperThink(ep, model, reasoningEffort)) : {}),
    /* any other OpenAI-format reasoning model thinks at its own default (often "medium") unless told */
    ...(!isOR && !isGoogle && !["nova-bridge", "nanogpt"].includes(ep.src) && reasoningEffort !== "inherit" && EFFORT_MODELS.test(model) ? { reasoning_effort: reasoningEffort } : {}),
  };
  /* the same routing the chat uses, so a busy free endpoint is avoided */
  if (isOR && /:free$/.test(model)) body.provider = { sort: "throughput", allow_fallbacks: true };

  const res = await postChat({ ep, settings, body, signal });
  onResponse?.();
  /* some local servers stream without saying so; only a JSON body is read whole */
  const sse = stream && !!res.body?.getReader && !/json/i.test(res.headers?.get?.("content-type") || "");
  if (!sse) {
    const raw = await res.text().catch(() => "");
    let payload = null;
    try { payload = JSON.parse(raw); } catch {}
    const err = payload && frameError(payload, true);
    if (err) throw apiError({ status: errorStatus(err), headers: emptyHeaders }, { error: err }, errorFrom(ep, model));
    const msg = readDelta(payload?.choices?.[0]?.message);
    const usage = payload?.usage || null;
    if (msg.thought) onReasoning?.(msg.thought);
    if (msg.text) onProgress?.(stripThink(msg.text));
    return {
      text: stripThink(msg.text),
      finishReason: payload?.choices?.[0]?.finish_reason || null,
      servedBy: payload?.model || null,
      cost: usage && usage.cost != null ? Number(usage.cost) : null,
      tokensIn: usage ? Number(usage.prompt_tokens || 0) : null,
      tokensOut: usage ? Number(usage.completion_tokens || 0) : null,
    };
  }

  let text = "", servedBy = null, usage = null, streamError = null, finishReason = null;
  await readFrames(ep, res, (frame, whole) => {
    if (frame.model) servedBy = frame.model;
    if (frame.usage) usage = frame.usage;
    const err = frameError(frame, whole);
    if (err) { streamError = err; return; }
    const choice = frame.choices?.[0];
    if (choice?.finish_reason) finishReason = choice.finish_reason;
    const d = readDelta(choice?.delta || (whole && choice?.message));
    if (d.thought) onReasoning?.(d.thought);
    /* thinking is a sign of life too; it just is not kept */
    if (d.text || d.thought) onProgress?.(d.text);
    text += d.text;
  });
  if (streamError) throw apiError({ status: errorStatus(streamError), headers: emptyHeaders }, { error: streamError }, errorFrom(ep, model));
  return {
    text: stripThink(text),
    finishReason,
    servedBy,
    cost: usage && usage.cost != null ? Number(usage.cost) : null,
    tokensIn: usage ? Number(usage.prompt_tokens || 0) : null,
    tokensOut: usage ? Number(usage.completion_tokens || 0) : null,
  };
}

/* ---------- Anthropic's format ----------

   For Anthropic itself and for any Anthropic-compatible address (relays,
   proxies). Same job as the OpenAI-format path above, in Anthropic's wire
   shape: the system prompt is its own field, the conversation must start on
   a user turn and alternate, and the stream arrives as typed events rather
   than choice deltas. */

const ANTHROPIC_VERSION = "2023-06-01";

/* The browser header is what lets a web page call Anthropic directly; the key
   is the user's own, typed into their own device. A custom relay also gets
   it as a bearer token, which is how most proxies expect it. */
export function anthropicHeaders(key, custom = false) {
  const h = {
    "Content-Type": "application/json",
    "anthropic-version": ANTHROPIC_VERSION,
    "anthropic-dangerous-direct-browser-access": "true",
  };
  if (key) {
    h["x-api-key"] = key;
    if (custom) h.Authorization = `Bearer ${key}`;
  }
  return h;
}

/* Claude models from 4.6 on decide for themselves how much to think and take
   an effort level; the newest refuse temperature and top_p outright. Ids
   that are not Claude's (a relay in front of something else) get neither
   rule and are sent the plain sampler. */
const CLAUDE_ADAPTIVE = /^claude-(fable|mythos|opus-(5|4-[6-9])|sonnet-(5|4-6)|haiku-5)/;

/* What turns a Claude model's thinking off; null for one that always thinks
   and refuses to be told not to (Fable, Mythos, Opus 5.5, Sonnet 5.6 and later). */
const claudeOff = (model) => (/^claude-sonnet-5-5/.test(model) ? { type: "between_tools" }
  : /^claude-(opus-4-[6-9]|sonnet-4-6|(opus|sonnet)-5(-\d{8})?$|haiku-5-5)/.test(model) ? { type: "disabled" } : null);
const CLAUDE_NO_SAMPLING = /^claude-(fable|mythos|opus-(5|4-[78])|sonnet-5|haiku-5)/;

/* OpenAI-shaped messages to Anthropic's: system turns lifted out, same-role
   neighbours merged, and a user turn put first and last where the
   conversation lacks one — a chat usually opens on the character's greeting,
   and a trailing assistant turn would be read as a prefill, which current
   Claude models refuse. */
export function toAnthropicMessages(messages, model, { prefill = false, useSystem = true } = {}) {
  const system = [];
  const out = [];
  const visionSupported = !model || supportsVision(model);

  /* the system messages that open the prompt are the system prompt; one
     further down is an instruction at that point, sent as the user's */
  let opening = useSystem;
  for (const m of messages) {
    if (!m) continue;
    if (m.role === "system" && opening) {
      const text = typeof m.content === "string" ? m.content.trim() : "";
      if (text) system.push(text);
      continue;
    }
    opening = false;
    const role = m.role === "assistant" ? "assistant" : "user";
    let content;

    if (Array.isArray(m.content)) {
      content = m.content;
    } else if (m.images && m.images.length > 0) {
      if (!visionSupported) {
        const fallbacks = m.images.map((img) => "[Attached image: " + (typeof img === "string" ? "image" : img.name || "image") + "]");
        content = m.content ? m.content + "\n" + fallbacks.join("\n") : fallbacks.join("\n");
      } else {
        content = [
          ...(String(m.content || "").trim() ? [{ type: "text", text: m.content }] : []),
          ...m.images.map((img) => {
            const match = (img.url || img).match(/^data:([^;]+);base64,(.+)$/);
            return match
              ? { type: "image", source: { type: "base64", media_type: match[1], data: match[2] } }
              : { type: "text", text: "[Image attached]" };
          }),
        ];
      }
    } else {
      content = typeof m.content === "string" ? m.content.trim() : (m.content || "");
    }
    if (typeof content === "string" && content) content = namedText(m, content);
    else if (Array.isArray(content) && content[0]?.type === "text" && content[0].text) content = [{ ...content[0], text: namedText(m, content[0].text) }, ...content.slice(1)];

    if (!content || (typeof content === "string" && !content.trim()) || (Array.isArray(content) && !content.length)) {
      continue;
    }

    const last = out[out.length - 1];
    if (last && last.role === role) {
      if (Array.isArray(last.content) || Array.isArray(content)) {
        const toParts = (c) => Array.isArray(c) ? c : [{ type: "text", text: String(c || "") }];
        last.content = [...toParts(last.content), ...toParts(content)];
      } else {
        last.content += "\n\n" + content;
      }
    } else {
      out.push({ role, content });
    }
  }
  if (!out.length || out[0].role !== "user") out.unshift({ role: "user", content: "(The scene begins.)" });
  /* A closing assistant turn is a prefill, which the model carries on from;
     the newest models refuse one, so there it waits behind a user turn. */
  if (out[out.length - 1].role !== "user" && (!prefill || CLAUDE_ADAPTIVE.test(model || ""))) out.push({ role: "user", content: "(Continue.)" });
  return { system: system.join("\n\n"), messages: out };
}

const ANTHROPIC_STOP = { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", refusal: "content_filter" };

/* The sampler fields Anthropic takes: none at all on the newest models,
   and a temperature no higher than 1 on the rest. */
function anthropicSampling(model, { temperature, topP, topK }) {
  const out = {};
  if (CLAUDE_NO_SAMPLING.test(model)) return out;
  if (temperature != null) out.temperature = Math.min(1, temperature);
  if (topP != null) out.top_p = topP;
  if (topK > 0) out.top_k = Math.round(topK);
  /* Claude refuses the two together, and a top_p of 1 does nothing */
  if (/claude/i.test(model) && topP != null) delete out[topP < 1 ? "temperature" : "top_p"];
  return out;
}

/* One streamed request in Anthropic's format. Text and thinking are handed
   out as they arrive; the result has the same shape streamChat returns. */
export async function anthropicRequest({ ep, model, system = "", messages, maxTokens, temperature, topP, topK, thinking, signal, onText, onThinking, cacheSystem = false, prefill = false, useSystem = true, meter }) {
  const conv = toAnthropicMessages(messages, model, { prefill: prefill && !thinking, useSystem });
  const sys = [system, conv.system].filter(Boolean).join("\n\n");
  const adaptive = CLAUDE_ADAPTIVE.test(model);
  const body = {
    model,
    /* thinking on these models counts against the cap, so it gets room */
    max_tokens: maxTokens + claudeRoom(model, thinking),
    messages: conv.messages,
    stream: true,
  };
  /* a long system prompt sent again and again is marked for the prompt cache */
  if (sys) body.system = cacheSystem ? [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }] : sys;
  Object.assign(body, anthropicSampling(model, { temperature, topP, topK }));
  /* On: think as much as it likes, with a readable summary for the thinking
     panel. Off: the lowest effort, and no thinking where the model allows it. */
  if (adaptive) {
    if (thinking) body.thinking = { type: "adaptive", display: "summarized" };
    else if (claudeOff(model)) body.thinking = claudeOff(model);
    if (!thinking || typeof thinking === "string") body.output_config = { effort: thinking || "low" };
  }

  const custom = ep.preset.id === "custom";
  const t0 = Date.now();
  let ttfb = null;
  let ttft = null;
  let res;
  try {
    res = await providerFetch(`${ep.base}/messages`, { method: "POST", signal, headers: anthropicHeaders(ep.key, custom), body: JSON.stringify(body) });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    if (e instanceof ProviderAddressError) throw e;
    throw new Error(unreachable(ep));
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    let payload = null;
    try { payload = JSON.parse(raw); } catch {}
    throw providerError(res, payload, { name: ep.name, model });
  }

  meter?.accepted();

  let finishReason = null;
  let sawThinking = false;
  let servedBy = null;
  let tokensIn = null;
  let tokensOut = null;
  let cached = null;
  let streamError = null;

  const usageIn = (u = {}) => Number(u.input_tokens || 0) + Number(u.cache_read_input_tokens || 0) + Number(u.cache_creation_input_tokens || 0);
  const say = (d) => {
    if (d.text) {
      if (ttft === null) ttft = Date.now() - t0;
      onText?.(d.text);
    } else if (d.thinking) {
      sawThinking = true;
      onThinking?.(d.thinking);
    }
  };
  await readFrames(ep, res, (ev, whole) => {
    if (ttfb === null) ttfb = Date.now() - t0;
    if (ev.type === "message_start") {
      servedBy = ev.message?.model || null;
      tokensIn = usageIn(ev.message?.usage);
      cached = ev.message?.usage?.cache_read_input_tokens ?? null;
      if (tokensIn) meter?.server({ promptTokens: tokensIn, estimated: false, readTokens: tokensIn - (cached || 0) });
    } else if (ev.type === "content_block_delta") {
      if (["text_delta", "thinking_delta"].includes(ev.delta?.type)) say(ev.delta);
    } else if (ev.type === "message_delta") {
      if (ev.delta?.stop_reason) finishReason = ANTHROPIC_STOP[ev.delta.stop_reason] || ev.delta.stop_reason;
      if (ev.usage?.output_tokens != null) tokensOut = Number(ev.usage.output_tokens);
    } else if (ev.type === "error" || ev.error) {
      streamError = ev.error || { message: "The stream ended with an error." };
    } else if (whole && ev.type === "message") {
      servedBy = ev.model || null;
      tokensIn = usageIn(ev.usage);
      cached = ev.usage?.cache_read_input_tokens ?? null;
      tokensOut = Number(ev.usage?.output_tokens || 0);
      finishReason = ANTHROPIC_STOP[ev.stop_reason] || ev.stop_reason || null;
      for (const part of ev.content || []) say(part);
    }
  });

  if (streamError) {
    const status = streamError.type === "overloaded_error" ? 529 : errorStatus(streamError);
    throw providerError({ status, headers: emptyHeaders }, { error: streamError }, { name: ep.name, model });
  }
  if (finishReason === "model_context_window_exceeded") throw new Error(`The chat filled all the context ${short(model)} has, so the reply was cut off. Lower Context window in Settings, or pick a model with a larger one.`);

  return { finishReason, sawThinking, servedBy, ttft, ttfb, cost: null, cached, tokensIn, tokensOut };
}

/* The chat's reply in Anthropic's format, from the same style settings the
   OpenAI-format path reads. */
function streamAnthropic({ settings, ep, messages, onToken, onReasoning, signal, meter }) {
  const style = genParams(settings);
  const tuned = style.tuned;
  return anthropicRequest({
    ep,
    model: activeModel(settings),
    messages,
    maxTokens: style.max_tokens,
    temperature: style.temperature,
    topP: tuned ? tuned.top_p : null,
    topK: tuned ? tuned.top_k : 0,
    thinking: thinkingFor(settings),
    signal,
    onText: onToken,
    onThinking: onReasoning,
    prefill: true,
    cacheSystem: true,
    useSystem: usesSystem(settings),
    meter,
  });
}

/* ---------- Gemini, in Google's own format ----------

   The way SillyTavern talks to AI Studio: the native streamGenerateContent,
   not the OpenAI-style endpoint, because only here can Google's safety
   filters be switched off. Left on, they end a roleplay reply halfway or
   send back nothing at all. The opening system messages are the system
   instruction (Gemma has none: they lead the first turn), the rest turns of
   "user" and "model", neighbours of one role joined. */
export const GEMINI_SAFETY = ["HARASSMENT", "HATE_SPEECH", "SEXUALLY_EXPLICIT", "DANGEROUS_CONTENT", "CIVIC_INTEGRITY"]
  .map((c) => ({ category: `HARM_CATEGORY_${c}`, threshold: "OFF" }));

/* The Gemini models that refuse a closing model turn (a prefill) and a sampler. */
const NEW_GEMINI = /gemini-(3\.[6-9]-flash|3\.5-flash-lite|[4-9]|helium)/;
/* The Gemini 3 models that take "minimal", the nearest to off; the rest go no lower than "low". */
const GEMINI_MINIMAL = /gemini-3(\.[56])?-flash|gemini-3[.\d]*-flash-lite/;

export function toGoogleContents(messages, model = "", { useSystem = true } = {}) {
  const sys = [];
  const contents = [];
  const gemma = /gemma/i.test(model);
  let opening = !gemma && useSystem;
  /* where a closing model turn is refused it goes as the user's, as SillyTavern sends it */
  const noPrefill = NEW_GEMINI.test(model);
  const lastAt = messages.findLastIndex((m) => m && (String(m.content ?? "").trim() || m.images?.length));
  messages.forEach((m, i) => {
    const raw = typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || "").join("") : String(m.content ?? "");
    /* the last message always stays a turn, as SillyTavern keeps one */
    if (m.role === "system" && opening && i < lastAt) { if (raw.trim()) sys.push(raw.trim()); return; }
    opening = false;
    const text = raw.trim() ? namedText(m, raw) : raw;
    const role = m.role === "assistant" && !(noPrefill && i === lastAt) ? "model" : "user";
    const parts = text.trim() ? [{ text }] : [];
    for (const img of m.images || []) {
      const hit = String(typeof img === "string" ? img : img?.url || "").match(/^data:([^;]+);base64,(.+)$/);
      if (hit) parts.push({ inlineData: { mimeType: hit[1], data: hit[2] } });
    }
    if (!parts.length) return;
    const prev = contents.at(-1);
    if (prev?.role === role) {
      const t = parts[0].text != null ? prev.parts.find((p) => typeof p.text === "string") : null;
      if (t) { t.text += `\n\n${parts[0].text}`; prev.parts.push(...parts.slice(1)); } else prev.parts.push(...parts);
    } else contents.push({ role, parts });
  });
  if (!contents.length) contents.push({ role: "user", parts: [{ text: PLACEHOLDER }] });
  return { contents, system: sys.join("\n\n") };
}

/* Thinking, as SillyTavern sets it: only for the models known to take the
   setting, the lowest it goes when off, the model's own choice when on. */
export function googleThinkingConfig(model, on) {
  const m = String(model || "");
  const known = /^gemini-2\.5-(flash|pro)/.test(m) && !/-image/.test(m) || /^gemini-3[.\d]*-(flash|pro)/.test(m);
  if (!known && typeof on === "string" && /gemini-([4-9]|helium|flash|pro)/.test(m) && !/-image/.test(m)) return { includeThoughts: true, thinkingLevel: on };
  if (!known) return /gemini-(\d|flash|pro|helium)/.test(m) && !/gemini-(1|2\.0)/.test(m) && on ? { includeThoughts: true } : null;
  if (on === true) return { includeThoughts: true };
  if (on) return { includeThoughts: true, ...(/gemini-2/.test(m) ? { thinkingBudget: { low: 1024, medium: 4096, high: 8192 }[on] } : { thinkingLevel: on }) };
  if (/gemini-3[.\d]*-pro/.test(m)) return { includeThoughts: false, thinkingLevel: "low" };
  if (/gemini-3[.\d]*-flash/.test(m)) return { includeThoughts: false, thinkingLevel: GEMINI_MINIMAL.test(m) ? "minimal" : "low" };
  if (/pro/.test(m)) return { includeThoughts: false, thinkingBudget: 128 };
  return { includeThoughts: false, thinkingBudget: 0 };
}

const GOOGLE_STOP = { STOP: "stop", MAX_TOKENS: "length", SAFETY: "content_filter", PROHIBITED_CONTENT: "content_filter", BLOCKLIST: "content_filter", SPII: "content_filter", RECITATION: "content_filter", OTHER: "content_filter" };

async function streamGoogle({ settings, ep, messages, onToken, onReasoning, signal, meter }) {
  const style = genParams(settings);
  const tuned = style.tuned;
  const model = activeModel(settings).replace(/^models\//, "");
  const thinking = thinkingFor(settings);
  const { contents, system } = toGoogleContents(messages, model, { useSystem: usesSystem(settings) });
  const generationConfig = { candidateCount: 1, maxOutputTokens: style.max_tokens + thinkingRoom(ep, model, thinking) };
  if (!NEW_GEMINI.test(model)) {
    generationConfig.temperature = style.temperature;
    if (tuned) {
      generationConfig.topP = tuned.top_p;
      if (tuned.top_k > 0) generationConfig.topK = Math.round(tuned.top_k);
    }
  }
  const tc = googleThinkingConfig(model, thinking);
  if (tc) generationConfig.thinkingConfig = tc;
  const body = { contents, safetySettings: GEMINI_SAFETY, generationConfig };
  if (system) body.systemInstruction = { parts: [{ text: system }] };

  const base = ep.base.replace(/\/openai$/, "");
  const t0 = Date.now();
  let ttfb = null, ttft = null;
  let res;
  try {
    res = await send(`${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": ep.key },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === "AbortError" || e instanceof ProviderAddressError) throw e;
    throw new Error(unreachable(ep));
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    let payload = null;
    try { payload = JSON.parse(raw); } catch {}
    throw googleError(res, payload, model);
  }
  meter.accepted();
  let finishReason = null, blocked = null, sawThinking = false, servedBy = null, usage = null, streamError = null;
  await readFrames(ep, res, (f) => {
    if (ttfb === null) ttfb = Date.now() - t0;
    if (f.error) { streamError = f.error; return; }
    if (f.modelVersion) servedBy = f.modelVersion;
    if (f.usageMetadata) usage = f.usageMetadata;
    if (f.promptFeedback?.blockReason) blocked = f.promptFeedback.blockReason;
    const c = f.candidates?.[0];
    if (!c) return;
    if (c.finishReason) finishReason = GOOGLE_STOP[c.finishReason] || c.finishReason;
    for (const p of c.content?.parts || []) {
      if (typeof p.text !== "string" || !p.text) continue;
      if (p.thought) { sawThinking = true; onReasoning?.(p.text); continue; }
      if (ttft === null) ttft = Date.now() - t0;
      onToken(p.text);
    }
    const u = f.usageMetadata;
    if (u?.promptTokenCount) meter.server({ promptTokens: u.promptTokenCount, estimated: false, ...(u.candidatesTokenCount ? { tokens: u.candidatesTokenCount } : {}), ...(u.thoughtsTokenCount ? { thinkTokens: u.thoughtsTokenCount } : {}) });
  });
  if (streamError) throw googleError({ status: errorStatus(streamError) }, { error: streamError }, model);
  if (blocked) throw new Error(`Google blocked the prompt (${blocked}) before the model saw it. Something in the chat or the preset tripped its filter; edit it out, or use another model.`);
  return {
    finishReason, sawThinking, servedBy, ttft, ttfb, cost: null,
    cached: usage?.cachedContentTokenCount ?? null,
    tokensIn: usage ? Number(usage.promptTokenCount || 0) : null,
    tokensOut: usage ? Number(usage.candidatesTokenCount || 0) + Number(usage.thoughtsTokenCount || 0) : null,
  };
}

/* ---------- text completion ----------

   A local server picked as "Text completion" gets one string written with
   the provider's instruct template (instruct.js) at /completions, the way
   SillyTavern's Text Completion connection sends it. The sampler is the
   same as the chat path's, local names included. */
async function streamTextCompletion({ settings, ep, messages, onToken, onReasoning, onStats, signal, names, until }) {
  const style = genParams(settings);
  const thinking = !!serverThinking(settings) && canThink(textTemplateOf(ep.provider));
  const sampler = samplerBody(style, ep);
  sampler.max_tokens += writesNotes(settings) || thinking ? replyRoom(ep, settings) : 0;
  return localTextRequest({
    settings, ep, messages, names, signal, onToken, onReasoning, onStats,
    sampler, thinking, until,
  });
}

/* A server that keeps the prompt it last read only has to read what comes
   after the part it knows. So the next turn's prompt can be read ahead, up
   to `until` (the text standing where the next message will go), and the
   reply then starts after reading that message alone. */
export function canReadAhead(settings) {
  const ep = endpointFor(settings);
  return ep.src === "local" && ep.protocol === "text" && ["koboldcpp", "llama.cpp"].includes(localServerOf(ep.base)?.kind);
}
export function readAhead({ settings, messages, until, names, signal }) {
  const ep = endpointFor(settings);
  return streamTextCompletion({ settings, ep, messages: postProcess(messages, promptProcessingFor(settings, ep)), names, signal, until, onToken: () => {} });
}

/* The template a text-completion provider uses: the one picked, or, for a
   local server left on automatic, the one its loaded model's name points to. */
export function textTemplateOf(provider) {
  if (isLocalBase(provider) && provider.instructAuto !== false) {
    const info = localServerOf(baseOf(provider));
    const name = info?.template || templateForModel(info?.model);
    const t = name && INSTRUCT_TEMPLATES.find((x) => x.name === name);
    if (t) return t;
  }
  return templateOf(provider);
}

/* A helper's request (summary, tracker, card writer) on a text-completion
   server: the same path as a reply, as SillyTavern sends its background
   prompts, with the helper's own length and temperature and no thinking. */
/* The penalties that keep prose from repeating also wear down the quotes,
   brackets and keys a structured answer has to repeat, and the names and
   numbers a note has to copy ("38 to 43" came back in Hindi digits). Notes
   are the requests at a low temperature. */
const NO_PENALTIES = { rep_pen: 1, repetition_penalty: 1, dry_multiplier: 0, frequency_penalty: 0, presence_penalty: 0 };
async function helperText({ settings, ep, system, user, maxTokens, temperature, signal, json = /\bJSON\b/.test(system), onProgress, onResponse, onReasoning, onStats }) {
  let text = "";
  const sampler = { ...samplerBody(genParams(settings), ep), temperature, max_tokens: maxTokens, ...((json || temperature < 0.5) && NO_PENALTIES) };
  const res = await localTextRequest({
    settings, ep, signal, onReasoning, onStats, sampler,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    onToken: (t) => { if (!text) onResponse?.(); text += t; onProgress?.(t); },
  });
  return { text: stripThink(text).trim(), finishReason: res.finishReason || null, servedBy: null, cost: null, tokensIn: res.tokensIn, tokensOut: res.tokensOut };
}

/* One text-completion request, for a reply or a helper (summary, tracker,
   card writer), written with the provider's template and sent the way
   SillyTavern sends KoboldCpp. Reports its stage as it goes through
   onStats: reading the prompt, thinking, writing, with tokens and speed. */
async function localTextRequest({ settings, ep, messages, names, signal, onToken, onReasoning, onStats, sampler, thinking = false, until }) {
  const model = activeModel(settings);
  const local = ep.src === "local";
  const tpl = textTemplateOf(ep.provider);
  const { prompt: whole, stop, inThought } = renderInstruct(postProcess(messages, "merge"), tpl, names || {}, { thinking });
  /* the space before the mark belongs to the next message's first token */
  const ahead = until && whole.slice(0, Math.max(0, whole.indexOf(until))).trimEnd();
  if (until && !ahead) return;
  /* KoboldCpp puts an empty thought at the very start of a Gemma 4 prompt that
     has no thought mark (gpttype_adapter.cpp), and then nothing it kept fits.
     A read-ahead stops before the reply's mark, so it ends on one of its own. */
  const prompt = until ? ahead + (tpl.reasoning_off?.startsWith("<|channel>") ? "<|channel>" : "") : whole;
  let body = { model, prompt, stream: true, ...sampler };
  if (local) body = { ...koboldBody(body, settings?.bannedPhrases), genkey: uid() };
  /* 0 is the whole context to KoboldCpp but switches DRY off in llama.cpp */
  if (local && localServerOf(ep.base)?.kind === "llama.cpp" && !body.dry_penalty_last_n) delete body.dry_penalty_last_n;
  /* KoboldCpp drops the start of a prompt that leaves no room for the reply,
     and the start is the card: the reply gets what the context has left,
     by the server's own count (a guess from characters runs high and
     starved replies to the floor) */
  const ctx = local ? localServerOf(ep.base)?.ctx : null;
  const counted = local && !until ? await countLocalTokens(ep.base, ep.key, prompt) : null;
  if (ctx && counted > ctx - 128) throw new Error(`This chat does not fit your server's ${Math.round(ctx / 1024)}K context. Load the model with a larger context and try again.`);
  const promptTokens = counted || Math.ceil(prompt.length / 3);
  if (ctx && body.max_tokens) body.max_tokens = Math.max(128, Math.min(body.max_tokens, ctx - promptTokens - 8));
  if (until) body.max_tokens = 1;
  if (stop.length) body.stop = stop;
  const headers = { "Content-Type": "application/json" };
  if (ep.key) headers.Authorization = `Bearer ${ep.key}`;
  const onAbort = () => koboldAbort(ep, headers, body.genkey);
  if (local) signal?.addEventListener("abort", onAbort, { once: true });
  /* how long the prompt should take, from the server's last measured speed */
  const total = counted || Math.round(prompt.length / 3.6);
  const plan = local ? planRead(ep.base, prompt, total) : null;
  const meter = createMeter(onStats, { promptTokens: total, estimated: !counted, readTokens: plan?.readTokens, ppSpeed: plan?.ppSpeed || 0, exact: local, key: local ? "" : `${ep.base} ${model}`, uploadMs: local ? 400 : 1500 });
  if (local && tellsProgress(ep.base)) Object.assign(body, { return_progress: true, timings_per_token: true });
  try {
    let reply = "";
    const res = await readTextCompletion({
      ep, settings, body, headers, model, signal, onReasoning, inThought, meter,
      onToken: (t) => { if (!reply) plan?.done(); reply += t; onToken(t); },
    });
    meter.done();
    /* a read-ahead's one token is thrown away */
    plan?.done(until ? "" : reply);
    if (local && !until) fetchLocalPerf(ep.base, ep.key).then((perf) => {
      plan.timed(perf?.ppSpeed || plan.readTokens * 1000 / (res.ttfb || Infinity), plan.readTokens);
      if (perf) meter.done({ ...(perf.promptTokens ? { promptTokens: perf.promptTokens } : {}), ...(perf.speed ? { tps: perf.speed } : {}), ppSpeed: perf.ppSpeed });
    });
    return res;
  } finally {
    meter.stop();
    signal?.removeEventListener("abort", onAbort);
  }
}

async function readTextCompletion({ ep, settings, body, headers, model, signal, onToken, onReasoning, inThought = false, meter = null }) {
  const t0 = Date.now();
  let ttfb = null, ttft = null;
  let res;
  try {
    res = await sendTo(ep, settings, "/completions", { method: "POST", signal, headers, body: JSON.stringify(body) });
  } catch (e) {
    if (e.name === "AbortError" || e instanceof ProviderAddressError) throw e;
    throw new Error(unreachable(ep));
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    let payload = null;
    try { payload = JSON.parse(raw); } catch {}
    throw apiError(res, payload, errorFrom(ep, model));
  }
  const think = makeThinkFilter({ inside: inThought });
  let finishReason = null, sawThinking = false, usage = null, streamError = null;
  meter?.accepted();
  let stage = "";
  const emit = (t) => {
    const out = think.push(t);
    /* a piece held back as a possible tag brings neither, so the stage stays as it is */
    stage = out.text ? "writing" : out.reasoning?.trim() ? "thinking" : stage;
    if (stage) meter?.out(stage, out.text || out.reasoning);
    /* Gemma 4's empty thought channel leaves a bare newline: not thinking */
    if (out.reasoning && (sawThinking || out.reasoning.trim())) { sawThinking = true; onReasoning?.(out.reasoning); }
    if (out.text) { if (ttft === null) ttft = Date.now() - t0; onToken(out.text); }
  };
  await readFrames(ep, res, (f, whole) => {
    if (meter) serverFrame(meter, f);
    if (f.prompt_progress && !(f.choices?.[0]?.text ?? f.content)) return;
    if (ttfb === null) ttfb = Date.now() - t0;
    if (f.usage) usage = f.usage;
    const err = frameError(f, whole);
    if (err) { streamError = err; return; }
    const c = f.choices?.[0];
    if (c?.finish_reason) finishReason = c.finish_reason;
    const text = c?.text ?? c?.delta?.content ?? f.content ?? "";
    if (text) emit(text);
  });
  const tail = think.flush();
  if (tail.reasoning && (sawThinking || tail.reasoning.trim())) { sawThinking = true; onReasoning?.(tail.reasoning); }
  if (tail.text) onToken(tail.text);
  if (streamError) throw apiError({ status: errorStatus(streamError), headers: emptyHeaders }, { error: streamError }, errorFrom(ep, model));
  return {
    finishReason, sawThinking, servedBy: null, ttft, ttfb, cost: null, cached: cachedOf(usage),
    tokensIn: usage ? Number(usage.prompt_tokens || 0) : null,
    tokensOut: usage ? Number(usage.completion_tokens || 0) : null,
  };
}
