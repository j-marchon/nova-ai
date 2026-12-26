/* Hoplite, through the hoplite CLI on this computer.

   The Bridge runs the official `hoplite` program the user is signed in to
   (`hoplite login`), one `hoplite ask` per reply, and reads its
   newline-delimited JSON (`--json=stream`). The agent itself runs in
   Hoplite's cloud sandbox: nothing of this computer is sent but the
   conversation, which goes in on stdin (no command-line length limit).

   `hoplite ask` has no system-prompt option, so Nova's prompt rides inside
   the one prompt, framed like the Gemini app's. A chat is one thread in the
   user's Hoplite history: the Bridge resumes it (--resume, threads.mjs) and
   sends only the new turns, which Hoplite reads from its prompt cache
   (measured Dec 2026: a resumed turn cost about a third of a new thread's).

   The model list and the workspace's spend come from Hoplite's documented
   API (api.hoplite.sh, `X-Api-Key`), with the key the CLI saved or
   HOPLITE_API_KEY. Without a key the CLI's default model still answers.

   shortcut: the reply arrives whole (an agent may narrate between tool calls,
   and only `final_output` is the answer); stream assistant_text if that ever
   proves safe.
   shortcut: written against Hoplite's CLI docs (3.5.x): the stream events'
   payload fields and the credentials file's layout are not documented, so
   both are read loosely. A live reply is the first thing to check. */

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";
/* Hoplite's ids, gateway ones included ("connection:abc/glm-5") */
const MODEL_OK = /^[a-z0-9][a-z0-9.\-_:/]{0,95}$/i;
export const HOPLITE_DEFAULT = "default";
const API = "https://api.hoplite.sh";
const MAX_AT_ONCE = 2;
let running = 0;

/* Hoplite's CLI (3.5.x) is built for macOS and Linux only. On Windows it
   runs in WSL: `wsl.exe` starts a login shell in the Linux home, where the
   install script (curl -fsSL https://hoplite.sh/install.sh | sh) puts it.
   The arguments go through "$@", never into the shell's text; the project
   id is checked before it is.

   The CLI keeps its key only in a Secret Service (it ignores HOPLITE_API_KEY
   for `ask`), and WSL runs no desktop to provide one (its session-bus
   address points at nothing): with gnome-keyring, libsecret-tools and dbus
   installed there, each run gets a private session bus and runtime folder,
   opens (or, the first time, creates) the "login" keyring, and leaves
   nothing running. An empty keyring password, or no keyring yet, makes
   gnome-keyring ask on screen, which WSL cannot show: hence a fixed one.
   shortcut: that password is in this file, so the key is only as private as
   the WSL home (like the CLI's own owner-only file where no keyring exists);
   a WSL that already has a login keyring with its own password will not open,
   and needs a per-install password if that ever matters. */
const WSL_KEYRING = 'export NO_AT_BRIDGE=1 GTK_A11Y=none XDG_RUNTIME_DIR="$(mktemp -d)"; printf "nova-bridge" | gnome-keyring-daemon --login >/dev/null 2>&1; gnome-keyring-daemon --start --components=secrets >/dev/null 2>&1; "$0" "$@"; c=$?; rm -rf "$XDG_RUNTIME_DIR"; exit $c';
/* `program` is hoplite, or secret-tool to read the key the CLI saved */
export function wslCommand(env = process.env, program = "hoplite") {
  const project = /^[\w-]{1,100}$/.test(env.NOVA_BRIDGE_HOPLITE_PROJECT || "") ? ` HOPLITE_PROJECT_ID=${env.NOVA_BRIDGE_HOPLITE_PROJECT}` : "";
  return ["--cd", "~", "-e", "sh", "-lc", [
    `export PATH="$HOME/.local/bin:$HOME/.hoplite/bin:$PATH" HOPLITE_NO_UPDATE_CHECK=1 NO_COLOR=1${project}`,
    `run='${WSL_KEYRING}'`,
    'if command -v dbus-run-session >/dev/null && command -v gnome-keyring-daemon >/dev/null; then exec dbus-run-session -- sh -c "$run" "$0" "$@"; fi',
    'exec "$0" "$@"',
  ].join("; "), program];
}
const wslExe = (env) => {
  const file = path.join(env.SystemRoot || env.windir || "C:\\Windows", "System32", "wsl.exe");
  return fs.existsSync(file) ? file : null;
};

