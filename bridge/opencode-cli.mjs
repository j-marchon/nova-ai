/* OpenCode and Kilo (Kilo's CLI is built on OpenCode's): the CLI's own
   headless server, `<cli> serve`, run by the Bridge on this computer. Every
   provider the CLI is signed in to (OpenCode Zen and Go, the Kilo Gateway,
   API keys the user added to it) is reached through it, so each provider's
   own request format and prompt caching are the CLI's business.

   Each Nova chat is one CLI session (bridge.mjs, inThread): the first reply
   sends the whole chat, later ones only what is new, and the CLI replays the
   session to the model, so its opening is read from the provider's cache
   (measured on Kilo: 6336 of 7198 input tokens cached on a second turn).

   The server runs in a folder of its own with a config that adds a "nova"
   agent: no tools, and a one-line prompt in place of the coding agent's
   (~7k tokens down to ~700 a turn). It listens on 127.0.0.1 with a random
   password (<CLI>_SERVER_PASSWORD, basic auth as user <cli>).

   Read from the servers' own OpenAPI (/doc), OpenCode 1.18 and Kilo 7.8,
   Dec 2026. */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";
export const CLIS = {
  opencode: { name: "OpenCode", exe: "opencode", pkg: "opencode-ai", native: (p) => `opencode-${p}`, config: "opencode.json", install: "npm i -g opencode-ai" },
  kilo: { name: "Kilo", exe: "kilo", pkg: "@kilocode/cli", native: (p) => `@kilocode/cli-${p}`, config: "kilo.json", install: "npm i -g @kilocode/cli" },
};
const START_MS = 60000;
/* a retry the CLI schedules further off than this is a used-up limit, not a busy moment */
const RETRY_WAIT_MS = 60000;
const AGENT = "nova";
const CONFIG = {
  agent: { [AGENT]: { mode: "primary", description: "Nova roleplay replies", prompt: "Follow the instructions in the conversation.", tools: { "*": false }, permission: { "*": "deny" } } },
  instructions: [],
  share: "disabled",
  autoupdate: false,
  snapshot: false,
};

const fail = (message, status = 502, extra = {}) => Object.assign(new Error(message), { status, ...extra });

/* { bin, pre, node } to spawn, or null. NOVA_BRIDGE_<CLI>_BIN names a Node
   script to run instead (tests). The npm package's native program is run
   itself where it can be found: a .cmd shim would need a shell, and a Node
   wrapper killed on exit would leave the program it started running. */
export function cliBinary(kind, env = process.env) {
  const c = CLIS[kind];
  const node = (file) => ({ bin: process.execPath, pre: [file], node: true });
  const own = env[`NOVA_BRIDGE_${kind.toUpperCase()}_BIN`];
  if (own) return node(own);
  const home = os.homedir();
  const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  const npm = WIN ? path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "npm", "node_modules") : null;
  const plat = `${WIN ? "windows" : process.platform}-${process.arch}`;
  const exe = WIN ? `${c.exe}.exe` : c.exe;
  const tries = [
    ...(npm ? [path.join(npm, c.pkg, "bin", exe), path.join(npm, c.pkg, "node_modules", c.native(plat), "bin", exe), path.join(npm, c.native(plat), "bin", exe)] : []),
    ...String(env.PATH || env.Path || "").split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe)),
    path.join(home, `.${c.exe}`, "bin", exe),
    path.join(home, ".local", "bin", exe),
    ...(WIN ? [] : ["/usr/local/bin", "/opt/homebrew/bin"].map((d) => path.join(d, exe))),
  ];
  const file = tries.find(isFile);
  if (file) return { bin: file, pre: [] };
  /* the package's own entry, run with Node (Kilo's on Windows) */
  if (npm) {
    try {
      const bin = JSON.parse(fs.readFileSync(path.join(npm, c.pkg, "package.json"), "utf8")).bin;
      const rel = typeof bin === "string" ? bin : bin?.[c.exe];
      const entry = rel && path.join(npm, c.pkg, rel);
      if (entry && isFile(entry)) return /\.exe$/i.test(entry) ? { bin: entry, pre: [] } : node(entry);
    } catch {}
  }
  return null;
}

export const cliInstalled = (kind) => !!cliBinary(kind);

/* ---------- the server ---------- */

const servers = new Map();
const children = new Set();
process.once("exit", () => { for (const c of children) try { c.kill(); } catch {} });

