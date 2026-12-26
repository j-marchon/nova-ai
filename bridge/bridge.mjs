import { createDeviceAccess } from "./bridge-devices.mjs";
/* ============================================================
   Nova Bridge — Unified Subscription-to-OpenAI Gateway
   ============================================================
   Turns Google Antigravity (through the agy CLI, headless), Claude
   Pro/Max (through Claude Code on this computer), ChatGPT Plus/Pro (Codex)
   subscriptions, the Gemini app (gemini.google.com, chat only) and Hoplite
   (through its CLI) into one
   OpenRouter-compatible endpoint at http://localhost:5005/v1.

   - Claude and Antigravity run their own official CLI; the others sign in the way their official tool does
   - Nova's whole system prompt goes into the upstream's own system field (Antigravity: inside its one prompt)
   - Tokens refresh by themselves; existing CLI sign-ins are picked up

   Signing in and out happens in the Bridge window (or with the Bridge key).
   Chatting needs an approved device: Nova on this computer is approved as it
   asks, a phone shows a code to approve in the window. Only this computer
   and devices on the same local network are answered at all, and a device
   approved on one network is not served from another.

   Environment:
     PORT                  default 5005
     NOVA_BRIDGE_KEY        administrator key (the Bridge window makes one)
     NOVA_BRIDGE_LAN        set to 0 to answer this computer only
     NOVA_BRIDGE_ORIGINS    comma-separated exact browser origins
     NOVA_BRIDGE_CLAUDE_BIN the Claude Code program, if not found by itself
     NOVA_BRIDGE_TIMEOUT   seconds an upstream may stay silent (default 180)
     NOVA_BRIDGE_AGY_BIN   a Node script to run instead of agy (tests)
     NOVA_BRIDGE_HOPLITE_BIN      a Node script to run instead of hoplite (tests)
     NOVA_BRIDGE_HOPLITE_PROJECT  the Hoplite project id, if its CLI asks for one
     NOVA_BRIDGE_GEMINI_UA User-Agent sent to the Gemini app
     NOVA_BRIDGE_GEMINI_CONCURRENCY  replies the Gemini app may write at once (2)
     NOVA_BRIDGE_GEMINI_DELETE       set to 0 to keep each chat in the
                                     Gemini history after its reply
   ============================================================ */

import http from "node:http";
import { isIP } from "node:net";
import dgram from "node:dgram";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { exec, execFile } from "node:child_process";
import { forgetGeminiBrowser, getGeminiCookies, learnGeminiModels } from "./gemini-cookies.mjs";
import { GeminiWebSession, httpsRequest, parseCookieInput } from "./gemini-web.mjs";
import { agyChat, agyCredential, agyCredentialEmail, agyModels, agySignInWindow, agyStatus, agyUsage, agyUseCredential } from "./agy-cli.mjs";
import { claudeChat, claudeLogin, claudeModels, claudeStatus, claudeUseConfig } from "./claude-code.mjs";
import { INSTALL as HOPLITE_INSTALL, hopliteArchive, hopliteBinary, hopliteChat, hopliteKey, hopliteLastStatus, hopliteLogin, hopliteMissing, hopliteModels, hopliteSetup, hopliteStatus, hopliteUsage, hopliteUseKey } from "./hoplite-cli.mjs";
import { cacheKey, findThread, keepThread, notesInline, resumePrompt, threadView } from "./threads.mjs";
import { parseZedLine, zedAccount, zedChat, zedModels, zedSignIn } from "./zed.mjs";
import { CLIS, cliChat, cliDeleteSession, cliInstalled, cliModels, kiloProfile, kiloSignIn } from "./opencode-cli.mjs";
import {
  PROVIDER_IDS,
  SUBSCRIPTION_MODELS,
  SUBSCRIPTION_PROVIDERS,
  estimateTokens,
  extractChatGptAccountId,
  jwtExpiry,
  modelEntry,
  parseJwtClaims,
  nextPacificMidnight,
  pacificDay,
  parseCodexSseLine,
  parseGoogleCodeAssistSseLine,
  parseOpenAISseLine,
  resolveSubscriptionModel,
  summarizeQuota,
  toCodexResponsesPayload,
  toClaudeCodePrompt,
  servedModelMatches,
  isGeminiRefusal,
  toGeminiWebPrompt,
  cleanGeminiWebReply,
  toGoogleCodeAssistPayload,
} from "../src/lib/subBridge.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = process.env.NOVA_BRIDGE_HOME || os.homedir();
const AUTH_FILE = process.env.NOVA_BRIDGE_AUTH_FILE || path.join(HERE, "..", ".nova-bridge-auth.json");
const deviceAccess = createDeviceAccess(AUTH_FILE + ".devices");
const deviceReplies = new Map();
const subscriptionReplies = new Map();
const PORT = Number(process.env.PORT) || 5005;
const KEY = String(process.env.NOVA_BRIDGE_KEY || "").trim();
const LAN = process.env.NOVA_BRIDGE_LAN !== "0";
const IDLE_MS = (Number(process.env.NOVA_BRIDGE_TIMEOUT) || 180) * 1000;
const PLATFORM = process.platform === "win32" ? "windows" : process.platform;
const ARCH = process.arch === "x64" ? "amd64" : process.arch;
const OPENAI_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
/* the Codex backend lists no models to clients it thinks are too old */
const CODEX_VERSION = "1.0.0";

/* An upstream failure, with the HTTP status Nova should see. */
class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const notConnected = (name) => new UpstreamError(`${name} is not connected. Connect it in Nova → Settings → Connection.`, 401);

/* ---------- Credential store ----------

   .nova-bridge-auth.json at the repo root, one entry per provider.
   `skipCli` lists providers signed out here, so their CLI sign-in is not
   picked up again straight away. */

/* why the saved sign-ins are gone, for the Bridge window */
let storeProblem = "";

function loadStore() {
  let store = { antigravity: null, claude: null, openai: null, "gemini-web": null, hoplite: null, zed: null, opencode: null, kilo: null, skipCli: [] };
  try {
    if (fs.existsSync(AUTH_FILE)) {
      const raw = fs.readFileSync(AUTH_FILE, "utf8");
      let saved = {};
      try {
        saved = JSON.parse(raw);
        if (!saved || typeof saved !== "object") throw new Error("not a store");
      } catch {
        /* only a damaged file is set aside: one that cannot be read right now still throws */
        saved = {};
        fs.renameSync(AUTH_FILE, `${AUTH_FILE}.broken`);
        storeProblem = "The sign-in file was damaged and was set aside. Sign in to your services again.";
        console.error(storeProblem);
      }
      /* sign-ins of channels since removed (the Gemini CLI, kept as "gemini"
         and before that "google") */
      delete saved.gemini;
      delete saved.google;
      delete saved.anthropic;
      /* GitHub Copilot, replaced by Claude */
      delete saved.copilot;
      store = { ...store, ...saved };
    }
  } catch (e) {
    throw new Error("Could not read the Bridge sign-in file. Restore it from a private backup.");
  }
  if (!Array.isArray(store.skipCli)) store.skipCli = [];
  if (!store.reserves || typeof store.reserves !== "object") store.reserves = {};
  return store;
}

function saveStore() {
  try {
    /* written whole beside it, then swapped in: a crash or full disk never leaves half a file */
    fs.writeFileSync(`${AUTH_FILE}.tmp`, JSON.stringify(authStore, null, 2), { mode: 0o600 });
    fs.renameSync(`${AUTH_FILE}.tmp`, AUTH_FILE);
    /* an older leftover .tmp may have a looser mode */
    try { fs.chmodSync(AUTH_FILE, 0o600); } catch {}
  } catch (e) {
    console.error("Failed to save auth store:", e.message);
  }
}

const readJson = (p) => {
  try {
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
  } catch {
    return null;
  }
};

const CODEX_AUTH = () => path.join(process.env.CODEX_HOME || path.join(HOME, ".codex"), "auth.json");

/* Pick up an existing Codex CLI sign-in, so someone already signed in there
   works at once. (Claude Code is never picked up by itself: connecting it
   goes through the warning in the Bridge window.) */
function autoDiscoverCliCredentials() {
  const skip = new Set(authStore.skipCli);
  let changed = false;

  /* Codex rotates refresh tokens: a copy refreshed here would sign the Codex
     CLI out. So the CLI's file is used in place and written back on refresh. */
  if (!authStore.openai && !skip.has("openai")) {
    const t = readJson(CODEX_AUTH())?.tokens;
    if (t?.refresh_token) {
      authStore.openai = { source: "codex-cli" };
      changed = true;
    }
  }

  if (changed) saveStore();
}

/* Antigravity is the agy program on this computer, run headless: the Bridge
   keeps no token of it. A sign-in an older Bridge copied is dropped. */
let authStore = loadStore();
if (authStore.antigravity && authStore.antigravity.source !== "agy-cli") { authStore.antigravity = null; saveStore(); }
if (authStore.claude?.configDir) claudeUseConfig(authStore.claude.configDir);

/* Use a signed-in agy at once, unless signed out here. */
async function discoverAgy() {
  if (authStore.antigravity || authStore.skipCli.includes("antigravity")) return;
  if (!(await agyStatus()).loggedIn || authStore.antigravity) return;
  authStore.antigravity = { source: "agy-cli" };
  saveStore();
}

/* the same for a signed-in hoplite CLI */
async function discoverHoplite() {
  if (authStore.hoplite || authStore.skipCli.includes("hoplite")) return;
  if (!(await hopliteStatus()).loggedIn || authStore.hoplite) return;
  authStore.hoplite = { source: "hoplite-cli" };
  saveStore();
}
autoDiscoverCliCredentials();

/* Sign-in flows in progress, by provider: what the panel shows. */
const pendingFlows = new Map();

/* Claude Code's own sign-in, as last checked (claudeStatus caches it): the
   Bridge only counts Claude connected while Claude Code is signed in too. */
let claudeLive = null;
/* the account agy is signed in to, read at most once a minute: the Bridge window names it */
const agyLive = { at: 0, email: null };
const checkAgy = () => {
  if (Date.now() - agyLive.at < 60000) return;
  agyLive.at = Date.now();
  agyCredential().then((c) => { agyLive.email = agyCredentialEmail(c); }, () => {});
};
const checkClaude = () => claudeStatus().then((s) => { if (!s.unsure) claudeLive = s; return s; }, () => null);

const isConnected = (id) => {
  const s = authStore[id];
  if (id === "claude") return s?.source === "claude-code" && claudeLive?.loggedIn !== false;
  return !!(s && (s.refresh_token || s.access_token || s.oauth_token || s.cookies?.["__Secure-1PSID"] || s.source === "codex-cli" || s.source === "agy-cli" || s.source === "hoplite-cli" || s.source === "opencode-cli" || s.source === "kilo-cli" || (s.source === "zed" && s.token)));
};
const connectedProviders = () => PROVIDER_IDS.filter(isConnected);

/* ---------- Token refresh ---------- */

const expiring = (at) => !at || Date.now() > Number(at) - 60000;

/* settled once an Antigravity sign-in has been looked for (tests wait on it) */
/* A Bridge stopped while a reserve agy account was signing in left agy on
   that account, or signed out: the account in use goes back first. */
async function finishAgyAdding() {
  if (!authStore.agyAdding) return;
  if (authStore.antigravity?.credential) await agyUseCredential(authStore.antigravity.credential);
  delete authStore.agyAdding;
  saveStore();
}
export const agyDiscovered = finishAgyAdding().catch(() => {}).then(discoverAgy).catch(() => {});
export const hopliteDiscovered = discoverHoplite().catch(() => {});

function upstreamFetch(address, init) {
  const url = new URL(address);
  if (url.protocol !== "https:" || url.username || url.password) throw new UpstreamError("Subscription providers require HTTPS.");
  return fetch(address, { ...init, redirect: "error" });
}

async function postForm(url, params) {
  const res = await upstreamFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params),
  });
  return { res, data: await res.json().catch(() => ({})) };
}

/* Google's own account of a failed call, read from a copy so the response
   can still be handed on: how long it asks to wait (RetryInfo) and why
   (ErrorInfo). */
async function googleFailureInfo(res) {
  const text = await res.clone().text().catch(() => "");
  let details = [];
  try { details = JSON.parse(text).error?.details || []; } catch {}
  const delay = details.find((d) => /RetryInfo$/.test(d?.["@type"] || ""))?.retryDelay;
  const ms = delay ? parseFloat(delay) * 1000 : NaN;
  return {
    retryMs: Number.isFinite(ms) ? ms : null,
    reason: details.find((d) => /ErrorInfo$/.test(d?.["@type"] || ""))?.reason || "",
  };
}

const discard = (res) => { res.body?.cancel().catch(() => {}); };
const pause = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); }, { once: true });
});

/* A busy model (429, 5xx) usually frees up within seconds; Google says how
   long in RetryInfo. A wait longer than this is a used-up quota, not a busy
   moment, and is reported rather than sat through. */
const BUSY = new Set([429, 500, 502, 503, 504]);
const BUSY_TRIES = 3;
const BUSY_WAIT_MS = 8000;

/* ChatGPT tokens: our own sign-in lives in the store; a Codex CLI sign-in is
   read from (and refreshed back into) ~/.codex/auth.json. */
const openAIRenewals = new Map();
async function ensureOpenAIAuth(force = false) {
  const o = authStore.openai;
  if (!o) throw notConnected("ChatGPT");
  const linked = o.source === "codex-cli";
  const file = linked ? readJson(CODEX_AUTH()) : null;
  const tok = linked ? { ...(file?.tokens || {}) } : o;
  if (!tok.access_token && !tok.refresh_token) throw notConnected("ChatGPT");
  const expiresAt = tok.expires_at || jwtExpiry(tok.access_token);
  if ((force || !tok.access_token || expiring(expiresAt)) && tok.refresh_token) {
    /* a refresh token works once: requests that need a new sign-in at the same moment share one renewal */
    const old = tok.refresh_token;
    let renewal = openAIRenewals.get(old);
    if (!renewal) {
      renewal = renewOpenAI(tok, linked, file).finally(() => openAIRenewals.delete(old));
      openAIRenewals.set(old, renewal);
    }
    Object.assign(tok, await renewal);
  }
  return { access_token: tok.access_token, account_id: tok.account_id || extractChatGptAccountId(tok) || "" };
}