/* { bin, pre, node, wsl } to spawn, or null. NOVA_BRIDGE_HOPLITE_BIN names a
   Node script to run instead (tests). npm on Windows installs a .cmd shim,
   which would need a shell: the package's own entry is run with Node
   instead. NOVA_BRIDGE_HOPLITE_WSL=0 never uses WSL. */
export function hopliteBinary(env = process.env) {
  const node = (file) => ({ bin: process.execPath, pre: [file], node: true });
  if (env.NOVA_BRIDGE_HOPLITE_BIN) return node(env.NOVA_BRIDGE_HOPLITE_BIN);
  const home = os.homedir();
  const npmDir = WIN ? path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "npm") : null;
  const dirs = [
    ...String(env.PATH || env.Path || "").split(path.delimiter),
    path.join(home, ".local", "bin"),
    ...(WIN ? [] : ["/usr/local/bin", "/opt/homebrew/bin"]),
  ].filter(Boolean);
  for (const dir of dirs) {
    for (const name of WIN ? ["hoplite.exe", "hplt.exe"] : ["hoplite", "hplt"]) {
      const file = path.join(dir, name);
      try { if (fs.statSync(file).isFile()) return { bin: file, pre: [] }; } catch {}
    }
  }
  if (!WIN) return null;
  try {
    const dir = path.join(npmDir, "node_modules", "@usehoplite", "cli");
    const bin = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).bin;
    const rel = typeof bin === "string" ? bin : bin?.hoplite || bin?.hplt || Object.values(bin || {})[0];
    const file = rel && path.join(dir, rel);
    if (file && fs.statSync(file).isFile()) return /\.exe$/i.test(file) ? { bin: file, pre: [] } : node(file);
  } catch {}
  const wsl = env.NOVA_BRIDGE_HOPLITE_WSL !== "0" && wslExe(env);
  return wsl ? { bin: wsl, pre: wslCommand(env), wsl: true } : null;
}

let scratchDir = null;
function scratch() {
  if (scratchDir && fs.existsSync(scratchDir)) return scratchDir;
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-hoplite-"));
  return scratchDir;
}

/* Electron's own program runs a script as plain Node with
   ELECTRON_RUN_AS_NODE; NOVA_BRIDGE_HOPLITE_PROJECT picks the Hoplite project
   when the CLI asks for one (the Bridge runs it outside any repository). */
function childEnv(found, project) {
  const env = { ...process.env, HOPLITE_NO_UPDATE_CHECK: "1", NO_COLOR: "1" };
  if (found.node) env.ELECTRON_RUN_AS_NODE = "1";
  project = process.env.NOVA_BRIDGE_HOPLITE_PROJECT || project;
  if (project) {
    env.HOPLITE_PROJECT_ID = project;
    /* WSLENV carries it into WSL */
    if (found.wsl) env.WSLENV = [process.env.WSLENV, "HOPLITE_PROJECT_ID"].filter(Boolean).join(":");
  }
  return env;
}

function run(args, { input, signal, timeout = 0, onLine, onErr, project } = {}) {
  const found = hopliteBinary();
  if (!found) return Promise.reject(Object.assign(new Error(INSTALL), { status: 503 }));
  return new Promise((resolve, reject) => {
    const child = spawn(found.bin, [...found.pre, ...args], { cwd: scratch(), env: childEnv(found, project), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "", buf = "", done = false;
    const finish = (fn) => { if (!done) { done = true; clearTimeout(timer); signal?.removeEventListener?.("abort", stop); fn(); } };
    const stop = () => { try { child.kill(); } catch {} finish(() => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))); };
    const timer = timeout ? setTimeout(() => { try { child.kill(); } catch {} finish(() => reject(new Error("Hoplite did not answer."))); }, timeout) : null;
    if (signal?.aborted) return stop();
    signal?.addEventListener?.("abort", stop, { once: true });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (c) => {
      if (out.length < 8e6) out += c;
      if (!onLine) return;
      buf += c;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) if (line.trim()) onLine(line);
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c) => { if (err.length < 4000) err += c; onErr?.(c); });
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) => {
      if (onLine && buf.trim()) onLine(buf);
      finish(() => resolve({ code, out, err }));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}