/* The CLI's server for `kind`, started once: { url, auth } */
export function cliServer(kind, home) {
  let s = servers.get(kind);
  if (!s) {
    s = startServer(kind, home);
    servers.set(kind, s);
    s.catch(() => servers.delete(kind));
  }
  return s;
}

function startServer(kind, home) {
  const c = CLIS[kind];
  const found = cliBinary(kind);
  if (!found) return Promise.reject(fail(`${c.name} is not installed on this computer. Install it (${c.install}), then select Sign in again.`, 400));
  const dir = path.join(home || os.homedir(), `.nova-bridge-${kind}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, c.config), JSON.stringify(CONFIG, null, 2));
  const password = crypto.randomBytes(24).toString("base64url");
  const env = { ...process.env, [`${c.exe.toUpperCase()}_SERVER_PASSWORD`]: password, NO_COLOR: "1" };
  if (found.node) env.ELECTRON_RUN_AS_NODE = "1";
  return new Promise((resolve, reject) => {
    const child = spawn(found.bin, [...found.pre, "serve", "--port", "0", "--hostname", "127.0.0.1"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    children.add(child);
    let out = "";
    const timer = setTimeout(() => { child.kill(); reject(fail(`${c.name}'s server did not start.`)); }, START_MS);
    const read = (b) => {
      out = (out + b).slice(-4000);
      const url = out.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (url) { clearTimeout(timer); resolve({ url, auth: `Basic ${Buffer.from(`${c.exe}:${password}`).toString("base64")}` }); }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", (e) => { clearTimeout(timer); reject(fail(`${c.name} could not start: ${e.message}`)); });
    child.on("exit", (code) => {
      children.delete(child);
      servers.delete(kind);
      clearTimeout(timer);
      reject(fail(`${c.name}'s server stopped (${code}). ${out.trim().split("\n").pop() || ""}`.trim()));
    });
  });
}

async function api(kind, home, pathname, { method = "GET", body, signal } = {}) {
  const s = await cliServer(kind, home);
  const r = await fetch(s.url + pathname, {
    method,
    signal,
    headers: { Authorization: s.auth, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 404) throw fail(`${CLIS[kind].name} no longer has that.`, 502, { gone: true });
  if (!r.ok) throw fail(`${CLIS[kind].name} answered ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}

/* ---------- models ---------- */

/* [{ id: "<provider>/<model>", name, ctx }] for every provider the CLI is signed in to: text models only */
export async function cliModels(kind, home) {
  const d = await api(kind, home, "/provider");
  const on = new Set(d?.connected || []);
  return (d?.all || []).filter((p) => on.has(p.id)).flatMap((p) => Object.values(p.models || {})
    .filter((m) => m?.id && m.capabilities?.output?.text !== false && !m.capabilities?.output?.image && !/^(deprecated|disabled)$/.test(m.status || ""))
    .map((m) => ({ id: `${p.id}/${m.id}`, name: `${m.name || m.id} · ${p.name || p.id}`, ctx: m.limit?.context || null })));
}

/* ---------- sign-in (Kilo's own account) ---------- */

/* Kilo's device sign-in through its server. `show({ url, code })` while it
   waits; resolves once approved. Nothing to do when Kilo is signed in. */
export async function kiloSignIn(home, show) {
  const st = await api("kilo", home, "/kilo/auth-status").catch(() => null);
  if (st?.authenticated) return;
  const a = await api("kilo", home, "/provider/kilo/oauth/authorize", { method: "POST", body: { method: 0 } });
  if (!/^https:\/\//.test(a?.url || "")) throw fail("Kilo did not offer a sign-in page.");
  show({ url: a.url, code: new URL(a.url).searchParams.get("code") || "" });
  await api("kilo", home, "/provider/kilo/oauth/callback", { method: "POST", body: { method: 0 } });
}

export async function kiloProfile(home) {
  const p = await api("kilo", home, "/kilo/profile").catch(() => null);
  return p?.email || p?.user?.email || p?.profile?.email || null;
}

/* ---------- a reply ---------- */

/* An error the CLI reports, as the status Nova should see: a limit is a 429
   (a reserve or another service takes over), a sign-in problem a 401 */
function errorOf(kind, e) {
  const msg = String(e?.data?.message || e?.message || e?.name || "The model failed.").slice(0, 300);
  const code = Number(e?.data?.statusCode) || 0;
  const status = code === 429 || /rate.?limit|quota|usage (limit|exceeded)|free (usage|limit)|insufficient|credits?/i.test(msg) ? 429 : code === 401 || code === 403 || /ProviderAuthError/.test(e?.name || "") ? 401 : 503;
  return fail(`${CLIS[kind].name}: ${msg}`, status);
}

/* The server's event stream, read until `on(event)` returns true */
async function events(kind, home, signal, on) {
  const s = await cliServer(kind, home);
  const r = await fetch(`${s.url}/event`, { headers: { Authorization: s.auth, Accept: "text/event-stream" }, signal });
  if (!r.ok || !r.body) throw fail(`${CLIS[kind].name}'s event stream failed (${r.status}).`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  return {
    async run() {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw fail(`${CLIS[kind].name}'s server closed the reply.`);
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line.startsWith("data:")) continue;
          let ev;
          try { ev = JSON.parse(line.slice(5)); } catch { continue; }
          if (await on(ev)) { reader.cancel().catch(() => {}); return; }
        }
      }
    },
  };
}