async function renewOpenAI(tok, linked, file) {
  const res = await upstreamFetch("https://auth.openai.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: OPENAI_CLIENT_ID, grant_type: "refresh_token", refresh_token: tok.refresh_token, scope: "openid profile email" }),
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) || {};
  if (!res?.ok || !data.access_token) {
    if (res?.status === 400 || res?.status === 401) throw new UpstreamError(`ChatGPT sign-in expired (${res.status}). Connect it again${linked ? " or run `codex login`" : ""}.`, 401);
    throw new UpstreamError("ChatGPT's sign-in server is not answering. Try again.", 502);
  }
  tok.access_token = data.access_token;
  if (data.refresh_token) tok.refresh_token = data.refresh_token;
  if (data.id_token) tok.id_token = data.id_token;
  tok.account_id = tok.account_id || extractChatGptAccountId(data) || "";
  if (linked) {
    try {
      const target = fs.realpathSync(CODEX_AUTH());
      fs.writeFileSync(`${target}.tmp`, JSON.stringify({ ...file, tokens: { id_token: tok.id_token, access_token: tok.access_token, refresh_token: tok.refresh_token, account_id: tok.account_id }, last_refresh: new Date().toISOString() }, null, 2), { mode: 0o600 });
      fs.renameSync(`${target}.tmp`, target);
    } catch (e) {
      console.error("Could not update the Codex CLI sign-in:", e.message);
    }
  } else {
    tok.expires_at = Date.now() + Number(data.expires_in || 3600) * 1000;
    saveStore();
  }
  return tok;
}

/* ---------- Model lists ----------
   Only advertise models returned by the connected account's upstream. */
const modelCache = new Map();
const MODEL_TTL = 30000;
const modelLoads = new Map();
/* the last list read, however old: only a sign-out or a new sign-in clears it */
const cachedModels = (provider) => modelCache.get(provider)?.list || [];

/* A failed, empty or slow read keeps the last list instead of dropping the
   service from Nova's picker; a slow read goes on and fills the cache when it
   ends, so the next ask has it. */
async function upstreamModels(provider) {
  const hit = modelCache.get(provider);
  if (hit && Date.now() - hit.at < MODEL_TTL) return hit.list;
  let pending = modelLoads.get(provider);
  if (!pending) {
    pending = LISTERS[provider]().then((rows) => {
      const list = [...new Map(rows.filter((m) => m.id).map((m) => [m.id, m])).values()]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      if (!list.length) throw new Error("no models listed");
      modelCache.set(provider, { at: Date.now(), list });
      return list;
    }).finally(() => modelLoads.delete(provider));
    pending.catch(() => {});
    modelLoads.set(provider, pending);
  }
  return withTimeout(pending, 8000).catch(() => cachedModels(provider));
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms).unref?.())]);
const knownName = (provider, id) => SUBSCRIPTION_MODELS[provider].find((m) => m.id === `${provider}/${id}`) || {};

const LISTERS = {
  /* one `agy models` run: agyStatus would run it a second time and, on a slow
     computer, push the read past the 8 s the list waits */
  async antigravity() {
    return (await agyModels()).map((m) => modelEntry("antigravity", m.id, { name: m.name, ctx: knownName("antigravity", m.id).ctx }));
  },
  async claude() {
    const s = await checkClaude();
    if (!s?.loggedIn) throw notConnected("Claude");
    return (await claudeModels()).map((m) => modelEntry("claude", m.id, { name: m.name, ctx: m.ctx || 200000 }));
  },
  async openai() {
    const o = await ensureOpenAIAuth();
    const r = await upstreamFetch(`https://chatgpt.com/backend-api/codex/models?client_version=${CODEX_VERSION}`, { headers: codexHeaders(o) });
    if (!r.ok) throw await failure("ChatGPT", r);
    const rows = (await r.json()).models || [];
    return rows
      /* "list" is what Codex's own picker shows */
      .filter((m) => m.slug && m.visibility === "list")
      .map((m) => modelEntry("openai", m.slug, { name: m.display_name, ctx: m.context_window }));
  },
  async hoplite() {
    return (await hopliteModels()).map((m) => modelEntry("hoplite", m.id, { name: m.name, ctx: m.ctx }));
  },
  async zed() {
    return (await zedModels(authStore.zed)).map((m) => modelEntry("zed", m.id, { name: m.name, ctx: m.ctx }));
  },
  async opencode() {
    return (await cliModels("opencode", HOME)).map((m) => modelEntry("opencode", m.id, { name: m.name, ctx: m.ctx }));
  },
  async kilo() {
    return (await cliModels("kilo", HOME)).map((m) => modelEntry("kilo", m.id, { name: m.name, ctx: m.ctx }));
  },
  async "gemini-web"() {
    await readyGemini();
    await geminiAppModels().catch(() => null);
    return geminiModelList();
  },
};

/* What each connected subscription can say about its limits, for Nova's
   Usage tab. Antigravity reports a quota; the Gemini app only has what the
   Bridge counted; Hoplite reports its workspace's spend; Claude and ChatGPT
   report nothing here. Every one carries the last limit it hit through the
   Bridge (`limitHit`), and `bridge` the Bridge's own traffic. `raw` adds the
   quota fields exactly as Google sent them, to check the field names. */
let quotaCache = null;
/* by provider: { at, message } of the last refusal for a used-up limit */
const limitHits = {};
async function usagePayload({ raw = false } = {}) {
  const providers = {};
  for (const id of connectedProviders()) {
    if (id === "antigravity") {
      try {
        if (!quotaCache || Date.now() - quotaCache.at > 20000) quotaCache = { at: Date.now(), rows: await agyUsage() };
        providers[id] = { connected: true, kind: "quota", ...summarizeQuota(quotaCache.rows), ...(raw ? { raw: quotaCache.rows } : {}) };
      } catch (e) {
        providers[id] = { connected: true, kind: "quota", windows: [], models: [], error: e.message };
      }
    } else if (id === GEMINI) {
      const u = geminiToday();
      providers[id] = {
        connected: true,
        kind: "counted",
        day: u.day,
        resetsAt: new Date(nextPacificMidnight()).toISOString(),
        requests: u.requests,
        tokensIn: u.tokensIn,
        tokensOut: u.tokensOut,
        byModel: u.byModel,
        limitHitAt: u.limitHitAt ? new Date(u.limitHitAt).toISOString() : null,
      };
    } else if (id === "hoplite") {
      try {
        providers[id] = { connected: true, kind: "spend", ...(await hopliteUsage()) };
      } catch (e) {
        providers[id] = { connected: true, kind: "spend", error: e.message };
      }
    } else {
      providers[id] = { connected: true, kind: "none" };
    }
    if (limitHits[id]) providers[id].limitHit = limitHits[id];
  }
  return {
    object: "usage",
    providers,
    bridge: { startedAt: stats.startedAt, requests: stats.requests, errors: stats.errors, active: stats.active, connected: connectedProviders().length },
  };
}

async function activeModelsList() {
  const lists = await Promise.all(connectedProviders().map((p) => upstreamModels(p).catch(() => [])));
  return lists.flat();
}

/* ---------- Upstream chat ----------

   Each handler opens the upstream stream, calls open() once the upstream has
   accepted the request (so a refusal still becomes a proper HTTP error for
   Nova), then emits parsed deltas. */

async function streamLines(res, signal, onLine) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) onLine(line);
  }
  if (buf.trim()) onLine(buf);
}

/* A failed upstream response as an UpstreamError carrying a useful status. */
async function failure(name, res) {
  const text = await res.text().catch(() => "");
  let msg = text;
  try {
    const j = JSON.parse(text);
    msg = j.error?.message || j.detail || j.message || text;
  } catch {}
  msg = String(msg || res.statusText || "").slice(0, 300);
  if (res.status === 429) {
    const { retryMs, reason } = await googleFailureInfo(new Response(text));
    const e = new UpstreamError(`${name} rate limit or quota reached${reason ? ` (${reason})` : ""}: ${msg}`, 429);
    const header = Number(res.headers.get("retry-after"));
    e.retryAfter = retryMs ? Math.ceil(retryMs / 1000) : header > 0 ? header : null;
    e.reason = reason;
    return e;
  }
  if (res.status === 401 || res.status === 403) return new UpstreamError(`${name} refused the request (${res.status}): ${msg}`, res.status);
  if (res.status === 404) return new UpstreamError(`${name} does not offer this model: ${msg}`, 404);
  if (res.status === 400) return new UpstreamError(`${name} rejected the request: ${msg}`, 400);
  return new UpstreamError(`${name} (${res.status}): ${msg}`, 502);
}

const onLineOf = (emit, parse) => (line) => {
  const parsed = parse(line);
  if (!parsed) return;
  if (parsed.error) throw new UpstreamError(parsed.error, 502);
  emit(parsed);
};

const codexHeaders = (o) => ({
  Authorization: `Bearer ${o.access_token}`,
  Accept: "application/json",
  "OpenAI-Beta": "responses=experimental",
  originator: "codex_cli_rs",
  "User-Agent": `codex_cli_rs/${CODEX_VERSION} (${PLATFORM}; ${ARCH})`,
  ...(o.account_id ? { "chatgpt-account-id": o.account_id } : {}),
});

/* models whose Codex backend refused custom `instructions`; their system
   prompt goes in as a developer message instead */
const codexDeveloperModels = new Set();

async function chatOpenAI(payload, model, ctx) {
  /* the same key for every turn of a chat, as Codex sends its conversation
     id: requests with one key go to the same prompt cache */
  const key = cacheKey(model, payload.messages, chatOf(payload));
  const messages = notesInline(payload.messages);
  const send = (o, asDeveloper) => upstreamFetch("https://chatgpt.com/backend-api/codex/responses", {
    method: "POST",
    signal: ctx.signal,
    headers: { ...codexHeaders(o), "Content-Type": "application/json", Accept: "text/event-stream", session_id: key },
    body: JSON.stringify({ ...toCodexResponsesPayload(messages, model, payload, { asDeveloper }), prompt_cache_key: key }),
  });
  let o = await ensureOpenAIAuth();
  let asDeveloper = codexDeveloperModels.has(model);
  let res = await send(o, asDeveloper);
  if (res.status === 401) {
    o = await ensureOpenAIAuth(true);
    res = await send(o, asDeveloper);
  }
  if (res.status === 400 && !asDeveloper) {
    const text = await res.clone().text().catch(() => "");
    if (/instruction/i.test(text)) {
      codexDeveloperModels.add(model);
      res = await send(o, (asDeveloper = true));
    }
  }
  if (!res.ok) throw await failure("ChatGPT", res);
  ctx.open();
  await streamLines(res, ctx.signal, onLineOf(ctx.emit, parseCodexSseLine));
}

/* ---------- Pictures ----------

   POST /v1/images/generations in the OpenAI format, made by a connected
   ChatGPT subscription: one Codex request that must call its
   image_generation tool. Answers { data: [{ b64_json }] }. Copilot and
   Gemini sign-ins offer no pictures, and no subscription offers speech. */
const imageSize = (s) => {
  if (["1024x1024", "1024x1536", "1536x1024", "auto"].includes(s)) return s;
  const [w, h] = String(s || "").split("x").map(Number);
  if (!w || !h || w === h) return "1024x1024";
  return w > h ? "1536x1024" : "1024x1536";
};