export const INSTALL = WIN
  ? "Hoplite is not set up yet. Select Sign in in the Bridge window: it sets Hoplite up in WSL and opens its sign-in."
  : "Hoplite's CLI is not installed on this computer: npm i -g @usehoplite/cli, then select Sign in again.";
const lastLine = (text) => String(text || "").trim().split(/\r?\n/).pop() || "";

let statusCache = null;
let statusRun = null;
/* { installed, loggedIn, org }; cached for a minute. `hoplite auth status`
   fails (exit 1) when no key is stored. `org` names the workspace the CLI
   uses (its key is per workspace; Hoplite tells no e-mail): the default
   one in its credentials file. A check that failed without saying "signed
   out" (WSL still starting, no network) is `unsure` and not kept: the last
   good answer stands, unless `fresh`. */
export function hopliteStatus({ fresh = false } = {}) {
  if (!fresh && statusCache && Date.now() - statusCache.at < 60000) return Promise.resolve(statusCache.value);
  if (!fresh && statusRun) return statusRun;
  const check = (async () => {
    if (!hopliteBinary()) return { installed: false, loggedIn: false };
    /* WSL starting up can take a while; 127 is the shell finding no hoplite there */
    let r = await run(["auth", "status"], { timeout: 45000 }).catch(() => null);
    if (r?.code === 127) return { installed: false, loggedIn: false, wsl: true };
    const def = defaultCredential(await credentials());
    /* signed in to several workspaces, `auth status` will not pick the default one itself */
    if (r?.code && /multiple stored organizations/i.test(r.err) && /^org_\w{1,100}$/.test(def?.orgId || "")) {
      r = await run(["auth", "status", "--org-id", def.orgId], { timeout: 45000 }).catch(() => null);
    }
    const signedOut = !!r && /not (signed|logged) in|no (stored )?(api )?(key|credentials?)|signed out|logged out|hoplite login/i.test(r.out + r.err);
    const loggedIn = !!r && r.code === 0 && !signedOut;
    return { installed: true, loggedIn, org: loggedIn ? def?.orgName || def?.orgId || null : null, ...(loggedIn || signedOut ? {} : { unsure: true }) };
  })();
  statusRun = check.then((value) => {
    if (value.unsure) return !fresh && statusCache?.value.loggedIn ? statusCache.value : value;
    statusCache = { at: Date.now(), value };
    return value;
  }).finally(() => { statusRun = null; });
  return statusRun;
}
/* the last status checked, without checking (the Bridge window's account name) */
export const hopliteLastStatus = () => statusCache?.value || null;

/* ---------- one-click setup and sign-in (the Bridge window's Sign in) ----------

   Windows: everything Hoplite needs inside WSL, installed only when missing
   (curl, the keyring pieces, then Hoplite's own installer into ~/.local/bin).
   apt-get runs as root, or with sudo when it needs no password; otherwise
   the user is told the one command to run. Elsewhere nothing is installed:
   the CLI comes from npm or Homebrew. */
const WSL_NEED = 'need=""; for p in curl:curl gnome-keyring-daemon:gnome-keyring secret-tool:libsecret-tools dbus-run-session:dbus; do command -v "${p%%:*}" >/dev/null || need="$need ${p#*:}"; done';
const WSL_HAS_HOPLITE = '{ [ -x "$HOME/.local/bin/hoplite" ] || command -v hoplite >/dev/null; }';
const WSL_SETUP = [
  'command -v apt-get >/dev/null || { echo "NOVA: this WSL is not Debian or Ubuntu"; exit 3; }',
  WSL_NEED,
  'if [ -n "$need" ]; then echo "NOVA: installing$need"; S=""; [ "$(id -u)" = 0 ] || S="sudo -n"; $S env DEBIAN_FRONTEND=noninteractive apt-get update -q >/dev/null 2>&1; $S env DEBIAN_FRONTEND=noninteractive apt-get install -y -q $need >/dev/null 2>&1 || { echo "NOVA: needs root:$need"; exit 4; }; fi',
  `if ! ${WSL_HAS_HOPLITE}; then echo "NOVA: installing Hoplite"; curl -fsSL https://hoplite.sh/install.sh | sh >/dev/null 2>&1 || exit 5; fi`,
  'echo "NOVA: ready"',
].join("; ");