/* One reply in session `session` (a new one when null). `prompt` is what to
   send; resolves { id, answer }. A session the CLI no longer has is a 502,
   so inThread starts a new one. */
export async function cliChat(kind, { home, model, prompt, session, signal, emit, open, status }) {
  const name = CLIS[kind].name;
  const slash = String(model || "").indexOf("/");
  if (slash < 1) throw fail(`Unknown ${name} model: ${model}`, 400);
  const target = { providerID: model.slice(0, slash), modelID: model.slice(slash + 1) };
  const id = session || (await api(kind, home, "/session", { method: "POST", body: { title: "Nova" } }))?.id;
  if (!/^ses_?\w+$/.test(id || "")) throw fail(`${name} did not start a session.`);

  const stop = new AbortController();
  let ended = Promise.resolve(), done = false;
  const quit = () => { stop.abort(); ended = api(kind, home, `/session/${id}/abort`, { method: "POST" }).catch(() => {}); };
  signal?.addEventListener("abort", quit, { once: true });
  const roles = new Map(), types = new Map(), sent = new Map();
  let answer = "", failure = null, opened = false;
  /* text arrives as deltas, or whole in a part update (whatever of it was not sent yet) */
  const add = (part, more) => {
    if (!more) return;
    sent.set(part, (sent.get(part) || 0) + more.length);
    if (!opened) { opened = true; open?.(); }
    if (types.get(part) === "reasoning") emit({ reasoning: more });
    else { answer += more; emit({ content: more }); }
  };
  try {
    const stream = await events(kind, home, stop.signal, async (ev) => {
      const p = ev.properties || {};
      if (p.sessionID && p.sessionID !== id) return false;
      if (ev.type === "message.updated") roles.set(p.info?.id, p.info?.role);
      else if (ev.type === "message.part.updated" && p.part?.id) {
        types.set(p.part.id, p.part.type);
        if (roles.get(p.part.messageID) === "assistant" && /^(text|reasoning)$/.test(p.part.type) && typeof p.part.text === "string") add(p.part.id, p.part.text.slice(sent.get(p.part.id) || 0));
      } else if (ev.type === "message.part.delta" && p.field === "text" && /^(text|reasoning)$/.test(types.get(p.partID) || "")) {
        add(p.partID, String(p.delta || ""));
      } else if (ev.type === "session.status" && p.status?.type === "retry") {
        if (Number(p.status.next) - Date.now() > RETRY_WAIT_MS) { failure = errorOf(kind, { message: p.status.message, data: { statusCode: 429 } }); quit(); return true; }
        status?.(`${name}: ${p.status.message || "busy"}, trying again`);
      } else if (ev.type === "session.error") {
        if (p.error?.name !== "MessageAbortedError") failure = errorOf(kind, p.error);
        return true;
      } else if (ev.type === "session.idle") return true;
      return false;
    });
    const running = stream.run();
    running.catch(() => {});
    await api(kind, home, `/session/${id}/prompt_async`, { method: "POST", body: { agent: AGENT, model: target, parts: [{ type: "text", text: prompt }] } });
    await running;
    done = !failure && !signal?.aborted;
  } catch (e) {
    if (signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    throw failure || e;
  } finally {
    signal?.removeEventListener("abort", quit);
    stop.abort();
    /* a new session without a reply is kept by no chat: it goes, or each retry leaves one in the user's list */
    if (!session && !done) ended.then(() => cliDeleteSession(kind, home, id));
  }
  if (signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
  if (failure) throw failure;
  return { id, answer };
}

export const cliDeleteSession = (kind, home, id) => api(kind, home, `/session/${id}`, { method: "DELETE" }).catch(() => {});