async function handleImages(req, res) {
  const payload = await readBody(req);
  const prompt = String(payload.prompt || "").trim();
  if (!prompt) throw new UpstreamError("prompt is required.", 400);
  if (!connectedProviders().includes("openai")) throw new UpstreamError("Pictures need ChatGPT. Connect a ChatGPT subscription in the Bridge window.", 501);
  let model = String(payload.model || "").replace(/^openai\//, "").trim();
  const list = (await upstreamModels("openai").catch(() => [])).map((m) => m.id.replace(/^openai\//, "")).filter((id) => !/review/i.test(id));
  /* a name that is not one of ChatGPT's (a Gemini or Claude model left over from the chat) is ignored: the Bridge picks */
  if (model && list.length && !list.includes(model)) model = "";
  if (!model) {
    /* the light model is plenty to call the picture tool */
    model = list.find((id) => /luna|mini/i.test(id)) || list[0] || "";
  }
  if (!model) throw new UpstreamError("ChatGPT offers no model right now. Try again shortly.", 503);
  const ac = new AbortController();
  res.once("close", () => ac.abort());
  const size = imageSize(payload.size);
  /* the tool's size is a hint the model may overrule; saying it helps */
  const shape = { "1024x1536": "Portrait (tall) format.", "1536x1024": "Landscape (wide) format.", "1024x1024": "Square format." }[size] || "";
  const body = JSON.stringify({
    model,
    instructions: "Make the picture the user describes. Do not ask questions; do not add text unless asked.",
    input: [{ role: "user", content: [{ type: "input_text", text: shape ? `${prompt}\n\n${shape}` : prompt }] }],
    tools: [{ type: "image_generation", size, quality: ["low", "medium", "high"].includes(payload.quality) ? payload.quality : "auto" }],
    tool_choice: { type: "image_generation" },
    stream: true,
    store: false,
  });
  const send = (o) => upstreamFetch("https://chatgpt.com/backend-api/codex/responses", {
    method: "POST",
    signal: ac.signal,
    headers: { ...codexHeaders(o), "Content-Type": "application/json", Accept: "text/event-stream", session_id: crypto.randomUUID() },
    body,
  });
  let o = await ensureOpenAIAuth();
  let up = await send(o);
  if (up.status === 401) { o = await ensureOpenAIAuth(true); up = await send(o); }
  if (!up.ok) throw await failure("ChatGPT", up);
  let image = "", problem = "";
  await streamLines(up, ac.signal, (line) => {
    if (!line.startsWith("data:")) return;
    let e;
    try { e = JSON.parse(line.slice(5).trim()); } catch { return; }
    if (e.type === "response.output_item.done" && e.item?.type === "image_generation_call" && e.item.result) image = e.item.result;
    if (e.type === "response.failed" || e.type === "error") problem = e.response?.error?.message || e.error?.message || e.message || "it failed";
  });
  if (!image) throw new UpstreamError(problem ? `ChatGPT could not make the picture: ${problem}` : "ChatGPT returned no picture.", 502);
  json(res, 200, { created: Math.floor(Date.now() / 1000), data: [{ b64_json: image }] });
}

/* ---------- Gemini app (gemini.google.com session) ----------

   Chat through the web app's own endpoints with the user's Google session
   (gemini-web.mjs). The sign-in is the cookie set of a signed-in browser,
   copied by the Bridge window's login window or pasted. Reverse-engineered:
   models are "known and learned", not listed by Google. */
const GEMINI = "gemini-web";
const GEMINI_NAME = "Gemini app";
const GEMINI_CTX = 131072;
const GEMINI_MAX = Math.max(1, Number(process.env.NOVA_BRIDGE_GEMINI_CONCURRENCY) || 2);
const GEMINI_ROTATE_MS = 9 * 60000;
/* the real browser's saved profile, for signing in (never the user's own) */
const GEMINI_PROFILE = AUTH_FILE + ".browser";
/* the browser profile of the account in use (a reserve has its own) */
const geminiProfile = (s = authStore[GEMINI]) => s?.profile || GEMINI_PROFILE;
/* Every reply is a conversation of its own in the Gemini app, so each one is
   deleted from the account's history once it has been read; set
   NOVA_BRIDGE_GEMINI_DELETE=0 to keep them. */
const geminiDelete = () => process.env.NOVA_BRIDGE_GEMINI_DELETE !== "0";
let geminiDeleteWarned = false;
let geminiTransport = httpsRequest;
let geminiSess = null;
/* the app's own model list (see geminiAppModels): { at, models } */
let geminiAppList = null;
const GEMINI_LIST_MS = 10 * 60000;
let geminiTimer = null;
let browserSignIn = null;
let geminiActive = 0;
const geminiQueue = [];

/* test hook: replace the HTTPS transport */
export function bridgeSetGeminiTransport(fn) {
  geminiTransport = fn || httpsRequest;
  geminiSess = null;
  geminiAppList = null;
  modelCache.delete(GEMINI);
}

/* Replaces how the sign-in is fetched from a browser (tests): ({ skipSaved }) => Promise<{ cookies, authuser, saved }> */
export function bridgeSetBrowserSignIn(fn) {
  browserSignIn = typeof fn === "function" ? fn : null;
}

/* Google does not say how much of the Gemini app's allowance is left, so the
   Bridge counts what it sent today (a day ends at midnight Pacific time). */
function geminiToday() {
  const s = authStore[GEMINI];
  if (!s) return null;
  const day = pacificDay();
  if (s.usage?.day !== day) s.usage = { day, requests: 0, tokensIn: 0, tokensOut: 0, byModel: {}, limitHitAt: 0 };
  return s.usage;
}

function noteGeminiUse(slug, tokensIn, tokensOut) {
  const u = geminiToday();
  if (!u) return;
  u.requests++;
  u.tokensIn += tokensIn;
  u.tokensOut += tokensOut;
  u.byModel[slug] = (u.byModel[slug] || 0) + 1;
  saveStore();
}

function noteGeminiLimit() {
  const u = geminiToday();
  if (!u) return;
  u.limitHitAt = Date.now();
  saveStore();
}

const geminiProblem = (msg) => {
  const s = authStore[GEMINI];
  if (s) s.problem = msg || null;
};

function geminiSession() {
  const s = authStore[GEMINI];
  if (!s?.cookies?.["__Secure-1PSID"]) throw notConnected(GEMINI_NAME);
  if (!geminiSess) {
    geminiSess = new GeminiWebSession({
      cookies: s.cookies,
      authuser: s.authuser,
      request: geminiTransport,
      onCookies: (c) => {
        if (authStore[GEMINI]) { authStore[GEMINI].cookies = c; saveStore(); }
      },
    });
  }
  return geminiSess;
}

/* a gemini-web.mjs error as the UpstreamError Nova should see */
function geminiFail(e) {
  if (e instanceof UpstreamError) return e;
  const status = e.status || 502;
  if (status === 401) geminiProblem(e.message);
  return Object.assign(new UpstreamError(e.message, status), e.code ? { code: e.code } : {});
}

async function readyGemini(signal) {
  const g = geminiSession();
  if (!g.ready) {
    try {
      await g.init(signal);
    } catch (e) {
      throw geminiFail(e);
    }
    geminiProblem(null);
  }
  return g;
}

/* Google's short-lived sign-in cookies can only be renewed by the browser
   that holds the session: the copy kept here went signed-out within hours
   while the browser stayed signed in (checked live, Dec 2026), and signed out
   the app quietly answers as a guest (no thinking levels, stricter refusals).
   A sign-in made through the browser is renewed from it, unseen, whenever the
   app stops knowing the account: no window, no Sign in. One renewal at a
   time, never while Sign in or Learn models has the browser open (it would
   reuse and then close that window); after one fails, none for half an hour
   or until the next sign-in. */
const GEMINI_RENEW_PAUSE_MS = 30 * 60000;
let geminiRenewal = null;
let geminiRenewFailedAt = 0;
let renewFromBrowser = null;

/* test hook: () => Promise<{ cookies, authuser } | null> instead of the browser */
export function bridgeSetGeminiRenewal(fn) {
  renewFromBrowser = typeof fn === "function" ? fn : null;
  geminiRenewFailedAt = 0;
}

function renewGemini() {
  if (geminiRenewal) return geminiRenewal;
  const can = authStore[GEMINI]?.source === "browser"
    && pendingFlows.get(GEMINI)?.status !== "pending"
    && !learning
    && Date.now() - geminiRenewFailedAt > GEMINI_RENEW_PAUSE_MS
    && (renewFromBrowser || (process.env.NOVA_BRIDGE_GEMINI_BROWSER !== "none" && fs.existsSync(geminiProfile())));
  if (!can) return Promise.resolve(false);
  geminiRenewal = (async () => {
    try {
      const r = await (renewFromBrowser ? renewFromBrowser() : getGeminiCookies({ profileDir: geminiProfile(), refresh: true }));
      if (!r?.cookies) throw new Error("the browser has no Google sign-in");
      await geminiSignedIn(r.cookies, r.authuser || 0, "browser");
      console.log(`   ${GEMINI}: renewed the sign-in from the browser.`);
      return true;
    } catch (e) {
      geminiRenewFailedAt = Date.now();
      console.warn(`   ${GEMINI}: could not renew the sign-in from the browser (${e.message}).`);
      return false;
    }
  })().finally(() => { geminiRenewal = null; });
  return geminiRenewal;
}

/* fn, and once more after a renewal when it failed for a lost sign-in */
async function withGeminiSignIn(fn, status) {
  try {
    return await fn();
  } catch (e) {
    if (e.status !== 401 || !authStore[GEMINI]) throw e;
    status?.("Renewing the Google sign-in");
    if (!(await renewGemini())) throw e;
    return fn();
  }
}

/* Keep Google's rotating cookie fresh while the Bridge runs, and find a lost
   sign-in here rather than in the next chat: signed out, the app lists no
   models (listModels throws a 401). */
function startGeminiRotation() {
  if (geminiTimer) return;
  geminiTimer = setInterval(async () => {
    if (!isConnected(GEMINI)) return stopGeminiRotation();
    try {
      await withGeminiSignIn(async () => {
        const g = await readyGemini();
        await g.rotate().catch((e) => { if (e.status === 401) throw e; });
        geminiAppList = { at: Date.now(), models: await g.listModels() };
      });
    } catch (e) {
      if (e.status === 401) geminiProblem(e.message);
    }
  }, GEMINI_ROTATE_MS);
  geminiTimer.unref?.();
}

function stopGeminiRotation() {
  clearInterval(geminiTimer);
  geminiTimer = null;
}

/* Check the cookies against gemini.google.com before keeping them, as every
   other manual sign-in is checked. */
async function geminiSignedIn(cookies, authuser, source, { reserve = false, profile } = {}) {
  if (!cookies?.["__Secure-1PSID"]) throw new UpstreamError("No __Secure-1PSID cookie in that. Copy it (and __Secure-1PSIDTS) from a browser signed in to gemini.google.com.", 400);
  const sess = new GeminiWebSession({ cookies, authuser, request: geminiTransport });
  try {
    await sess.init();
  } catch (e) {
    throw new UpstreamError(e.message, e.status || 400);
  }
  const prev = authStore[GEMINI];
  const email = sess.email || undefined;
  if (reserve) return signedIn(GEMINI, { cookies: sess.cookies, authuser: sess.authuser, source, profile, email, models: prev?.models || [], stale: [] }, true);
  signedIn(GEMINI, { cookies: sess.cookies, authuser: sess.authuser, source, profile: profile ?? prev?.profile, email: email || prev?.email, models: prev?.models || [], stale: [], usage: prev?.usage });
  sess.onCookies = (c) => {
    if (authStore[GEMINI]) { authStore[GEMINI].cookies = c; saveStore(); }
  };
  geminiSess = sess;
  geminiAppList = null;
  geminiRenewFailedAt = 0;
  modelCache.delete(GEMINI);
  startGeminiRotation();
}

/* Sign in with pasted cookies (a Cookie header, DevTools rows, a JSON export, or the two bare values). */
export async function bridgeSignInToken(provider, token) {
  if (provider !== GEMINI) throw new UpstreamError(`${provider} signs in with a code, not pasted cookies.`, 400);
  const { cookies, authuser } = parseCookieInput(token);
  await geminiSignedIn(cookies, authuser, "manual");
  return bridgeInfo();
}

/* Learn models: open the browser on Gemini and note each model the user picks
   (see learnGeminiModels). Resolves the names learned when the browser is closed. */
let learning = null;
export function bridgeLearnModels() {
  if (!isConnected(GEMINI)) return Promise.reject(new UpstreamError("Connect the Gemini app first.", 401));
  if (learning) return learning;
  /* a background renewal has the same browser profile open: wait for it */
  learning = Promise.resolve(geminiRenewal).then(() => learnGeminiModels({
    profileDir: geminiProfile(),
    /* the saved Google sign-in goes into that browser: Google refuses to sign in there */
    cookies: authStore[GEMINI]?.cookies,
    onModel: (m) => { try { bridgeGeminiModels(m); } catch (e) { console.warn(`   ${GEMINI}: could not keep ${m.slug}: ${e.message}`); } },
  })).then((names) => {
    if (!names.length && names.problem) {
      console.warn(`   ${GEMINI}: learn models: ${names.problem}`);
      throw new UpstreamError(names.problem, 422);
    }
    return [...names];
  }).finally(() => { learning = null; });
  return learning;
}

/* The models the Gemini app's own picker offers this account, read from the
   app (GeminiWebSession.listModels) and kept for a few minutes. A failed read
   keeps the last list; null when there has never been one. */
async function geminiAppModels(signal) {
  if (geminiAppList && Date.now() - geminiAppList.at < GEMINI_LIST_MS) return geminiAppList.models;
  const g = await readyGemini(signal);
  try {
    geminiAppList = { at: Date.now(), models: await g.listModels(signal) };
  } catch (e) {
    if (e.status === 401) throw geminiFail(e);
    console.warn(`   ${GEMINI}: could not read the Gemini app's model list (${e.message}).`);
    if (geminiAppList) geminiAppList.at = Date.now();
  }
  return geminiAppList?.models || null;
}

/* Models by slug: the app's own, then the ones learned in the Bridge window
   (a browser capture of the model hash, kept for chats that name them). Only
   learned ones go stale: the app's list is the app's word on what exists. */
function geminiKnown() {
  const s = authStore[GEMINI];
  const stale = new Set(s?.stale || []);
  const map = new Map();
  for (const m of s?.models || []) if (m?.slug && m.header) map.set(m.slug, { ...m, stale: stale.has(m.slug) });
  for (const m of geminiAppList?.models || []) map.set(m.slug, { ...m, app: true });
  return map;
}

/* Exactly what the app's picker offers this plan, nothing else: no default,
   no model the plan lacks, and nothing while the list cannot be read.
   (Learned models and "default" still answer a chat that names them.) */
function geminiModelList() {
  return (geminiAppList?.models || []).filter((m) => !m.locked).map((m) => modelEntry(GEMINI, m.slug, { name: m.name, ctx: GEMINI_CTX }));
}

/* Add, replace or remove a learned model: { slug, name, header } or { remove: slug }.
   `header` is the x-goog-ext-525001261-jspb value (or just its model hash). */
export function bridgeGeminiModels({ slug, name, header, remove } = {}) {
  const s = authStore[GEMINI];
  if (!s) throw new UpstreamError("Connect the Gemini app first.", 401);
  const id = String(remove || slug || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || id === "default") throw new UpstreamError("Model name: letters, digits, dots and dashes only.", 400);
  s.models = (s.models || []).filter((m) => m.slug !== id);
  if (!remove) {
    const h = String(header || "").trim();
    if (!/^([0-9a-f]{8,32}|\[.*\])$/i.test(h)) throw new UpstreamError("header must be the model hash, or the whole x-goog-ext-525001261-jspb value.", 400);
    s.models.push({ slug: id, name: String(name || id).trim() || id, header: h, learnedAt: Date.now() });
    s.stale = (s.stale || []).filter((x) => x !== id);
  }
  modelCache.delete(GEMINI);
  saveStore();
  return geminiModelList().map((m) => ({ id: m.id, name: m.name }));
}

/* first: a chat reply someone is waiting on goes ahead of background requests
   (memory, scene notes, the phone) */
function geminiSlot(signal, first = false) {
  return new Promise((resolve, reject) => {
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      const next = geminiQueue.shift();
      if (next) next();
      else geminiActive--;
    };
    if (geminiActive < GEMINI_MAX) {
      geminiActive++;
      return resolve(release);
    }
    const waiter = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve(release);
    };
    const onAbort = () => {
      const i = geminiQueue.indexOf(waiter);
      if (i >= 0) geminiQueue.splice(i, 1);
      reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
    };
    if (first) geminiQueue.unshift(waiter); else geminiQueue.push(waiter);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/* a reply's chat taken out of the account's Gemini history */
function dropGeminiChat(g, final) {
  if (!geminiDelete() || !final?.cid) return;
  g.deleteChat(final.cid).then((ok) => {
    if (!ok && !geminiDeleteWarned) { geminiDeleteWarned = true; console.warn(`${GEMINI}: could not remove a chat from the Gemini app's history; it stays there until deleted by hand.`); }
  }).catch(() => {});
}

async function chatGeminiWeb(payload, slug, ctx) {
  const wanted = String(slug || "").toLowerCase();
  const status = ctx.status;
  /* only a lost sign-in throws here: it must not turn into "no such model" */
  if (wanted && wanted !== "default") await withGeminiSignIn(() => geminiAppModels(ctx.signal), status);
  const known = geminiKnown();
  let model;
  if (!wanted || wanted === "default") {
    model = { slug: "default", header: "" };
  } else {
    model = known.get(wanted) || known.get(wanted.replace(/-(low|medium|high)$/, ""));
    if (!model && /argon/.test(wanted)) model = [...known.values()].find((m) => /argon/i.test(m.slug) && !m.stale);
    if (!model) throw new UpstreamError(`The Gemini app has no model "${slug}" here. Known: default${known.size ? `, ${[...known.keys()].join(", ")}` : ""}.`, 404);
    if (model.stale) throw new UpstreamError(`The Gemini app stopped accepting ${model.slug}. Re-learn models in the Bridge window, or use gemini-web/default.`, 404);
  }
  const names = payload.nova_names && typeof payload.nova_names === "object" ? payload.nova_names : {};
  if (geminiActive >= GEMINI_MAX) status?.("Waiting for a free Gemini slot");
  const release = await geminiSlot(ctx.signal, payload.nova_priority === "reply");
  try {
    let sentThoughts = "";
    const showThoughts = (p) => {
      if (p.thoughts.length > sentThoughts.length && p.thoughts.startsWith(sentThoughts)) {
        ctx.emit({ reasoning: p.thoughts.slice(sentThoughts.length) });
        sentThoughts = p.thoughts;
      }
    };
    const ask = (prompt, context) => withGeminiSignIn(async () => {
      const g = await readyGemini(ctx.signal);
      try {
        return { g, final: await g.stream({ prompt, header: model.header, context, signal: ctx.signal, onSnapshot: showThoughts }) };
      } catch (e) {
        if (e.code === 1037) noteGeminiLimit();
        if ((e.code === 1050 || e.code === 1052) && model.header && !model.app) {
          const s = authStore[GEMINI];
          if (s) { s.stale = [...new Set([...(s.stale || []), model.slug])]; saveStore(); modelCache.delete(GEMINI); }
        }
        throw geminiFail(e);
      }
    }, status);
    const sameChat = (a, b) => String(a || "").replace(/^c_/, "") === String(b || "").replace(/^c_/, "");
    /* One reply: in the conversation `thread` continues (its last reply's
       ids), or in a new one. Resolves the conversation for inThread. */
    const reply = async (prompt, thread) => {
      const into = estimateTokens(prompt);
      const context = Array.isArray(thread?.context) ? thread.context : null;
      /* Google sends the whole reply in one burst at the end (checked live,
         Dec 2026), so the text is held until then: holding costs nothing,
         and a stock refusal can be asked again before Nova sees it */
      status?.("Waiting for Gemini");
      let { g, final } = await ask(prompt, context);
      /* a conversation the app would not continue came back as a new one:
         never let a reply be written without its history (a 502 starts the
         chat over in a new conversation, with all of it) */
      if (context && !sameChat(final.cid, context[0])) {
        dropGeminiChat(g, final);
        throw new UpstreamError("The Gemini app did not continue this chat's conversation.", 502);
      }
      if (isGeminiRefusal(final.text)) {
        /* refusals are partly chance: the same harmless prompt was refused once and answered the next time */
        noteGeminiUse(model.slug, into, estimateTokens(final.text));
        /* in a conversation, the refusal now sits in it: start the chat over instead */
        if (context) throw new UpstreamError("The Gemini app refused this reply in the chat's conversation.", 502);
        dropGeminiChat(g, final);
        status?.("Gemini refused, asking again");
        ({ g, final } = await ask(prompt, null));
        if (isGeminiRefusal(final.text)) {
          noteGeminiUse(model.slug, into, estimateTokens(final.text));
          dropGeminiChat(g, final);
          throw new UpstreamError(`The Gemini app refused this reply twice ("${final.text.trim()}"). Try again, change your last message, or pick another model.`, 422);
        }
      }
      showThoughts(final);
      const text = cleanGeminiWebReply(final.text, names);
      if (text) ctx.emit({ content: text });
      /* the app names the model that answered: a header it no longer honours
         falls back to the account's default without any error (Auto picks one
         for itself) */
      if (model.header && !(model.app && model.slug === "auto") && !servedModelMatches(final.model, model.name || model.slug)) {
        console.warn(`   ${GEMINI}: asked for ${model.slug} but the Gemini app answered with "${final.model}".${model.app ? (model.locked ? " This plan does not include it." : "") : " Its model header may be stale: re-learn models in the Bridge window."}`);
      }
      const out = estimateTokens(final.text) + estimateTokens(final.thoughts);
      ctx.emit({ finishReason: "stop", usage: { prompt_tokens: into, completion_tokens: out, total_tokens: into + out } });
      geminiProblem(null);
      noteGeminiUse(model.slug, into, out);
      return { g, final, id: final.cid || null, answer: text, extra: { context: [final.cid, final.rid, final.rcid] } };
    };
    if (chatOf(payload)) {
      /* a chat keeps one conversation in the app; one the Bridge lets go of is deleted */
      await inThread(GEMINI, model.slug, payload, reply);
    } else {
      /* memory, scene notes, the phone: one-off, out of the history at once */
      const { g, final } = await reply(toGeminiWebPrompt(payload.messages, names), null);
      dropGeminiChat(g, final);
    }
  } finally {
    release();
  }
}

/* Zed: the chat's own thread id at Zed, which is also OpenAI's prompt cache
   key, so each turn reads the chat's opening from the cache (zed.mjs) */
async function chatZed(payload, model, ctx) {
  if (!isConnected("zed")) throw notConnected("Zed");
  const thread = `nova-${cacheKey(model, payload.messages, chatOf(payload))}`;
  const request = toCodexResponsesPayload(notesInline(payload.messages), model, payload);
  /* Zed's OpenAI models start at low */
  if (request.reasoning?.effort === "minimal") request.reasoning.effort = "low";
  ctx.status("Waiting for Zed");
  const res = await zedChat({ account: authStore.zed, model, request, thread, signal: ctx.signal });
  ctx.open();
  await streamLines(res, ctx.signal, (line) => {
    const p = parseZedLine(line);
    if (!p) return;
    if (p.status) return ctx.status(p.status);
    if (p.error) throw Object.assign(new UpstreamError(`Zed: ${p.error}`, /limit|quota|rate|429|payment/i.test(`${p.code} ${p.error}`) ? 429 : 502), { retryAfter: p.retryAfter });
    ctx.emit(p);
  });
}

/* OpenCode and Kilo: one CLI session per chat (opencode-cli.mjs), kept
   when the model changes, since the CLI switches models within a session */
const chatCli = (kind) => async (payload, model, ctx) => {
  if (!isConnected(kind)) throw notConnected(CLIS[kind].name);
  ctx.status(`Waiting for ${CLIS[kind].name}`);
  const ask = (prompt, thread) => cliChat(kind, { home: HOME, model, prompt, session: thread?.id, signal: ctx.signal, emit: ctx.emit, open: ctx.open, status: ctx.status });
  await inThread(kind, "session", payload, ask);
};

const unsure = (name) => new UpstreamError(`${name} did not answer on the Bridge's computer. Try again.`, 502);

async function chatClaude(payload, model, ctx) {
  const s = await checkClaude();
  if (!s || s.unsure) throw unsure("Claude Code");
  if (!s?.loggedIn) throw new UpstreamError(s?.installed === false ? "Claude Code is not installed on the Bridge's computer." : "Claude Code is signed out. Connect Claude again in the Bridge window.", 401);
  const { system, prompt } = toClaudeCodePrompt(notesInline(payload.messages));
  ctx.status("Starting Claude");
  await claudeChat({ system, prompt, model, effort: ["low", "medium", "high"].includes(payload.reasoning_effort) ? payload.reasoning_effort : undefined, signal: ctx.signal, emit: ctx.emit, open: ctx.open, alive: ctx.touch });
}

async function chatAgy(payload, model, ctx) {
  if (!isConnected("antigravity")) throw notConnected("Antigravity");
  const s = await agyStatus();
  if (s.unsure) throw unsure("Antigravity");
  if (!s.loggedIn) throw new UpstreamError(s.installed === false ? "Antigravity (agy) is not installed on the Bridge's computer." : "Antigravity is signed out. Run agy once on the Bridge's computer, then connect it again.", 401);
  /* agy lists models for a suspended account too; only a reply says so. The
     Bridge window then shows why instead of a green dot. */
  const working = () => ctx.status("Antigravity is working on the reply");
  /* agy is silent until its reply is whole, so a long one is not a dead one (agyChat has its own limit) */
  const alive = setInterval(working, Math.min(30000, IDLE_MS / 3));
  try {
    working();
    await inThread("antigravity", model, payload, async (prompt, thread) => {
      const r = await agyChat({ prompt, model, conversation: thread?.id, signal: ctx.signal, emit: ctx.emit, open: ctx.open });
      return { id: r.conversationId, answer: r.answer };
    });
    if (authStore.antigravity?.problem) { delete authStore.antigravity.problem; saveStore(); }
  } catch (e) {
    if (e.status === 403 && authStore.antigravity) { authStore.antigravity.problem = e.message; saveStore(); }
    throw e;
  } finally {
    clearInterval(alive);
  }
}

/* Every open Hoplite thread keeps a cloud sandbox, and a workspace may keep
   only a few (about five, seen Dec 2026). The Bridge keeps only the most
   recent chat's thread open and archives the rest; a chat coming back
   unarchives its thread. A request with no chat (memory, the scene notes,
   the phone) is archived as soon as it is answered (inThread). */
const HOPLITE_LIVE = 1;
const archiveHoplite = (t) => {
  if (t.archived) return;
  t.archived = true;
  return hopliteArchive(t.id).then((done) => { if (!done) t.archived = false; }, (e) => { t.archived = false; console.warn(`   hoplite: could not archive a thread (${e.message}).`); });
};
function tidyHoplite(account) {
  const open = (account?.threads || []).filter((t) => !t.archived && !threadsBusy.has(t.id));
  const keep = open.filter((t) => t.chat).slice(0, HOPLITE_LIVE);
  const out = open.filter((t) => !keep.includes(t));
  for (const t of out) archiveHoplite(t);
  if (out.length) saveStore();
}

async function chatHoplite(payload, model, ctx) {
  if (!isConnected("hoplite")) throw notConnected("Hoplite");
  const s = await hopliteStatus();
  if (s.unsure) throw unsure("Hoplite");
  if (!s.loggedIn) throw new UpstreamError(s.installed === false ? HOPLITE_INSTALL : "Hoplite is signed out. Run hoplite login on the Bridge's computer, then connect it again.", 401);
  ctx.status("Waiting for Hoplite's agent");
  const ask = async (prompt, thread) => {
    if (thread?.archived) {
      ctx.status("Reopening this chat's Hoplite thread");
      /* a thread Hoplite no longer has: a 502, so a new one is started */
      await hopliteArchive(thread.id, false).catch((e) => { throw new UpstreamError(e.message, 502); });
      thread.archived = false;
    }
    const r = await hopliteChat({ prompt, model, resume: thread?.id, signal: ctx.signal, emit: ctx.emit, open: ctx.open, status: ctx.status });
    return { id: r.threadId, answer: r.answer, extra: { archived: false } };
  };
  const account = authStore.hoplite;
  try {
    await inThread("hoplite", model, payload, ask);
  } catch (e) {
    if (!e.sandbox) throw e;
    /* the sandbox limit: free the Bridge's own open threads, then once more */
    const mine = (account?.threads || []).filter((t) => !t.archived && !threadsBusy.has(t.id));
    if (!mine.length) throw new UpstreamError("Hoplite's sandbox limit is reached: too many open threads, each keeping a sandbox. Archive old threads at hoplite.sh, then try again.", 503);
    ctx.status("Freeing Hoplite sandboxes");
    await Promise.all(mine.map(archiveHoplite));
    saveStore();
    await inThread("hoplite", model, payload, ask);
  } finally {
    tidyHoplite(authStore.hoplite === account ? account : null);
  }
}

/* Nova's id for the chat a reply belongs to (only a chat reply carries one) */
const chatOf = (payload) => (typeof payload?.nova_chat === "string" && /^[\w-]{1,100}$/.test(payload.nova_chat) ? payload.nova_chat : null);

/* A reply in the chat's own thread on the service (threads.mjs): resumed
   with only what is new when the chat continues one, else a new thread with
   the whole chat. `ask(prompt, thread)` (the thread entry, or null) resolves
   { id, answer, extra }; nothing reaches Nova until it succeeds, so a thread
   the service no longer has is forgotten and the reply asked again in a new
   one. A chat whose messages were edited or removed starts over in a new
   thread, and every thread the Bridge lets go of goes on the service too
   (dropThread). A request with no chat is never kept: its thread goes as
   soon as it is answered. The threads are kept with the account they belong
   to; resolves the kept entry. */
const threadsBusy = new Set();
/* what letting go of a thread means on each service: deleted, or archived
   where the service only archives (Antigravity has neither) */
const dropThread = {
  [GEMINI]: (t) => geminiDelete() && readyGemini().then((g) => g.deleteChat(t.id)),
  hoplite: archiveHoplite,
  opencode: (t) => cliDeleteSession("opencode", HOME, t.id),
  kilo: (t) => cliDeleteSession("kilo", HOME, t.id),
};
function letGo(provider, gone) {
  for (const t of gone) { try { Promise.resolve(dropThread[provider]?.(t)).catch(() => {}); } catch {} }
}
async function inThread(provider, key, payload, ask) {
  const names = payload.nova_names || {};
  const chat = chatOf(payload);
  const account = authStore[provider];
  const view = threadView(payload.messages);
  let found = account && findThread(account.threads, key, view, threadsBusy, chat);
  /* edited or removed messages: the service's thread would still hold them */
  if (found?.drop && !found.swipe) found = null;
  let out;
  if (found) {
    threadsBusy.add(found.thread.id);
    try {
      out = await ask(resumePrompt(view, found, names), found.thread);
    } catch (e) {
      if (e.name === "AbortError" || (e.status && e.status !== 502)) throw e;
      account.threads = account.threads.filter((t) => t.id !== found.thread.id);
      letGo(provider, [found.thread]);
      out = await ask(toGeminiWebPrompt(payload.messages, names), null);
    } finally {
      threadsBusy.delete(found.thread.id);
    }
  } else {
    out = await ask(toGeminiWebPrompt(payload.messages, names), null);
  }
  if (!out?.id) return null;
  /* not a chat, or a reply that came back after the account changed: kept by none */
  if (!chat || authStore[provider] !== account) {
    letGo(provider, [{ id: out.id }]);
    return null;
  }
  const before = account.threads || [];
  account.threads = keepThread(before, { id: out.id, key, view, reply: out.answer, chat, extra: out.extra });
  letGo(provider, before.filter((t) => !account.threads.some((k) => k.id === t.id)));
  saveStore();
  return account.threads[0];
}

/* Chats deleted in Nova: their threads go on every service. */
function forgetChats(chats) {
  const ids = new Set(chats.filter((c) => typeof c === "string"));
  let n = 0;
  for (const provider of Object.keys(dropThread).concat("antigravity")) {
    const account = authStore[provider];
    const gone = (account?.threads || []).filter((t) => ids.has(t.chat) && !threadsBusy.has(t.id));
    if (!gone.length) continue;
    account.threads = account.threads.filter((t) => !gone.includes(t));
    letGo(provider, gone);
    n += gone.length;
  }
  if (n) saveStore();
  return n;
}

/* ---------- Reserve accounts ----------

   A service can have reserve accounts (the + by Disconnect in the Bridge
   window): authStore.reserves[id], in order. When the account in use runs
   out (a 429), the next one takes over and the reply is asked again; the
   one that ran out goes to the back of the line, so by the time its turn
   comes round again its limit has usually reset. */
const RESERVES = new Set(["antigravity", "hoplite", "openai", "claude", "zed", GEMINI]);

/* make `entry` the account in use */
async function useAccount(id, entry) {
  if (id === "hoplite") await hopliteUseKey(entry.key);
  if (id === "antigravity") {
    /* agy renews its token in place: the account leaving keeps the renewed one,
       unless agy is on another account by now (someone signed it in by hand) */
    const out = authStore.antigravity;
    const now = await agyCredential();
    if (out && now && out.email && agyCredentialEmail(now) === out.email) out.credential = now;
    if (!entry.credential) throw new Error("That Antigravity account has no saved sign-in. Remove it and add it again.");
    await agyUseCredential(entry.credential);
    agyLive.at = 0;
  }
  if (id === "claude") { claudeUseConfig(entry.configDir); claudeLive = null; }
  authStore[id] = entry;
  modelCache.delete(id);
  if (id === GEMINI) { geminiSess = null; geminiAppList = null; }
  saveStore();
}

/* what an account leaves on this computer, removed with it */
function forgetAccount(id, entry) {
  if (id === "claude" && entry?.configDir?.startsWith(`${AUTH_FILE}.claude-`)) fs.rmSync(entry.configDir, { recursive: true, force: true });
  if (id === GEMINI && entry?.source === "browser") forgetGeminiBrowser(geminiProfile(entry)).catch(() => {});
}

/* `used` ran out: the next reserve takes over. True when another account is
   in use now (a reply alongside may have switched already). */
async function nextAccount(id, used) {
  if (authStore[id] !== used) return !!authStore[id];
  const [next, ...rest] = authStore.reserves[id] || [];
  if (!next) return false;
  try {
    await useAccount(id, next);
  } catch (e) {
    console.warn(`   ${id}: could not switch to the reserve account (${e.message}).`);
    return false;
  }
  authStore.reserves[id] = [...rest, used];
  saveStore();
  console.log(`   ${id}: usage ran out, switched to the next account.`);
  return true;
}

/* Antigravity's reserve: agy keeps one sign-in for the whole computer (one
   keyring entry, agy-cli.mjs). The one in use is saved, agy is signed out
   and opened for the user to sign in to the other Google account; once that
   window closes, the new sign-in is saved as the reserve and the one in use
   is written back. Waiting for the window to close matters: an agy still
   running would write its account's renewed token over the one restored. */
const AGY_ADD_MS = 15 * 60000;
function addAgyAccount() {
  const current = pendingFlows.get("antigravity");
  if (current?.status === "pending") return publicFlow(current);
  const say = (message) => pendingFlows.set("antigravity", { status: "pending", message });
  say("Signing agy out for a moment…");
  (async () => {
    const inUse = authStore.antigravity;
    const now = await agyCredential();
    if (!now) throw new Error("agy is signed out on this computer, so there is no account to keep. Run agy and sign in first.");
    inUse.credential = now;
    inUse.email = agyCredentialEmail(now);
    authStore.agyAdding = true;
    saveStore();
    let added = null;
    let watch = null;
    try {
      await agyUseCredential(null);
      const window = agySignInWindow();
      say(window
        ? "Sign in to the other Google account in the agy window that opened, then close that window."
        : "Run agy in a terminal, sign in to the other Google account, then quit agy.");
      const signedInAs = () => agyCredential().then((c) => (c && agyCredentialEmail(c) !== inUse.email ? c : null), () => null);
      /* the window says who signed in; without one, the sign-in appearing is the end */
      const done = window || new Promise((resolve) => { const t = setInterval(async () => { if (await signedInAs()) { clearInterval(t); setTimeout(resolve, 5000); } }, 3000); });
      watch = setInterval(async () => {
        const c = await signedInAs();
        if (c && window) say(`Signed in as ${agyCredentialEmail(c) || "the other account"}. Close the agy window to finish.`);
      }, 3000);
      await Promise.race([done, new Promise((_, reject) => setTimeout(() => reject(new Error("The sign-in took too long. Close agy and try again.")), AGY_ADD_MS).unref?.())]);
      added = await agyCredential();
    } finally {
      clearInterval(watch);
      await agyUseCredential(inUse.credential);
      delete authStore.agyAdding;
      saveStore();
    }
    if (!added) throw new Error("agy closed before signing in. Nothing changed.");
    const email = agyCredentialEmail(added);
    if (!email || [inUse, ...(authStore.reserves.antigravity || [])].some((a) => a?.email === email)) throw new Error("That Google account is already connected. Sign in to another one.");
    signedIn("antigravity", { source: "agy-cli", credential: added, email }, true);
  })().catch((e) => pendingFlows.set("antigravity", { status: "error", message: e.message }));
  return publicFlow(pendingFlows.get("antigravity"));
}

const CHAT = {
  antigravity: chatAgy,
  hoplite: chatHoplite,
  zed: chatZed,
  opencode: chatCli("opencode"),
  kilo: chatCli("kilo"),
  claude: chatClaude,
  openai: chatOpenAI,
  [GEMINI]: chatGeminiWeb,
};

/* ---------- Sign-in flows ---------- */

/* The desktop app hands the Bridge its own way of opening a link (Electron's
   shell.openExternal), which finds the browser the way the desktop does;
   run on its own, the Bridge uses the system's opener. A failure is kept
   and shown, and the Bridge window's Open button tries again. */
let opener = null;
export function bridgeSetOpener(fn) { opener = typeof fn === "function" ? fn : null; }
function systemOpen(url) {
  const done = (e) => { if (e) console.warn(`   Could not open the browser: ${e.message}`); };
  if (process.platform === "win32") execFile("cmd", ["/c", "start", "", url], done);
  else if (process.platform === "darwin") execFile("open", [url], done);
  else execFile("xdg-open", [url], done);
}
function openBrowser(url) {
  if (!opener) return systemOpen(url);
  Promise.resolve().then(() => opener(url)).catch((e) => {
    console.warn(`   Could not open the browser (${e?.message || e}); trying the system's opener.`);
    systemOpen(url);
  });
}

const signedIn = (id, entry, reserve = false) => {
  if (reserve) {
    authStore.reserves[id] = [...(authStore.reserves[id] || []), entry];
    saveStore();
    pendingFlows.set(id, { status: "complete", message: "Reserve account added. When the first one's usage runs out, the Bridge switches to it by itself." });
    return;
  }
  authStore[id] = entry;
  authStore.skipCli = authStore.skipCli.filter((p) => p !== id);
  modelCache.delete(id);
  saveStore();
  pendingFlows.set(id, { status: "complete" });
};

/* Device flows (GitHub, ChatGPT): show a code, poll until it is entered or
   the code expires. Works from any device. */
function pollDevice(id, flow, attempt) {
  const tick = async () => {
    if (pendingFlows.get(id) !== flow) return;
    if (Date.now() > flow.expires_at) {
      pendingFlows.set(id, { status: "error", message: "The code expired. Try again." });
      return;
    }
    try {
      const out = await attempt(flow);
      if (out === "done") return;
      if (out?.error) {
        pendingFlows.set(id, { status: "error", message: out.error });
        return;
      }
    } catch (e) {
      flow.lastError = e.message;
    }
    setTimeout(tick, flow.interval).unref();
  };
  setTimeout(tick, flow.interval).unref();
}

async function startOpenAIDeviceFlow(reserve = false) {
  const res = await upstreamFetch("https://auth.openai.com/api/accounts/deviceauth/usercode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: OPENAI_CLIENT_ID }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.device_auth_id) {
    throw new UpstreamError("Could not start ChatGPT sign-in. Turn on device code sign-in in ChatGPT → Settings → Security, then try again.", 502);
  }
  const flow = {
    status: "pending",
    user_code: data.user_code || data.usercode,
    verification_uri: "https://auth.openai.com/codex/device",
    device_auth_id: data.device_auth_id,
    interval: (Number(data.interval) || 5) * 1000,
    expires_at: Date.now() + 15 * 60000,
  };
  pendingFlows.set("openai", flow);
  pollDevice("openai", flow, async (f) => {
    const r = await upstreamFetch("https://auth.openai.com/api/accounts/deviceauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_auth_id: f.device_auth_id, user_code: f.user_code }),
    });
    /* 403/404 mean "not entered yet" */
    if (r.status === 403 || r.status === 404) return;
    if (!r.ok) return { error: `ChatGPT sign-in failed (${r.status}).` };
    const d = await r.json();
    const { res: tr, data: tok } = await postForm("https://auth.openai.com/oauth/token", {
      grant_type: "authorization_code",
      code: d.authorization_code,
      redirect_uri: "https://auth.openai.com/deviceauth/callback",
      client_id: OPENAI_CLIENT_ID,
      code_verifier: d.code_verifier,
    });
    if (!tr.ok || !tok.access_token) return { error: tok.error_description || tok.error || `ChatGPT token exchange failed (${tr.status}).` };
    const account = extractChatGptAccountId(tok) || "";
    if (reserve && account && [authStore.openai, ...(authStore.reserves.openai || [])].some((a) => a?.account_id === account)) return { error: "That ChatGPT account is already connected. Enter the code while signed in to another account." };
    signedIn("openai", {
      access_token: tok.access_token,
      refresh_token: tok.refresh_token || "",
      id_token: tok.id_token || "",
      account_id: account,
      expires_at: Date.now() + Number(tok.expires_in || 3600) * 1000,
      source: "device-flow",
    }, reserve);
    return "done";
  });
  return publicFlow(flow);
}

/* what the panel may see of a flow: never the device codes */
const publicFlow = (f) => (f ? { status: f.status, user_code: f.user_code, verification_uri: f.verification_uri, url: f.url, message: f.message || f.lastError, expires_at: f.expires_at } : null);

/* non-admin devices see only the coarse state, never the sign-in URL or device code */
const coarseFlow = (f) => (f ? { status: f.status } : null);

/* OpenCode and Kilo: the CLI on this computer, with every provider it is
   signed in to. Kilo signs in to its own account first, when it is not. */
function startCli(kind, { window } = {}) {
  const { name, install } = CLIS[kind];
  if (!window) throw new UpstreamError(`Connect ${name} in the Bridge window on the computer running it.`, 400);
  const current = pendingFlows.get(kind);
  if (current?.status === "pending") return publicFlow(current);
  if (!cliInstalled(kind)) throw new UpstreamError(`${name} is not installed on this computer. Install it (${install}), then select Sign in again.`, 400);
  pendingFlows.set(kind, { status: "pending", message: `Starting ${name} on this computer…` });
  (async () => {
    if (kind === "kilo") {
      await kiloSignIn(HOME, ({ url, code }) => {
        pendingFlows.set(kind, { status: "pending", message: "Approve the sign-in to Kilo in the browser.", url, ...(code ? { user_code: code } : {}) });
        openBrowser(url);
      });
    }
    if (!(await cliModels(kind, HOME)).length) throw new Error(`${name} has no models. Sign in to a provider in it (${kind} auth login), then select Sign in again.`);
    signedIn(kind, { source: `${kind}-cli`, ...(kind === "kilo" ? { email: await kiloProfile(HOME) } : {}) });
  })().catch((e) => pendingFlows.set(kind, { status: "error", message: e.message }));
  return publicFlow(pendingFlows.get(kind));
}

const START = {
  opencode: (o) => startCli("opencode", o),
  kilo: (o) => startCli("kilo", o),
  /* Antigravity (the app or agy) signed in on this computer is used at once;
     otherwise Google's sign-in page, when this build has the client for it */
  /* Only agy signed in on this computer: run it once to sign in, then select Sign in */
  async antigravity({ reserve } = {}) {
    if (reserve) return addAgyAccount();
    const st = await agyStatus({ fresh: true });
    if (!st.installed) throw new UpstreamError("Antigravity (agy) is not installed on this computer.", 400);
    if (!st.loggedIn) throw new UpstreamError("Run agy once on this computer and sign in, then select Sign in again.", 400);
    signedIn("antigravity", { source: "agy-cli" });
    return publicFlow(pendingFlows.get("antigravity"));
  },
  /* Zed's own browser sign-in: zed.dev hands the token back to a port on
     this computer, so it starts here, from the Bridge window */
  async zed({ local, reserve } = {}) {
    if (!local) throw new UpstreamError("Sign in to Zed from the Bridge window on the computer running it.", 400);
    const current = pendingFlows.get("zed");
    if (current?.status === "pending") return publicFlow(current);
    const say = (message, extra = {}) => pendingFlows.set("zed", { status: "pending", message, ...extra });
    say("Opening Zed's sign-in in the browser…");
    zedSignIn({
      open: (url) => {
        say(reserve ? "Approve the sign-in in the browser, signed in to the other account." : "Approve the sign-in in the browser.", { url });
        openBrowser(url);
      },
    }).then(async (creds) => {
      if (reserve && [authStore.zed, ...(authStore.reserves.zed || [])].some((a) => a?.user === creds.user)) throw new Error("That Zed account is already connected. Sign in with another one.");
      const who = await zedAccount(creds);
      signedIn("zed", { source: "zed", ...creds, org: who.org, login: who.login, plan: who.plan }, reserve);
    }).catch((e) => pendingFlows.set("zed", { status: "error", message: e.message }));
    return publicFlow(pendingFlows.get("zed"));
  },
  /* One click: on Windows Hoplite is set up in WSL if it is not yet, then
     its device sign-in opens in the browser; once approved, it is connected.
     A CLI already signed in is used at once. Nothing is installed before
     the user agrees to it in the Bridge window (`consent`). */
  async hoplite({ window, consent, reserve } = {}) {
    if (!window) throw new UpstreamError("Connect Hoplite in the Bridge window on the computer running it.", 400);
    const current = pendingFlows.get("hoplite");
    if (current?.status === "pending") return publicFlow(current);
    const say = (message, extra = {}) => pendingFlows.set("hoplite", { status: "pending", message, ...extra });
    const wsl = !!hopliteBinary()?.wsl;
    const login = () => hopliteLogin({ onUrl: (url) => {
      const code = new URL(url).searchParams.get("user_code");
      const where = reserve ? "Approve the sign-in in the browser, signed in to the other Hoplite account." : "Approve the sign-in in the browser.";
      say(code ? `${where} The page should show this code.` : where, { url, ...(code ? { user_code: code } : {}) });
      /* in WSL the CLI cannot open the browser itself */
      if (wsl) openBrowser(url);
    } });
    say("Checking Hoplite on this computer…");
    /* A reserve: the CLI signs in to the other account, its key is kept, and
       the account in use gets its own key back */
    if (reserve) {
      (async () => {
        const inUse = authStore.hoplite;
        inUse.key ||= await hopliteKey();
        if (!inUse.key) throw new Error("Could not read the key of the Hoplite account in use, so it could not be kept while another signs in.");
        inUse.org = (await hopliteStatus({ fresh: true })).org || inUse.org;
        saveStore();
        say("Opening Hoplite's sign-in in the browser…");
        await login();
        const key = await hopliteKey();
        const org = (await hopliteStatus({ fresh: true })).org;
        await hopliteUseKey(inUse.key);
        if (!key) throw new Error("Hoplite's sign-in finished, but its key could not be read.");
        if ([inUse, ...(authStore.reserves.hoplite || [])].some((a) => a?.key === key)) throw new Error("That Hoplite account is already connected. Approve the sign-in while signed in to another account.");
        signedIn("hoplite", { source: "hoplite-cli", key, ...(org ? { org } : {}) }, true);
      })().catch((e) => pendingFlows.set("hoplite", { status: "error", message: e.message }));
      return publicFlow(pendingFlows.get("hoplite"));
    }
    (async () => {
      let st = await hopliteStatus({ fresh: true });
      if (!st.loggedIn) {
        const missing = await hopliteMissing();
        if (missing.length && !consent) {
          const cli = missing.includes("hoplite");
          const pkgs = missing.filter((m) => m !== "hoplite");
          pendingFlows.set("hoplite", {
            status: "consent",
            message: `${cli ? "Hoplite's CLI is not installed yet." : "Hoplite needs a few more pieces."} The Bridge will install, inside WSL (the Linux on this computer): ${[cli && "Hoplite's CLI (from hoplite.sh)", pkgs.length && `${pkgs.join(", ")} (from Debian), so its sign-in can be saved`].filter(Boolean).join(" and ")}. It takes about a minute; nothing on Windows changes.`,
          });
          return;
        }
        if (missing.length) await hopliteSetup({ onStatus: say });
        st = await hopliteStatus({ fresh: true });
        if (!st.installed) throw new Error(HOPLITE_INSTALL);
      }
      if (!st.loggedIn) {
        say("Opening Hoplite's sign-in in the browser…");
        await login();
      }
      signedIn("hoplite", { source: "hoplite-cli" });
    })().catch((e) => pendingFlows.set("hoplite", { status: "error", message: e.message }));
    return publicFlow(pendingFlows.get("hoplite"));
  },
  /* Only from the Bridge window, after its warning: Claude Code signs in
     in the browser (or is signed in already), then the Bridge counts it. */
  async claude({ window, reserve } = {}) {
    if (!window) throw new UpstreamError("Connect Claude in the Bridge window on the computer running it.", 400);
    const current = pendingFlows.get("claude");
    if (current?.status === "pending") return publicFlow(current);
    /* a reserve signs in with a config folder of its own */
    if (reserve) {
      const config = `${AUTH_FILE}.claude-${crypto.randomBytes(4).toString("hex")}`;
      const inUse = claudeLive?.email || (await claudeStatus()).email;
      pendingFlows.set("claude", { status: "pending", message: "Finish signing in in the browser, signed in to the other Claude account." });
      claudeLogin({ config, onUrl: (url) => { const f = pendingFlows.get("claude"); if (f?.status === "pending") pendingFlows.set("claude", { ...f, url }); } }).then((st) => {
        const emails = [inUse, ...(authStore.reserves.claude || []).map((a) => a.email)];
        if (st.email && emails.includes(st.email)) throw new Error("That Claude account is already connected. Sign in with another one.");
        signedIn("claude", { source: "claude-code", plan: st.plan || "", email: st.email || "", configDir: config }, true);
      }).catch((e) => {
        fs.rmSync(config, { recursive: true, force: true });
        pendingFlows.set("claude", { status: "error", message: e.message });
      });
      return publicFlow(pendingFlows.get("claude"));
    }
    const s = await claudeStatus({ fresh: true });
    claudeLive = s;
    if (!s.installed) throw new UpstreamError("Claude Code is not installed on this computer.", 400);
    if (s.loggedIn) { signedIn("claude", { source: "claude-code", plan: s.plan || "" }); return publicFlow(pendingFlows.get("claude")); }
    pendingFlows.set("claude", { status: "pending", message: "Finish signing in in the browser." });
    claudeLogin({ onUrl: (url) => { const f = pendingFlows.get("claude"); if (f?.status === "pending") pendingFlows.set("claude", { ...f, url }); } }).then((st) => { claudeLive = st; signedIn("claude", { source: "claude-code", plan: st.plan || "" }); })
      .catch((e) => pendingFlows.set("claude", { status: "error", message: e.message }));
    return publicFlow(pendingFlows.get("claude"));
  },
  /* the Codex sign-in on this computer is used at once; otherwise a device code */
  async openai({ reserve } = {}) {
    if (reserve || !readJson(CODEX_AUTH())?.tokens?.refresh_token) return startOpenAIDeviceFlow(reserve);
    signedIn("openai", { source: "codex-cli" });
    return publicFlow(pendingFlows.get("openai"));
  },
  /* The user's own browser, on this computer only: Firefox's Google sign-in, or
     Chrome/Edge/Brave opened for signing in (Google refuses embedded windows). */
  async [GEMINI]({ local, reserve } = {}) {
    if (!local) throw new UpstreamError("Sign in from the Bridge window on the computer running it, or paste your gemini.google.com cookies below.", 400);
    if (!browserSignIn && process.env.NOVA_BRIDGE_GEMINI_BROWSER === "none") throw new UpstreamError("Browser sign-in is switched off: paste your gemini.google.com cookies instead.", 400);
    /* Connect pressed again while the browser is open: the same sign-in, not a second */
    const current = pendingFlows.get(GEMINI);
    if (current?.status === "pending" && !current.retry) return publicFlow(current);
    pendingFlows.set(GEMINI, { status: "pending", message: "Looking for your Google sign-in…" });
    const say = (message) => { if (pendingFlows.get(GEMINI)?.status === "pending") pendingFlows.set(GEMINI, { status: "pending", message }); };
    /* a reserve signs in in a browser profile of its own */
    const profile = reserve ? `${GEMINI_PROFILE}-${crypto.randomBytes(4).toString("hex")}` : geminiProfile();
    if (reserve) say("Sign in to the other Google account in the browser window, then close it.");
    const fetchCookies = (skipSaved) => (browserSignIn ? browserSignIn({ skipSaved, profile }) : getGeminiCookies({ profileDir: profile, interactive: true, onStatus: say, skipSaved }));
    const use = (r) => {
      if (r?.retryMessage) pendingFlows.set(GEMINI, { status: "pending", retry: true, message: r.retryMessage });
      else return geminiSignedIn(r?.cookies, r?.authuser || 0, "browser", { reserve, profile });
    };
    /* a background renewal has the same browser profile open: wait for it */
    Promise.resolve(geminiRenewal)
      .then(() => fetchCookies(false))
      /* the browser's saved sign-in Google has since ended: open the window to sign in again */
      .then((r) => Promise.resolve(use(r)).catch((e) => {
        if (e.status !== 401 || !r?.saved) throw e;
        say("That sign-in has ended. Sign in to Google in the browser window, then close it.");
        return Promise.resolve(fetchCookies(true)).then(use);
      }))
      .catch((e) => {
        if (reserve) forgetGeminiBrowser(profile).catch(() => {});
        pendingFlows.set(GEMINI, { status: "error", message: e.message });
      });
    return publicFlow(pendingFlows.get(GEMINI));
  },
};

/* ---------- Who may call ----------

   A browser lets any web page send a request to localhost, so with an open
   CORS policy any site you visit could use your subscriptions. Only explicitly configured website origins are let through. Requests with no Origin at all
   (curl, the Android app's native HTTP) are not from a web page. */
const PRIVATE_HOST = (h) => h === "localhost" || h === "[::1]" || (isIP(h) === 4 && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h));

/* The Nova desktop app serves Nova from this computer only, on a fixed port
   (desktop/main.cjs). Allowed past the origin check by default, and a device
   access request from it, over loopback, is approved as it asks: it is Nova
   on this very computer. A web page cannot claim that origin. */
const DESKTOP_PORT = Number(process.env.NOVA_DESKTOP_PORT) || 47615;
const desktopOrigin = (origin) => origin === `http://127.0.0.1:${DESKTOP_PORT}` || origin === `http://localhost:${DESKTOP_PORT}`;

export function originAllowed(origin) {
  if (!origin) return true;
  if (desktopOrigin(origin)) return true;
  return deviceAccess.allowsOrigin(origin) || String(process.env.NOVA_BRIDGE_ORIGINS || "").split(",").some(value => value.trim().replace(/\/+$/, "") === origin);
}

const isLoopback = (req) => /^(127\.|::1$|::ffff:127\.)/.test(req.socket.remoteAddress || "");
const peerAddress = (req) => String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");

/* ---------- The trusted network ----------

   Besides this computer, the Bridge answers only devices on one of its own
   local networks: a private address inside the range of one of this
   computer's network adapters (the Wi-Fi it is on). Anything else is
   dropped before it is read. Each approved device is tied to the network
   it was approved on. */
const ipNum = (ip) => ip.split(".").reduce((n, b) => (n * 256) + Number(b), 0);

/* ---------- Tailscale ----------

   With Tailscale on this computer and on a phone (same account), the phone
   reaches the Bridge at this computer's Tailscale address from anywhere:
   no port forwarding, nothing exposed to the internet. Tailscale's own
   sign-in is what admits a device to the tailnet; the Bridge still asks
   for its approval code. 100.64.0.0/10 is also carrier-grade NAT, so a
   peer there counts only while this computer has a Tailscale adapter. */
export const TAILNET = "tailnet";
export const inTailnetRange = (ip) => isIP(ip) === 4 && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);
export function tailnetIp(interfaces = os.networkInterfaces()) {
  for (const [name, list] of Object.entries(interfaces)) {
    if (!/tailscale|utun/i.test(name)) continue;
    const n = (list || []).find((a) => a.family === "IPv4" && inTailnetRange(a.address));
    if (n) return n.address;
  }
  return "";
}

/* `local`: the address on this computer the connection came in on. Only a
   connection that arrived on the Tailscale adapter is the tailnet; a
   100.64/10 neighbour on a carrier-NAT Wi-Fi arrives on the Wi-Fi. */
export function networkOf(address, local = "", ts = tailnetIp()) {
  if (inTailnetRange(address) && ts && local === ts) return TAILNET;
  if (isIP(address) !== 4 || !PRIVATE_HOST(address)) return null;
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family !== "IPv4" || n.internal || !n.netmask) continue;
      const mask = ipNum(n.netmask);
      /* a range wider than a /16 is not a home network */
      if (mask < ipNum("255.255.0.0")) continue;
      const base = (ipNum(n.address) & mask) >>> 0;
      if (((ipNum(address) & mask) >>> 0) === base) {
        const bits = n.netmask.split(".").reduce((c, b) => c + Number(b).toString(2).replace(/0/g, "").length, 0);
        return `${[base >>> 24, (base >>> 16) & 255, (base >>> 8) & 255, base & 255].join(".")}/${bits}`;
      }
    }
  }
  return null;
}
/* this computer, or a device on its own network; `net` for the latter */
function peerOf(req) {
  if (isLoopback(req)) return { ok: true, net: null };
  const net = networkOf(peerAddress(req), String(req.socket.localAddress || "").replace(/^::ffff:/, ""));
  return { ok: !!net, net };
}