/* wsl.exe prints its own failures on stdout (UTF-16), not stderr */
export function wslFailure(out, err) {
  const text = `${out}\n${err}`.replace(/\0/g, "");
  if (/Virtual Machine Platform|HCS_E_HYPERV_NOT_INSTALLED|enablevirtualization/i.test(text)) return new Error("Hoplite runs in WSL on Windows, and WSL cannot start: Windows' Virtual Machine Platform is off. In an administrator PowerShell run wsl.exe --install --no-distribution, check virtualization is on in the BIOS, restart, then select Sign in again.");
  if (/no installed distributions|WSL_E_DEFAULT_DISTRO_NOT_FOUND|wsl --install/i.test(text)) return new Error("Hoplite runs in WSL on Windows, and WSL has no Linux installed. In PowerShell run wsl --install, restart, then select Sign in again.");
  const said = String(out).replace(/\0/g, "").split(/\r?\n/).filter((l) => !l.startsWith("NOVA: ")).join("\n");
  return new Error(`Could not reach WSL: ${lastLine(String(err).replace(/\0/g, "")) || lastLine(said) || "unknown error"}`);
}

/* What setup would install, without installing it: [] when nothing is
   missing (or not on WSL), else the pieces ("hoplite" for the CLI itself) */
export function hopliteMissing() {
  const found = hopliteBinary();
  if (!found?.wsl) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    execFile(found.bin, ["--cd", "~", "-e", "sh", "-lc", `${WSL_NEED}; ${WSL_HAS_HOPLITE} || need="$need hoplite"; echo "NOVA: missing$need"`], { timeout: 60000, windowsHide: true }, (e, out = "", err = "") => {
      const line = String(out).split(/\r?\n/).find((l) => l.startsWith("NOVA: missing"));
      if (!line) return reject(wslFailure(out, err));
      resolve(line.slice(13).trim().split(/\s+/).filter(Boolean));
    });
  });
}

export function hopliteSetup({ onStatus } = {}) {
  const found = hopliteBinary();
  if (!found?.wsl) return Promise.resolve();
  return new Promise((resolve, reject) => {
    execFile(found.bin, ["--cd", "~", "-e", "sh", "-lc", WSL_SETUP], { timeout: 10 * 60000, windowsHide: true }, (e, out = "", err = "") => {
      const said = String(out).split(/\r?\n/).filter((l) => l.startsWith("NOVA: ")).map((l) => l.slice(6));
      const last = said.at(-1) || "";
      if (last === "ready") return resolve();
      if (/^needs root:/.test(last)) return reject(new Error(`Hoplite needs${last.slice(11)} in WSL. Run this in PowerShell, then select Sign in again: wsl -u root -e apt-get install -y${last.slice(11)}`));
      if (/not Debian/.test(last)) return reject(new Error("Hoplite's setup needs a Debian or Ubuntu WSL. Install one with wsl --install, then select Sign in again."));
      if (e?.code === 5 || /installing Hoplite/.test(last)) return reject(new Error("Hoplite's installer did not finish (is the internet reachable from WSL?). Select Sign in to try again."));
      reject(wslFailure(out, err));
    });
    onStatus?.("Installing Hoplite's CLI in WSL (first time only, about a minute)…");
  });
}

/* `hoplite login`: Hoplite's device sign-in. `onUrl` gets the approval page
   (in WSL the CLI cannot open a browser, so the Bridge opens it). Resolves
   once the key is saved. */
let login = null;
export function hopliteLogin({ onUrl } = {}) {
  if (login) return login;
  let seen = "";
  const look = (text) => {
    const url = String(text).match(/https:\/\/\S*hoplite\.sh\/device\S*/)?.[0];
    if (url && url !== seen) { seen = url; onUrl?.(url); }
  };
  login = run(["login"], { timeout: 10 * 60000, onLine: look, onErr: look })
    .then(async ({ code, out, err }) => {
      statusCache = null;
      if ((await hopliteStatus({ fresh: true })).loggedIn) return;
      const why = `${out}\n${err}`.split(/\r?\n/).find((l) => /^error/i.test(l.trim()));
      throw new Error(why ? why.replace(/^error:\s*/i, "Hoplite: ") : code ? "Hoplite's sign-in did not finish." : "Hoplite's sign-in did not finish.");
    })
    .finally(() => { login = null; });
  return login;
}

/* The first "hop_…" string anywhere in a parsed credentials file */
export function findKey(value) {
  if (typeof value === "string") return /^hop_[\w-]{8,}$/.test(value.trim()) ? value.trim() : null;
  if (value && typeof value === "object") for (const v of Object.values(value)) { const k = findKey(v); if (k) return k; }
  return null;
}

