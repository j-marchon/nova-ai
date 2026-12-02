/* Google Antigravity, through the agy CLI on this computer.

   The Bridge never touches Antigravity's sign-in: it runs the official `agy`
   program the user is signed in to, headless (print mode), and reads what it
   prints. Google's Antigravity terms allow "using the Antigravity CLI in
   headless mode" and forbid using its OAuth credentials in other software or
   as a raw model proxy, so the Bridge reads no token, calls no Google
   endpoint and sends no client identity of its own.

   agy has no system-prompt option, so Nova's prompt rides inside the one
   prompt it is given. It runs in an empty folder, read-only (plan mode) and
   sandboxed, and nothing of the conversation is Nova's to keep.

   shortcut: the reply arrives whole (agy's print mode is read at its final
   result), not word by word; stream it if agy documents partial events.
   shortcut: written against agy's documented flags and its `models` / `usage`
   tables; the final result's shape was read from a failed call, so a live
   reply is the first thing to check. */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";
const MODEL_OK = /^[a-z0-9][a-z0-9.\-_]{0,63}$/i;
const MAX_AT_ONCE = 2;
/* a Windows command line holds about 32,000 characters */
const MAX_PROMPT = WIN ? 28000 : 120000;
let running = 0;

/* NOVA_BRIDGE_AGY_BIN names a Node script to run instead (tests) */
export function agyBinary(env = process.env) {
  if (env.NOVA_BRIDGE_AGY_BIN) return { bin: process.execPath, pre: [env.NOVA_BRIDGE_AGY_BIN] };
  const home = os.homedir();
  const name = WIN ? "agy.exe" : "agy";
  const dirs = [
    ...String(env.PATH || env.Path || "").split(path.delimiter),
    path.join(home, ".local", "bin"),
    ...(WIN ? [path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "agy", "bin")] : ["/usr/local/bin", "/opt/homebrew/bin"]),
  ].filter(Boolean);
  for (const dir of dirs) {
    const file = path.join(dir, name);
    try { if (fs.statSync(file).isFile()) return { bin: file, pre: [] }; } catch {}
  }
  return null;
}

let scratchDir = null;
function scratch() {
  if (scratchDir && fs.existsSync(scratchDir)) return scratchDir;
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-agy-"));
  return scratchDir;
}

function run(args, { signal, timeout = 0 } = {}) {
  const found = agyBinary();
  if (!found) return Promise.reject(Object.assign(new Error("Antigravity (agy) is not installed on this computer."), { status: 503 }));
  return new Promise((resolve, reject) => {
    const child = spawn(found.bin, [...found.pre, ...args], { cwd: scratch(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "", done = false;
    const finish = (fn) => { if (!done) { done = true; clearTimeout(timer); signal?.removeEventListener?.("abort", stop); fn(); } };
    const stop = () => { try { child.kill(); } catch {} finish(() => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))); };
    const timer = timeout ? setTimeout(() => { try { child.kill(); } catch {} finish(() => reject(new Error("Antigravity did not answer."))); }, timeout) : null;
    if (signal?.aborted) return stop();
    signal?.addEventListener?.("abort", stop, { once: true });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (c) => { if (out.length < 8e6) out += c; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (c) => { if (err.length < 4000) err += c; });
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) => finish(() => resolve({ code, out, err })));
  });
}

const tsv = (text) => String(text).split(/\r?\n/).map((l) => l.split("\t")).filter((c) => c.length >= 2 && c[0].trim());

/* [{ id, name }] as `agy models` lists them; a failure means signed out */
export async function agyModels() {
  const { code, out, err } = await run(["models"], { timeout: 30000 });
  const rows = tsv(out).filter((c) => MODEL_OK.test(c[0].trim())).map((c) => ({ id: c[0].trim(), name: c[1].trim() }));
  if (code || !rows.length) throw Object.assign(new Error(err.trim().split("\n").pop() || "Antigravity is signed out. Run agy once and sign in."), { status: 401 });
  return rows;
}

let statusCache = null;
/* { installed, loggedIn }; cached for a minute */
export async function agyStatus({ fresh = false } = {}) {
  if (!fresh && statusCache && Date.now() - statusCache.at < 60000) return statusCache.value;
  let value;
  if (!agyBinary()) value = { installed: false, loggedIn: false };
  else value = { installed: true, loggedIn: await agyModels().then(() => true, () => false) };
  statusCache = { at: Date.now(), value };
  return value;
}

/* `agy usage` rows as the quota rows summarizeQuota reads:
   [id, { displayName, quotaInfo: { remainingFraction, resetTime } }] */
export async function agyUsage() {
  const { out } = await run(["usage"], { timeout: 30000 });
  return tsv(out).filter((c) => /%/.test(c[2] || "")).map((c) => [
    `${c[0]} ${c[1]}`.trim().toLowerCase().replace(/\W+/g, "-"),
    { displayName: `${c[0].trim()} · ${c[1].replace(/ remaining$/i, "").trim()}`, quotaInfo: { remainingFraction: parseFloat(c[2]) / 100, resetTime: (c[3] || "").trim() } },
  ]);
}

/* One reply. `prompt` is the whole text (Nova's instructions and the chat);
   `emit` gets { content } and { usage, finishReason }. */
export async function agyChat({ prompt, model, signal, emit, open }) {
  if (!MODEL_OK.test(model)) throw Object.assign(new Error(`Unknown Antigravity model: ${model}`), { status: 400 });
  if (running >= MAX_AT_ONCE) throw Object.assign(new Error("Antigravity is already writing two replies. Try again in a moment."), { status: 429 });
  running++;
  let file = null;
  try {
    let text = prompt;
    if (text.length > MAX_PROMPT) {
      /* too long for a command line: agy reads it from a file in its folder */
      file = path.join(scratch(), "conversation.txt");
      fs.writeFileSync(file, text, { mode: 0o600 });
      text = "Read the file conversation.txt in the current folder. It holds instructions and a conversation. Follow the instructions and write the next assistant message. Output only that message.";
    }
    const { out, err } = await run([
      `-p=${text}`, "--output-format", "stream-json", "--model", model,
      "--mode", "plan", "--sandbox", "--disable-slash-commands",
    ], { signal });
    let result = null;
    for (const line of out.split(/\r?\n/)) {
      try { const d = JSON.parse(line); if (d.event === "result" && d.result) result = d.result; } catch {}
    }
    if (!result) throw Object.assign(new Error(err.trim().split("\n").pop() || "Antigravity stopped before finishing."), { status: 502 });
    if (result.status !== "SUCCESS" && result.status !== "OK" && (result.error || result.status === "ERROR")) {
      const msg = String(result.error || "Antigravity could not answer.").slice(0, 300);
      throw Object.assign(new Error(msg), { status: /limit|quota|exhaust/i.test(msg) ? 429 : /disabled|permission|violation/i.test(msg) ? 403 : 502 });
    }
    open();
    if (result.response) emit({ content: String(result.response) });
    const u = result.usage || {};
    emit({
      usage: { prompt_tokens: (u.input_tokens || 0) + (u.cache_read_tokens || 0), completion_tokens: (u.output_tokens || 0) + (u.thinking_tokens || 0) },
      finishReason: /length|max/i.test(result.finished_reason || "") ? "length" : "stop",
    });
  } finally {
    running--;
    if (file) fs.rmSync(file, { force: true });
  }
}