/* ---------- Live numbers (for the Nova Bridge window) ----------

   Who has talked to the Bridge lately, and what is in flight right now. A
   device counts as active for DEVICE_TTL after its last request. */
const DEVICE_TTL = 5 * 60000;
const stats = { startedAt: 0, requests: 0, active: 0, errors: 0, devices: new Map(), last: null };

function noteDevice(req) {
  const raw = peerAddress(req);
  const local = isLoopback(req);
  const id = req.deviceId || (local ? "local" : raw);
  const ua = String(req.headers["user-agent"] || "");
  const kind = local ? "This computer" : /android|okhttp|capacitor/i.test(ua) ? "Android" : /iphone|ipad/i.test(ua) ? "iPhone" : /windows|macintosh|linux/i.test(ua) ? "Computer" : "Device";
  const d = stats.devices.get(id) || { id, deviceId: req.deviceId || null, address: local ? "localhost" : raw, kind, requests: 0 };
  d.kind = kind;
  d.address = local ? "localhost" : raw;
  d.requests++;
  d.lastSeen = Date.now();
  stats.devices.set(id, d);
}

/* Origin checks are not authentication. The key makes a caller an admin; an
   approved device, on the network it was approved on, may chat. */
function keyOk(req) {
  const sent = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(sent);
  const b = Buffer.from(KEY);
  req.deviceId = deviceAccess.authorize(sent, req.headers.origin, req.peer?.net || null);
  req.isAdmin = !!KEY && a.length === b.length && crypto.timingSafeEqual(a, b);
  return req.isAdmin || !!req.deviceId;
}