/* The CLI's credentials file, parsed, or null: one entry per workspace
   signed in ({ orgId, baseUrl, keychain, default }, or the key itself where
   no keychain exists). In WSL on Windows, the one in the Linux home. */
async function credentials(found = hopliteBinary()) {
  const read = found?.wsl
    ? new Promise((resolve) => execFile(found.bin, ["--cd", "~", "-e", "sh", "-c", 'cat "${XDG_CONFIG_HOME:-$HOME/.config}/hoplite/credentials.json"'], { timeout: 45000, windowsHide: true }, (e, out) => resolve(e ? "" : String(out))))
    : fs.promises.readFile(path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "hoplite", "credentials.json"), "utf8").catch(() => "");
  try { return JSON.parse(await read); } catch { return null; }
}

/* The workspace the CLI uses outside a repository: the one `hoplite login`
   marked default (the last signed in to), or the only one */
export function defaultCredential(creds) {
  const list = Array.isArray(creds?.credentials) ? creds.credentials : [];
  return list.find((c) => c?.default) || (list.length === 1 ? list[0] : null);
}

/* The API key the CLI uses, read only: HOPLITE_API_KEY, else the default
   workspace's, from its credentials file or the keychain item "Hoplite CLI"
   (macOS, or the WSL keyring the Bridge opens for it), whose account is
   "<orgId>@<base URL>". Signed in to several workspaces, any other lookup
   would return any one of their keys. */
export async function hopliteKey() {
  if (/^hop_/.test(process.env.HOPLITE_API_KEY || "")) return process.env.HOPLITE_API_KEY.trim();
  const found = hopliteBinary();
  const creds = await credentials(found);
  const def = defaultCredential(creds);
  const inFile = def ? findKey(def) : findKey(creds);
  if (inFile) return inFile;
  const account = def?.orgId ? ["account", `${def.orgId}@${def.baseUrl || API}`] : [];
  if (found?.wsl) {
    return new Promise((resolve) => execFile(found.bin, [...wslCommand(process.env, "secret-tool"), "lookup", "service", "Hoplite CLI", ...account], { timeout: 45000, windowsHide: true }, (e, out) => resolve(e ? null : findKey(String(out)))));
  }
  if (process.platform !== "darwin") return null;
  return new Promise((resolve) => execFile("security", ["find-generic-password", "-s", "Hoplite CLI", ...(account.length ? ["-a", account[1]] : []), "-w"], { timeout: 15000 }, (e, out) => resolve(e ? null : findKey(String(out)))));
}

async function api(pathname, { method = "GET", body } = {}) {
  const key = await hopliteKey();
  if (!key) return null;
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: { "X-Api-Key": key, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
  });
  if (!res.ok) throw Object.assign(new Error(`Hoplite answered ${res.status}.`), { status: res.status });
  return res.json();
}

/* Archive a thread (or bring one back): every open thread keeps a cloud
   sandbox, and a workspace may keep only a few (Hoplite's
   retained_sandbox_limit_reached). Archiving frees it and keeps the thread,
   which is unarchived to continue it (documented PATCH /api/threads/{id};
   hoplite.sh/docs/sandboxes: "unarchive the thread, then continue").
   Tried live Dec 2026: `status: "archived"` sets archivedAt and `"ready"`
   clears it; the documented `archived: true|false` is refused (400). */
export async function hopliteArchive(id, archived = true) {
  if (!/^thr_\w{1,100}$/.test(id || "")) return;
  const d = await api(`/api/threads/${id}`, { method: "PATCH", body: { status: archived ? "archived" : "ready" } });
  /* no key to call with: nothing archived (Hoplite's own idle policy still applies), and one to reopen is started anew */
  if (!d && !archived) throw Object.assign(new Error("Hoplite's key could not be read, so its thread could not be reopened."), { status: 502 });
  return !!d;
}

/* Make `key` the CLI's key (a reserve account taking over):
   `hoplite auth login` checks it and stores it, the key on stdin. */