/* ---------- HTTP server ---------- */

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family !== "IPv4" || n.internal || n.address.startsWith("169.254.") || inTailnetRange(n.address)) continue;
      /* virtual adapters (WSL, Hyper-V, VirtualBox, Docker) are not reachable from a phone */
      const virtual = /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|loopback/i.test(name);
      out.push({ address: n.address, virtual });
    }
  }
  return out.sort((a, b) => a.virtual - b.virtual).map((n) => n.address);
}

function getLocalIp() {
  const all = lanAddresses();
  return all.find((a) => a.startsWith("192.168.")) || all.find((a) => /^(10|172)\./.test(a)) || all[0] || "";
}

/* this computer's own addresses, told to anyone who may reach it: a paired
   device keeps them, so it can follow the Bridge home and away */
function addresses() {
  const ip = getLocalIp();
  const ts = tailnetIp();
  return { lan: LAN && ip ? `http://${ip}:${PORT}/v1` : null, tailnet: LAN && ts ? `http://${ts}:${PORT}/v1` : null };
}

/* `reveal`: the caller may learn this computer's addresses (no web page
   but Nova's own; a native app sends no Origin) */
function statusPayload(full, admin = true, reveal = full) {
  if (full) autoDiscoverCliCredentials();
  const base = { ok: true, name: full ? os.hostname() : "Nova Bridge", port: PORT, ...(reveal ? addresses() : { lan: null, tailnet: null }), locked: true };
  if (!full) return { ...base, providers: {}, models: [] };
  const providers = {};
  for (const p of SUBSCRIPTION_PROVIDERS) {
    const s = authStore[p.id];
    providers[p.id] = {
      connected: isConnected(p.id),
      source: s?.source || null,
      project: s?.project || null,
      problem: s?.problem || null,
      flow: admin ? publicFlow(pendingFlows.get(p.id)) : coarseFlow(pendingFlows.get(p.id)),
    };
  }
  /* cached or curated rows only: health must answer at once */
  const models = connectedProviders().flatMap((p) => cachedModels(p));
  return { ...base, providers, models };
}