export async function hopliteUseKey(key) {
  if (!/^hop_[\w-]{8,}$/.test(key || "")) throw new Error("That Hoplite account has no saved key. Remove it and add it again.");
  const { code, err } = await run(["auth", "login", "--api-key-stdin"], { input: key, timeout: 60000 });
  statusCache = null;
  projectId = null;
  if (code !== 0) throw Object.assign(new Error(`Hoplite would not take that account's key: ${lastLine(err) || "unknown error"}`), { status: 401 });
}

/* [{ id, name, ctx }]: "default" (the workspace's own choice) and, when the
   CLI's key can be read, every model GET /api/model-providers lists */
export async function hopliteModels() {
  const list = [{ id: HOPLITE_DEFAULT, name: "Hoplite default", ctx: null }];
  const d = await api("/api/model-providers").catch(() => null);
  for (const m of d?.models || []) {
    if (m?.id && MODEL_OK.test(m.id) && !m.contextVariantOf) list.push({ id: m.id, name: m.name || m.id, ctx: m.capabilities?.contextWindowTokens || null });
  }
  return list;
}

/* `ask` runs in a Hoplite project (outside a GitHub checkout it cannot tell
   which): NOVA_BRIDGE_HOPLITE_PROJECT, else the account's first one.
   shortcut: the first project is taken as is (its sandbox is where the
   agent would act; the prompt tells it to use no tools), pick one in the
   Bridge window if accounts with several projects need it. */
let projectId = null;
async function hopliteProject() {
  if (process.env.NOVA_BRIDGE_HOPLITE_PROJECT || projectId) return process.env.NOVA_BRIDGE_HOPLITE_PROJECT || projectId;
  const d = await api("/api/projects").catch(() => null);
  projectId = d?.projects?.find((p) => /^proj_/.test(p?.id || ""))?.id || null;
  return projectId;
}

/* the last limit Hoplite reported, for the Usage tab; cleared by a reply */
export let hopliteLimit = null;

/* The workspace's spend, GET /api/usage: { costUsd, tokensIn, tokensOut,
   events, limit } or { limit } with no key */
export async function hopliteUsage() {
  const u = (await api("/api/usage"))?.usage;
  return {
    ...(u ? { costUsd: Number(u.totalCostMicros || 0) / 1e6, tokensIn: Number(u.inputTokens || 0), tokensOut: Number(u.outputTokens || 0), events: Number(u.events || 0) } : {}),
    limit: hopliteLimit,
  };
}

const num = (...v) => { for (const x of v) if (x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x))) return Number(x); return 0; };

/* a thread id, wherever the CLI put it (the field names are not documented) */
const threadIdOf = (d) => [d?.threadId, d?.thread_id, d?.thread?.id, d?.type === "thread" ? d?.id : null].find((v) => /^thr_\w{1,100}$/.test(v || "")) || null;

/* what a tool call is doing, in a few plain words ("Reading a file"), or "a tool" */
const toolLabel = (d) => {
  const raw = String(d.name ?? d.tool ?? d.tool_name ?? d.toolName ?? d.call?.name ?? "").replace(/[_-]+/g, " ").trim().toLowerCase().slice(0, 40);
  return raw || "a tool";
};

/* One `--json=stream` line, read: { text } for a chunk of the answer,
   { usage }, { tool: "<what it does>" }, { thinking: "<text>" }, { result } for the final object (the one line
   with no `type`), or null. */
export function parseHopliteLine(line) {
  let d;
  try { d = JSON.parse(line); } catch { return null; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  if (!d.type) return { result: d };
  if (d.type === "thread") { const threadId = threadIdOf(d); return threadId ? { threadId } : null; }
  if (d.type === "assistant_text") {
    const t = d.text ?? d.delta ?? d.content ?? d.chunk ?? "";
    return t ? { text: String(t) } : null;
  }
  if (d.type === "usage") {
    const u = d.usage || d;
    return { usage: { prompt_tokens: num(u.input_tokens, u.inputTokens, u.prompt_tokens), completion_tokens: num(u.output_tokens, u.outputTokens, u.completion_tokens) } };
  }
  if (d.type === "tool_call_started") return { tool: toolLabel(d) };
  if (/reason|think/i.test(d.type)) {
    const t = d.text ?? d.delta ?? d.content ?? d.chunk ?? "";
    return { thinking: String(t) };
  }
  return null;
}

/* A failed run as an Error with the status Nova should see; a usage limit
   is remembered for the Usage tab */
export function hopliteFailure(result, err = "") {
  const f = result?.failure || {};
  const code = String(result?.error || f.code || "");
  /* the CLI says why on stderr, among the keyring's own log lines in WSL */
  const said = lastLine(String(err).split(/\r?\n/).filter((l) => !/dbus-daemon|Gcr-|SpiRegistry/.test(l)).join("\n"));
  const msg = String(f.message || said || (code ? `Hoplite: ${code}` : "") || "Hoplite stopped before finishing.").slice(0, 300);
  const all = `${result?.error || ""} ${f.code || ""} ${msg}`;
  /* too many open threads, each keeping a sandbox: not a usage limit, so no reserve account takes over */
  if (/sandbox.{0,20}limit|retained_sandbox/i.test(all)) return Object.assign(new Error(msg), { status: 503, sandbox: true });
  const status = /NotSignedIn/i.test(all) ? 401 : /limit|quota|credit|exhaust|insufficient|billing|usage reached/i.test(all) ? 429 : 502;
  const reset = f.resetsAt || f.resetAt || f.reset_at || f.resets_at;
  if (status === 429) hopliteLimit = { at: new Date().toISOString(), resetsAt: reset ? String(reset) : null, message: msg };
  return Object.assign(new Error(msg), { status });
}

/* One reply. `prompt` is the whole text (Nova's instructions and the chat),
   or only what is new when `resume` names the thread to continue; `emit`
   gets { content } and { usage, finishReason }; `status` says what it waits
   on. Resolves { threadId, answer }. */
export async function hopliteChat({ prompt, model, resume, signal, emit, open, status }) {
  if (!MODEL_OK.test(model)) throw Object.assign(new Error(`Unknown Hoplite model: ${model}`), { status: 400 });
  if (running >= MAX_AT_ONCE) throw Object.assign(new Error("Hoplite is already writing two replies. Try again in a moment."), { status: 503 }); // busy, not used up: a 429 switches accounts
  running++;
  try {
    /* a thread's usage counts are its running totals: the first one is what came before */
    let text = "", usage = null, base = null, result = null, said = false, threadId = null;
    status?.("Starting Hoplite…");
    const project = await hopliteProject();
    if (resume && !/^thr_\w{1,100}$/.test(resume)) resume = null;
    const { code, err } = await run(["ask", "--json=stream", "--no-color", ...(resume ? [`--resume=${resume}`] : []), ...(model === HOPLITE_DEFAULT ? [] : ["--model", model])], {
      project,
      input: `${prompt}\n\n(Answer with the reply itself, keeping any tags it asks for. Use no tools and change no files.)`,
      signal,
      onLine(line) {
        const p = parseHopliteLine(line);
        if (!p) return;
        if (p.text) { text += p.text; if (!said) { said = true; status?.("Hoplite is writing…"); } }
        if (p.tool) status?.(`Hoplite is using ${p.tool}…`);
        if (p.thinking != null) { status?.("Hoplite is thinking…"); if (p.thinking) emit({ reasoning: p.thinking }); }
        if (p.usage) { base ||= p.usage; usage = p.usage; }
        if (p.result) result = p.result;
        if (p.threadId) threadId = p.threadId;
      },
    }).catch((e) => {
      /* stopped: the thread it opened would keep its sandbox */
      if (!resume && threadId) hopliteArchive(threadId).catch(() => {});
      throw e;
    });
    if (!result || result.error || result.failure || num(result.exit_code, code) !== 0) {
      /* a failed run still opened a thread (and a sandbox): archived, or each retry leaves one behind */
      const opened = !resume && (threadId || threadIdOf(result));
      if (opened) await hopliteArchive(opened).catch(() => {});
      throw hopliteFailure(result, err);
    }
    const answer = String(result.final_output || result.output || text || "");
    if (!answer) throw hopliteFailure(null, err || "Hoplite sent back an empty reply.");
    hopliteLimit = null;
    open();
    emit({ content: answer });
    if (usage && resume) usage = { prompt_tokens: Math.max(0, usage.prompt_tokens - base.prompt_tokens), completion_tokens: Math.max(0, usage.completion_tokens - base.completion_tokens) };
    emit({ usage: usage || { prompt_tokens: Math.ceil(prompt.length / 4), completion_tokens: Math.ceil(answer.length / 4) }, finishReason: "stop" });
    return { threadId: threadId || threadIdOf(result), answer };
  } finally {
    running--;
  }
}