const json = (res, code, body, headers) => {
  if (res.headersSent) return res.end();
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
};

const errorBody = (status, message) => ({ error: { code: status, message } });

const BODY_LIMIT = 16 * 1024 * 1024;
function readBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    let refuse = null;
    req.setEncoding("utf8");
    req.on("data", (c) => {
      size += c.length;
      if (refuse) return;
      if (size > limit) {
        /* the rest is read and dropped (5 s at most): the sender reads the answer only once it has sent everything */
        raw = "";
        refuse = () => reject(new UpstreamError(limit === BODY_LIMIT ? "This chat's pictures are too large to send (over 16 MB). Remove some." : "Request too large.", 413));
        setTimeout(refuse, 5000).unref();
        return;
      }
      raw += c;
    });
    req.on("end", () => {
      if (refuse) return refuse();
      try { resolve(JSON.parse(raw || "{}")); } catch { reject(new UpstreamError("Invalid JSON.", 400)); }
    });
    req.on("error", reject);
    req.on("aborted", () => reject(new UpstreamError("Request disconnected.", 400)));
  });
}

async function handleChat(req, res) {
  const payload = await readBody(req);
  if (!Array.isArray(payload.messages) || !payload.messages.length) throw new UpstreamError("messages is required.", 400);
  const isStream = payload.stream === true;
  const connected = connectedProviders();
  let requestedModel = String(payload.model || "").trim();
  /* "auto" (or no model), like OpenRouter's: the first model a connected subscription offers */
  if (!requestedModel || requestedModel === "auto") {
    requestedModel = (await activeModelsList())[0]?.id || "";
    if (!requestedModel) {
      const problems = connected.map((p) => authStore[p]?.problem).filter(Boolean);
      throw new UpstreamError(problems[0] || "No subscription is connected. Connect one in Nova → Settings → Connection.", connected.length ? 403 : 401);
    }
  }
  const route = resolveSubscriptionModel(requestedModel, connected);
  if (res.destroyed) return;
  const responses = subscriptionReplies.get(route.provider) || new Set();
  responses.add(res); subscriptionReplies.set(route.provider, responses);
  res.once("close", () => { responses.delete(res); if (!responses.size) subscriptionReplies.delete(route.provider); });
  const model = requestedModel;
  const id = `gen-${Date.now().toString(36)}${crypto.randomBytes(4).toString("hex")}`;
  const created = Math.floor(Date.now() / 1000);
  const frame = (delta, finish = null, usage, status) => JSON.stringify({
    id,
    object: "chat.completion.chunk",
    created,
    model,
    provider: route.provider,
    choices: [{ index: 0, delta, finish_reason: finish }],
    ...(usage ? { usage } : {}),
    ...(status ? { nova_status: status } : {}),
  });

  /* stopped by Nova, or the upstream went quiet for too long */
  if (res.destroyed) return;
  const abort = new AbortController();
  let timedOut = false;
  let idle;
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => { timedOut = true; abort.abort(); }, IDLE_MS);
  };
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });
  touch();

  let opened = false;
  let text = "";
  let reasoning = "";
  let finish = null;
  let usage = null;
  const ctx = {
    signal: abort.signal,
    touch,
    open() {
      if (opened) return;
      opened = true;
      if (isStream) {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
        res.write(": NOVA BRIDGE PROCESSING\n\n");
      }
    },
    /* What the request is waiting on, for Nova to show ("Waiting for a free
       Gemini slot"). Opens the stream, so a later failure arrives as an error
       frame with its status code instead of as the HTTP status. Older Novas
       ignore the field: the frame's delta is empty. */
    status(text) {
      touch();
      if (!isStream || res.destroyed) return;
      ctx.open();
      res.write(`data: ${frame({}, null, undefined, String(text))}\n\n`);
    },
    emit(d) {
      touch();
      ctx.open();
      if (d.usage) usage = d.usage;
      if (d.finishReason) finish = d.finishReason;
      if (d.reasoning) {
        reasoning += d.reasoning;
        if (isStream) res.write(`data: ${frame({ role: "assistant", reasoning: d.reasoning, reasoning_content: d.reasoning })}\n\n`);
      }
      if (d.content) {
        text += d.content;
        if (isStream) res.write(`data: ${frame({ role: "assistant", content: d.content })}\n\n`);
      }
    },
  };

  try {
    /* a used-up account hands over to the next reserve, once per account */
    for (let tries = 1 + (authStore.reserves[route.provider]?.length || 0); ; ) {
      const used = authStore[route.provider];
      try {
        await CHAT[route.provider](payload, route.upstreamModel, ctx);
        break;
      } catch (e) {
        if (e.status !== 429 || text || reasoning || abort.signal.aborted || --tries < 1 || !(await nextAccount(route.provider, used))) throw e;
        ctx.status("That account ran out, switching to the next one");
      }
    }
    delete limitHits[route.provider];
    clearTimeout(idle);
    if (!text && finish === "content_filter") throw new UpstreamError("The reply was blocked by the provider's safety filter.", 422);
    if (!text && !reasoning) throw new UpstreamError("The model sent back an empty reply.", 502);
    if (isStream) {
      res.write(`data: ${frame({}, finish || "stop", usage)}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      json(res, 200, {
        id,
        object: "chat.completion",
        created,
        model,
        provider: route.provider,
        choices: [{ index: 0, message: { role: "assistant", content: text, ...(reasoning ? { reasoning, reasoning_content: reasoning } : {}) }, finish_reason: finish || "stop" }],
        ...(usage ? { usage } : {}),
      });
    }
  } catch (e) {
    clearTimeout(idle);
    if (abort.signal.aborted && !timedOut) return res.end();
    const status = timedOut ? 504 : e.status || 502;
    const msg = timedOut ? `The upstream sent nothing for ${IDLE_MS / 1000}s.` : e.message || "Upstream subscription request failed.";
    if (status === 429) limitHits[route.provider] = { at: new Date().toISOString(), message: msg.slice(0, 200) };
    /* never the upstream's own words: they can quote the conversation */
    console.warn(`Upstream request failed (HTTP ${status}) for ${model}${e.reason ? `: ${e.reason}` : ""}.`);
    if (opened && isStream) {
      res.write(`data: ${JSON.stringify(errorBody(status, msg))}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      json(res, status, errorBody(status, msg), e.retryAfter ? { "Retry-After": String(e.retryAfter) } : undefined);
    }
  }
}

async function handleAuth(req, res, provider, action) {
  if (!PROVIDER_IDS.includes(provider)) return json(res, 404, errorBody(404, `Unknown provider: ${provider}`));
  const body = await readBody(req);

  if (action === "logout") {
    await bridgeSignOut(provider);
    return json(res, 200, statusPayload(true));
  }

  if (action === "token") {
    const token = String(body.token || "").trim();
    if (!token) return json(res, 400, errorBody(400, "Token is required."));
    if (provider === GEMINI) {
      try {
        await bridgeSignInToken(GEMINI, token);
      } catch (e) {
        return json(res, e.status || 400, errorBody(e.status || 400, e.message));
      }
      return json(res, 200, statusPayload(true));
    }
    if (provider === "claude") return json(res, 400, errorBody(400, "Connect Claude in the Bridge window."));
    if (provider !== "openai") return json(res, 400, errorBody(400, "Connect that service in the Bridge window."));
    signedIn("openai", { access_token: token, expires_at: jwtExpiry(token), source: "manual" });
    /* check it works before saying so */
    try {
      await ensureOpenAIAuth();
    } catch (e) {
      authStore[provider] = null;
      saveStore();
      return json(res, e.status || 400, errorBody(e.status || 400, e.message));
    }
    return json(res, 200, statusPayload(true));
  }

  if (action === "models" && provider === GEMINI) {
    try {
      return json(res, 200, { models: bridgeGeminiModels(body) });
    } catch (e) {
      return json(res, e.status || 400, errorBody(e.status || 400, e.message));
    }
  }

  /* the browser opens on this computer only when the sign-in started here */
  if (action === "start") return json(res, 200, await START[provider]({ local: isLoopback(req) }));
  return json(res, 404, errorBody(404, `Unknown action: ${action}`));
}

/* ---------- Sync between devices ----------

   The Bridge keeps one shared copy of the library: the last Nova backup a
   device sent it, as the file and a small note of who sent it and when.
   Other devices read the note, download the file and merge it into their
   own data or replace it (the app decides; the Bridge only stores). The
   file is streamed to disk, never held whole: a library with pictures can
   be hundreds of MB. Written through a .part and renamed, so the copy under
   the real name is always complete. Only a device with a credential (the
   key or an approved device) may use it. */
const SYNC_DIR = process.env.NOVA_BRIDGE_SYNC_DIR || `${AUTH_FILE}.sync`;
const SYNC_FILE = path.join(SYNC_DIR, "library.json");
const SYNC_META = path.join(SYNC_DIR, "library.meta.json");
const SYNC_LIMIT = Number(process.env.NOVA_BRIDGE_SYNC_LIMIT) || 1024 * 1024 * 1024;

export function syncMeta() {
  try {
    const meta = JSON.parse(fs.readFileSync(SYNC_META, "utf8"));
    if (meta && Number(meta.rev) > 0 && fs.existsSync(SYNC_FILE)) return meta;
  } catch {}
  return { rev: 0 };
}

const header = (req, name, max = 200) => {
  let v = String(req.headers[name] || "");
  try { v = decodeURIComponent(v); } catch {}
  return v.replace(/[\u0000-\u001f]/g, "").slice(0, max);
};

/* a device that last saw an older copy must not overwrite a newer one
   blindly: it says which revision it based its upload on */
function checkSyncBase(req) {
  const base = req.headers["x-nova-base-rev"];
  const rev = syncMeta().rev;
  if (rev && base != null && base !== "" && Number(base) !== rev) throw Object.assign(new UpstreamError("Another device synced since this one last did. Get its changes first.", 409), { rev });
}

async function receiveSync(req) {
  fs.mkdirSync(SYNC_DIR, { recursive: true, mode: 0o700 });
  const part = `${SYNC_FILE}.${crypto.randomUUID()}.part`;
  const out = fs.createWriteStream(part, { mode: 0o600 });
  let size = 0;
  let head = "";
  try {
    await new Promise((resolve, reject) => {
      const fail = (e) => { req.unpipe?.(out); out.destroy(); reject(e); };
      req.on("data", (c) => {
        size += c.length;
        if (head.length < 64) head += c.toString("utf8", 0, 64);
        if (size > SYNC_LIMIT) { fail(new UpstreamError("That library is larger than this Bridge accepts.", 413)); req.destroy(); return; }
        if (!out.write(c)) { req.pause(); out.once("drain", () => req.resume()); }
      });
      req.on("end", () => out.end(resolve));
      req.on("aborted", () => fail(new UpstreamError("The upload was cut off.", 400)));
      req.on("error", fail);
      out.on("error", fail);
    });
    if (!/^\s*\{\s*"app"\s*:\s*"nova"/.test(head)) throw new UpstreamError("That is not a Nova backup.", 400);
    checkSyncBase(req); // again: another device may have finished sending meanwhile
    const prev = syncMeta();
    const meta = {
      /* the clock, not a count: a new Bridge's copy never matches a revision seen on another */
      rev: Math.max((Number(prev.rev) || 0) + 1, Date.now()),
      at: Date.now(),
      bytes: size,
      device: header(req, "x-nova-device", 60) || "Nova device",
      summary: header(req, "x-nova-summary"),
      version: header(req, "x-nova-version", 30),
    };
    fs.renameSync(part, SYNC_FILE);
    fs.writeFileSync(`${SYNC_META}.tmp`, JSON.stringify(meta), { mode: 0o600 });
    fs.renameSync(`${SYNC_META}.tmp`, SYNC_META);
    return meta;
  } catch (e) {
    try { fs.unlinkSync(part); } catch {}
    throw e;
  }
}

async function handleSync(req, res, pathname) {
  if (!req.isAdmin && !req.deviceId) return json(res, 403, errorBody(403, "Sync needs this device approved in the Bridge window. Request device access in Settings → Connection."));
  const data = pathname.endsWith("/data");
  if (req.method === "GET" && !data) return json(res, 200, syncMeta());
  if (req.method === "GET") {
    const meta = syncMeta();
    if (!meta.rev) return json(res, 404, errorBody(404, "Nothing has been synced to this Bridge yet."));
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Length": fs.statSync(SYNC_FILE).size, "X-Nova-Rev": String(meta.rev) });
    return new Promise((resolve) => {
      const file = fs.createReadStream(SYNC_FILE);
      file.on("error", () => { res.destroy(); resolve(); });
      res.on("close", () => { file.destroy(); resolve(); });
      file.pipe(res);
    });
  }
  if (req.method === "PUT" && !data) {
    try {
      checkSyncBase(req);
      return json(res, 200, await receiveSync(req));
    } catch (e) {
      if (e.status !== 409) throw e;
      req.resume();
      return json(res, 409, { ...errorBody(409, e.message), rev: e.rev });
    }
  }
  return json(res, 405, errorBody(405, "Use GET or PUT."));
}

export const server = http.createServer(async (req, res) => {
  /* not this computer and not its own network: no answer at all */
  req.peer = peerOf(req);
  if (!req.peer.ok) { req.socket.destroy(); return; }
  const origin = req.headers.origin;
  const pathname = new URL(req.url, "http://localhost").pathname.replace(/\/+$/, "");
  const pairingPath = ["/pair/request", "/pair/status"].includes(pathname);
  let pairingOrigin = false;
  try {
    const url = new URL(origin);
    pairingOrigin = origin === url.origin && (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)));
  } catch {}
  const trustedOrigin = originAllowed(origin);
  const publicHealth = ["/health", "/v1/health"].includes(pathname) && ["GET", "OPTIONS"].includes(req.method);
  if (!trustedOrigin && !(pairingOrigin && ((pairingPath && ["POST", "OPTIONS"].includes(req.method)) || publicHealth))) {
    console.warn(`[${new Date().toLocaleTimeString()}] refused a request from ${origin}`);
    return json(res, 403, errorBody(403, `Origin ${origin} is not allowed.`));
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Title, HTTP-Referer, X-Nova-Device, X-Nova-Summary, X-Nova-Version, X-Nova-Base-Rev");
  res.setHeader("Access-Control-Expose-Headers", "X-Nova-Rev, Retry-After");
  /* Chrome's private network access check for a page reaching a LAN address */
  if (req.headers["access-control-request-private-network"]) {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  const key = keyOk(req);
  if (key !== false) noteDevice(req);

  try {
    /* health answers everyone allowed, but tells a device without the key only that it is locked */
    if (req.method === "GET" && (pathname === "" || pathname === "/health" || pathname === "/v1/health")) {
      return json(res, 200, { ...statusPayload(key !== false && trustedOrigin, !!req.isAdmin || isLoopback(req), trustedOrigin), management: !!req.isAdmin && trustedOrigin });
    }
    if (req.method === "POST" && ["/pair/request", "/pair/status"].includes(pathname)) {
      const deadline = setTimeout(() => req.destroy(), 5000);
      let body;
      try { body = await readBody(req, 2048); } finally { clearTimeout(deadline); }
      const result = pathname === "/pair/request"
        ? deviceAccess.request(body, isLoopback(req) ? "localhost" : peerAddress(req), origin, { net: req.peer.net, auto: isLoopback(req) && desktopOrigin(origin) })
        : deviceAccess.status(body.id, body.token);
      return json(res, 200, result);
    }
    if (key === false) return json(res, 401, errorBody(401, "Request access in Nova, then approve the matching code in the Bridge window."));

    if (req.method === "GET" && (pathname === "/v1/models" || pathname === "/models")) {
      return json(res, 200, { object: "list", data: await activeModelsList() });
    }

    if (req.method === "GET" && (pathname === "/v1/usage" || pathname === "/usage")) {
      return json(res, 200, await usagePayload({ raw: new URL(req.url, "http://x").searchParams.has("raw") }));
    }

    if (pathname === "/v1/sync" || pathname === "/sync" || pathname === "/v1/sync/data" || pathname === "/sync/data") {
      return await handleSync(req, res, pathname);
    }

    if (req.method === "POST" && (pathname === "/v1/chats/forget" || pathname === "/chats/forget")) {
      const body = await readBody(req, 256 * 1024);
      return json(res, 200, { forgotten: forgetChats(Array.isArray(body.chats) ? body.chats : []) });
    }

    if (req.method === "POST" && pathname.startsWith("/auth/")) {
      /* Authentication changes require the same key as model requests. */
      const [, , provider, action = "start"] = pathname.split("/");
      if (!req.isAdmin) return json(res, 403, errorBody(403, "Manage subscriptions in the Bridge window."));
      return await handleAuth(req, res, provider, action);
    }

    if (req.method === "POST" && (pathname === "/v1/chat/completions" || pathname === "/chat/completions")) {
      stats.requests++;
      stats.active++;
      if (req.deviceId) {
        const replies = deviceReplies.get(req.deviceId) || new Set();
        replies.add(res); deviceReplies.set(req.deviceId, replies);
        res.once("close", () => { replies.delete(res); if (!replies.size) deviceReplies.delete(req.deviceId); });
      }
      try { return await handleChat(req, res); } finally { stats.active--; }
    }

    if (req.method === "POST" && (pathname === "/v1/images/generations" || pathname === "/images/generations")) {
      stats.requests++;
      stats.active++;
      try { return await handleImages(req, res); } finally { stats.active--; }
    }

    if (req.method === "POST" && (pathname === "/v1/audio/speech" || pathname === "/audio/speech")) {
      return json(res, 501, errorBody(501, "Nova Bridge cannot read aloud: ChatGPT, Claude and Gemini subscriptions have no speech API. Use the device voice or an OpenAI key."));
    }

    json(res, 404, errorBody(404, `Not found: ${pathname}`));
  } catch (e) {
    stats.errors++;
    stats.last = { at: Date.now(), message: e.message };
    json(res, e.status || 500, errorBody(e.status || 500, e.message), e.status === 413 ? { Connection: "close" } : undefined);
  }
});
/* one bad socket must never take the Bridge down */
server.on("clientError", (_e, socket) => { try { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); } catch {} });
server.requestTimeout = 0;
const sockets = new Set();
server.on("connection", (sock) => { sockets.add(sock); sock.on("close", () => sockets.delete(sock)); });

/* ---------- Being found on the network ----------

   Nova on a phone broadcasts NOVA_BRIDGE_DISCOVER to this port over UDP;
   the answer comes from this computer's address, which is all it needs. */
let finderSocket = null;
function startFinder() {
  const finder = dgram.createSocket({ type: "udp4", reuseAddr: true });
  finder.on("message", (msg, rinfo) => {
    if (!msg.toString("utf8").startsWith("NOVA_BRIDGE_DISCOVER")) return;
    /* found only from this computer's own network */
    if (!networkOf(rinfo.address)) return;
    const reply = Buffer.from(JSON.stringify({ nova: "bridge", port: PORT, name: os.hostname() }));
    finder.send(reply, rinfo.port, rinfo.address, () => {});
  });
  finder.on("error", (e) => {
    console.warn(`⚠️  Network discovery is off (${e.message}). Phones can still use the address below.`);
    try { finder.close(); } catch {}
  });
  finder.bind(PORT, "0.0.0.0");
  finderSocket = finder;
}

/* ---------- Running it ----------

   startBridge / stopBridge / bridgeInfo are what the Nova Bridge window
   (bridge/app/) drives; `npm run bridge` uses the same calls. */

export function startBridge() {
  if (server.listening) return Promise.resolve(bridgeInfo());
  if (!KEY) return Promise.reject(new Error("Open Nova Bridge from its window: it makes its own key."));
  return new Promise((resolve, reject) => {
    const fail = (e) => reject(new Error(e.code === "EADDRINUSE" ? `Port ${PORT} is already in use. Is another Nova Bridge running? Close it, or set PORT.` : e.message));
    server.once("error", fail);
    server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1", () => {
      server.off("error", fail);
      stats.startedAt = Date.now();
      stats.requests = 0;
      stats.errors = 0;
      stats.devices.clear();
      if (LAN) startFinder();
      if (authStore.claude) checkClaude();
      if (isConnected(GEMINI)) {
        startGeminiRotation();
        withGeminiSignIn(() => readyGemini()).catch((e) => console.warn(`   ${GEMINI}: ${e.message}`));
      }
      resolve(bridgeInfo());
    });
  });
}

/* Stops listening, ends open replies and frees the port at once. */
export function stopBridge() {
  return new Promise((resolve) => {
    try { finderSocket?.close(); } catch {}
    finderSocket = null;
    stopGeminiRotation();
    for (const sock of sockets) { try { sock.destroy(); } catch {} }
    if (!server.listening) return resolve();
    server.close(() => resolve());
    setTimeout(resolve, 1500).unref();
  });
}

/* what the Bridge window may show of a sign-in in progress or just failed */
/* who an account is, for the Bridge window's list of accounts: its e-mail or
   login where the sign-in tells, else where the sign-in lives */
const SIGN_IN_PLACES = { "codex-cli": "The Codex CLI's sign-in", "agy-cli": "agy's sign-in on this computer", "hoplite-cli": "The hoplite CLI's sign-in", "claude-code": "Claude Code's sign-in", "opencode-cli": "The opencode CLI on this computer", "kilo-cli": "The kilo CLI on this computer", browser: "A browser sign-in", manual: "A pasted sign-in" };
/* who an account is, or null when its sign-in does not tell. Hoplite's key
   is per workspace and tells no e-mail: its workspace, the one the CLI
   uses right now for the account in use. */
function accountName(id, e, inUse) {
  if (id === "hoplite") return (inUse && hopliteLastStatus()?.org) || e.org || null;
  if (id === "antigravity" && inUse && agyLive.email) return agyLive.email;
  const token = e.id_token || (inUse && e.source === "codex-cli" ? readJson(CODEX_AUTH())?.tokens?.id_token : null);
  const claims = parseJwtClaims(token) || {};
  return e.email || e.login || claims.email || claims["https://api.openai.com/profile"]?.email || (inUse && id === "claude" ? claudeLive?.email : null) || null;
}
function accountLabel(id, e, inUse) {
  const who = accountName(id, e, inUse);
  if (who) return who;
  if (e.key) return `Key ending ${String(e.key).slice(-4)}`;
  return SIGN_IN_PLACES[e.source] || "Signed in";
}
const accountsOf = (id) => [authStore[id], ...(authStore.reserves[id] || [])].filter(Boolean).map((e, i) => accountLabel(id, e, i === 0));

const bridgeFlow = (id) => {
  const f = pendingFlows.get(id);
  if (!f || !["pending", "error", "consent"].includes(f.status) || !(f.message || f.lastError || f.user_code)) return null;
  return {
    status: f.status,
    message: f.message || f.lastError || (f.user_code ? "Enter this code on the page that opens." : ""),
    ...(f.url || f.verification_uri ? { url: f.url || f.verification_uri } : {}),
    ...(f.user_code ? { code: f.user_code } : {}),
  };
};

export function bridgeInfo() {
  const now = Date.now();
  if (authStore.claude) checkClaude();
  /* keeps the Hoplite workspace shown current (cached a minute) */
  if (authStore.hoplite) hopliteStatus().catch(() => {});
  if (authStore.antigravity) checkAgy();
  const connected = connectedProviders();
  const models = connected.flatMap((p) => cachedModels(p));
  /* every approved device, with what it did lately; the live entries of
     devices not approved (the administrator key) are left out */
  const seen = new Map([...stats.devices.values()].filter((d) => d.deviceId).map((d) => [d.deviceId, d]));
  const sessions = deviceAccess.list().filter((d) => d.status === "approved").map((d) => {
    const live = seen.get(d.id);
    return { id: d.id, name: d.name, address: live?.address || d.address, kind: live?.kind || (d.address === "localhost" ? "This computer" : "Device"), local: d.address === "localhost", requests: live?.requests || 0, lastSeen: live?.lastSeen || 0, active: !!live && now - live.lastSeen < DEVICE_TTL, replying: (deviceReplies.get(d.id)?.size || 0) > 0 };
  }).sort((a, b) => b.active - a.active || b.lastSeen - a.lastSeen);
  return {
    running: server.listening,
    problem: storeProblem,
    port: PORT,
    local: `http://localhost:${PORT}/v1`,
    ...addresses(),
    startedAt: stats.startedAt,
    active: stats.active,
    requests: stats.requests,
    errors: stats.errors,
    lastError: stats.last,
    subscriptions: SUBSCRIPTION_PROVIDERS.map((p) => ({ id: p.id, name: p.name || p.id, connected: connected.includes(p.id), problem: authStore[p.id]?.problem || null, flow: bridgeFlow(p.id),
      ...(RESERVES.has(p.id) ? { reserves: authStore.reserves[p.id]?.length || 0 } : {}),
      ...(connected.includes(p.id) ? { accounts: accountsOf(p.id), account: accountName(p.id, authStore[p.id], true) } : {}),
      ...(authStore[p.id]?.source === "opencode-cli" ? { note: "Using the opencode CLI on this computer" } : authStore[p.id]?.source === "kilo-cli" ? { note: authStore[p.id].email ? `Signed in as ${authStore[p.id].email}` : "Using the kilo CLI on this computer" } : {}),
      ...(authStore[p.id]?.source === "agy-cli" ? { note: "Using agy on this computer" } : authStore[p.id]?.source === "hoplite-cli" ? { note: "Using the hoplite CLI on this computer" } : authStore[p.id]?.source === "zed" && authStore[p.id].login ? { note: `Signed in as ${authStore[p.id].login}` } : {}) })),
    pairedDevices: deviceAccess.list(),
    pending: deviceAccess.list().filter((d) => d.status === "pending"),
    sessions,
    blocked: deviceAccess.blockedList(),
    devices: [...stats.devices.values()].filter((d) => now - d.lastSeen < DEVICE_TTL).sort((a, b) => b.lastSeen - a.lastSeen),
    models: models.map((m) => ({ id: m.id, name: m.name || m.id })),
  };
}

export function bridgeDevice(id, action) {
  deviceAccess.decide(id, action);
  if (action === "revoke" || action === "block") {
    for (const response of deviceReplies.get(id) || []) response.destroy();
    deviceReplies.delete(id);
  }
}

export async function bridgeSignOut(provider) {
  if (!PROVIDER_IDS.includes(provider)) throw new Error("Unknown subscription.");
  /* with a reserve, the next account takes over */
  const [heir, ...rest] = authStore.reserves[provider] || [];
  if (heir && authStore[provider]) {
    const gone = authStore[provider];
    await useAccount(provider, heir);
    authStore.reserves[provider] = rest;
    saveStore();
    forgetAccount(provider, gone);
    pendingFlows.delete(provider);
    return;
  }
  const gone = authStore[provider];
  const next = { ...authStore, [provider]: null, skipCli: [...new Set([...authStore.skipCli, provider])] };
  fs.writeFileSync(AUTH_FILE + ".tmp", JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(AUTH_FILE + ".tmp", AUTH_FILE);
  authStore = next;
  for (const response of subscriptionReplies.get(provider) || []) response.destroy();
  subscriptionReplies.delete(provider);
  pendingFlows.delete(provider);
  modelCache.delete(provider);
  if (provider === "claude") claudeUseConfig(null);
  if (provider === GEMINI) {
    stopGeminiRotation();
    geminiSess = null;
    geminiAppList = null;
    forgetGeminiBrowser(geminiProfile(gone)).catch(() => {});
  }
  if (gone?.configDir) forgetAccount(provider, gone);
}

/* Models from each connected subscription, fetched live (the cached list can be short). */
export async function bridgeModels() {
  return (await activeModelsList()).map((m) => ({ id: m.id, name: m.name || m.id }));
}

/* Start the sign-in for a provider from the Bridge window. */
export async function bridgeSignIn(provider, { consent = false, reserve = false } = {}) {
  if (!START[provider]) throw new Error(`Unknown provider: ${provider}`);
  if (reserve && (!RESERVES.has(provider) || !isConnected(provider))) throw new Error("Connect this service first, then add a reserve account.");
  storeProblem = "";
  return START[provider]({ local: true, window: true, consent: consent === true, reserve: reserve === true });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.on("uncaughtException", (e) => console.error("Unexpected error:", e));
  process.on("unhandledRejection", (e) => console.error("Unexpected error:", e));
  startBridge().then(() => {
    const ip = getLocalIp();
    const active = connectedProviders();
    console.log(`
⚡ Nova Bridge is running
   This computer:   http://localhost:${PORT}/v1
   Other devices:   ${LAN && ip ? `${ip} (same network, approved in the Bridge window)` : "disabled (this computer only)"}
   Tailscale:       ${!LAN ? "disabled" : tailnetIp() ? `${tailnetIp()} (your devices, from anywhere)` : "not found (install it to reach this computer away from home)"}
   Connected:       ${active.length ? active.join(", ") : "nothing yet (Nova → Settings → Connection)"}
`);
    if (process.platform === "win32") console.log("   If Windows asks whether Node.js may use the network, allow Private networks so your phone can reach it.\n");
  }, (e) => { console.error(`⚠️  ${e.message}`); process.exit(1); });
}
