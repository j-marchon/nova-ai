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
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";
const MODEL_OK = /^[a-z0-9][a-z0-9.\-_]{0,63}$/i;
const MAX_AT_ONCE = 2;
/* a Windows command line holds about 32,000 characters; elsewhere one argument holds 128 KB, counted in bytes */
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
    const timer = timeout ? setTimeout(() => { try { child.kill(); } catch {} finish(() => reject(Object.assign(new Error("Antigravity did not answer."), { status: 504 }))); }, timeout) : null;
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

/* [{ id, name }] as `agy models` lists them; status 401 only when agy says it is signed out */
export async function agyModels() {
  const { code, out, err } = await run(["models"], { timeout: 30000 });
  const rows = tsv(out).filter((c) => MODEL_OK.test(c[0].trim())).map((c) => ({ id: c[0].trim(), name: c[1].trim() }));
  if (code || !rows.length) {
    const out401 = !code || /(not|n't) (signed|logged) in|signed out|logged out|(sign|log) ?in\b|unauthenticated/i.test(err);
    throw Object.assign(new Error(err.trim().split("\n").pop() || (code ? "Antigravity could not list its models. Try again." : "Antigravity is signed out. Run agy once and sign in.")), { status: out401 ? 401 : 502 });
  }
  return rows;
}

let statusCache = null;
/* { installed, loggedIn }; cached for a minute. A run that failed without
   saying "signed out" (no network, a slow start) is `unsure` and not kept:
   the last good answer stands, unless `fresh`. */
export async function agyStatus({ fresh = false } = {}) {
  if (!fresh && statusCache && Date.now() - statusCache.at < 60000) return statusCache.value;
  let value;
  if (!agyBinary()) value = { installed: false, loggedIn: false };
  else value = await agyModels().then(() => ({ installed: true, loggedIn: true }), (e) => ({ installed: true, loggedIn: false, ...(e.status === 401 ? {} : { unsure: true }) }));
  if (value.unsure) return !fresh && statusCache?.value.loggedIn ? statusCache.value : value;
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

/* ---------- the sign-in itself, for reserve accounts ----------

   agy keeps its whole sign-in as one entry in the system keyring, written by
   go-keyring as service "gemini", user "antigravity": on Windows the generic
   credential "gemini:antigravity" (JSON: token, auth_method,
   id_token_email). It is the same for every agy on this computer, so a
   reserve account is a saved copy of that entry, written back to switch.
   The entry goes in and out as text, never on a command line.
   NOVA_BRIDGE_AGY_CRED_FILE: a file stands in for the keyring (tests).
   shortcut: the macOS (security) and Linux (secret-tool) paths follow
   go-keyring's layout but were only tested on Windows. */
const PS_CRED = (op) => `
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.Runtime.InteropServices;
public class NovaCred {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct C { public int Flags; public int Type; public string TargetName; public string Comment; public long LastWritten; public int BlobSize; public IntPtr Blob; public int Persist; public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string t, int type, int f, out IntPtr c);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredWrite(ref C c, int f);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredDelete(string t, int type, int f);
  [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr c);
}
'@
$t = 'gemini:antigravity'
if ('${op}' -eq 'read') {
  $p = [IntPtr]::Zero
  if (-not [NovaCred]::CredRead($t, 1, 0, [ref]$p)) { exit 0 }
  $c = [Runtime.InteropServices.Marshal]::PtrToStructure($p, [type][NovaCred+C])
  $b = New-Object byte[] $c.BlobSize
  [Runtime.InteropServices.Marshal]::Copy($c.Blob, $b, 0, $c.BlobSize)
  [NovaCred]::CredFree($p)
  [Console]::Out.Write([Convert]::ToBase64String($b))
} elseif ('${op}' -eq 'write') {
  $b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
  $c = New-Object NovaCred+C
  $c.Type = 1; $c.TargetName = $t; $c.UserName = 'antigravity'; $c.Persist = 2; $c.BlobSize = $b.Length
  $c.Blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($b.Length)
  [Runtime.InteropServices.Marshal]::Copy($b, 0, $c.Blob, $b.Length)
  $ok = [NovaCred]::CredWrite([ref]$c, 0)
  [Runtime.InteropServices.Marshal]::FreeHGlobal($c.Blob)
  if (-not $ok) { throw 'CredWrite failed' }
} else {
  [void][NovaCred]::CredDelete($t, 1, 0)
}`;

function keyring(op, input = "") {
  const file = process.env.NOVA_BRIDGE_AGY_CRED_FILE;
  if (file) {
    if (op === "read") return Promise.resolve(fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
    if (op === "write") fs.writeFileSync(file, input, { mode: 0o600 });
    else fs.rmSync(file, { force: true });
    return Promise.resolve("");
  }
  const [bin, args] = WIN
    ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(PS_CRED(op), "utf16le").toString("base64")]]
    : process.platform === "darwin"
      ? ["security", op === "read" ? ["find-generic-password", "-s", "gemini", "-a", "antigravity", "-w"] : op === "write" ? ["add-generic-password", "-U", "-s", "gemini", "-a", "antigravity", "-w", input] : ["delete-generic-password", "-s", "gemini", "-a", "antigravity"]]
      : ["secret-tool", op === "read" ? ["lookup", "service", "gemini", "username", "antigravity"] : op === "write" ? ["store", "--label=gemini", "service", "gemini", "username", "antigravity"] : ["clear", "service", "gemini", "username", "antigravity"]];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("error", reject);
    child.on("close", (code) => {
      /* reading or removing an entry that is not there is not a failure */
      if (code && op === "write") return reject(new Error(`Could not save Antigravity's sign-in: ${err.trim().split("\n").pop() || code}`));
      resolve(code ? "" : out.trim());
    });
    child.stdin.on("error", () => {});
    /* shortcut: macOS takes the entry as an argument (security has no stdin form); it is visible to this user's own processes for that moment */
    child.stdin.end(WIN && op === "write" ? Buffer.from(input, "utf8").toString("base64") : op === "write" && !WIN && process.platform !== "darwin" ? input : "");
  });
}

/* agy's sign-in as stored, or null when agy is signed out */
export async function agyCredential() {
  const raw = await keyring("read");
  if (!raw) return null;
  return WIN && !process.env.NOVA_BRIDGE_AGY_CRED_FILE ? Buffer.from(raw, "base64").toString("utf8") : raw;
}

/* sign agy in as a saved entry, or out (null) */
export async function agyUseCredential(entry) {
  statusCache = null;
  if (entry) await keyring("write", entry);
  else await keyring("delete");
}

/* the account's email inside a saved entry (go-keyring base64-wraps it on macOS) */
export function agyCredentialEmail(entry) {
  try {
    const text = String(entry || "").replace(/^go-keyring-base64:(.*)$/s, (_, b) => Buffer.from(b, "base64").toString("utf8"));
    return JSON.parse(text).id_token_email || null;
  } catch {
    return null;
  }
}

/* agy opened for the user to sign in: a window of its own on Windows
   (cmd's start /wait, so its closing is seen), the test fake as is.
   Resolves when it exits; null where no window can be opened. */
export function agySignInWindow() {
  const found = agyBinary();
  if (!found) return null;
  if (found.pre.length) return new Promise((resolve) => spawn(found.bin, [...found.pre, "signin"], { stdio: "ignore" }).on("close", resolve));
  if (!WIN) return null;
  return new Promise((resolve, reject) => {
    const child = spawn("cmd.exe", ["/d", "/c", `start "Antigravity sign-in" /wait "${found.bin}"`], { cwd: scratch(), stdio: "ignore", windowsVerbatimArguments: true });
    child.on("error", reject);
    child.on("close", resolve);
  });
}

/* One reply. `prompt` is the whole text (Nova's instructions and the chat),
   or only what is new when `conversation` names the one to continue (agy
   reads the rest from its cache); `emit` gets { content } and { usage,
   finishReason }. Resolves { conversationId, answer }. */
export async function agyChat({ prompt, model, conversation, signal, emit, open }) {
  if (!MODEL_OK.test(model)) throw Object.assign(new Error(`Unknown Antigravity model: ${model}`), { status: 400 });
  if (running >= MAX_AT_ONCE) throw Object.assign(new Error("Antigravity is already writing two replies. Try again in a moment."), { status: 503 }); // busy, not used up: a 429 switches accounts
  running++;
  let file = null;
  try {
    let text = prompt;
    if ((WIN ? text.length : Buffer.byteLength(text)) > MAX_PROMPT) {
      /* too long for a command line: agy reads it from a file in its folder */
      file = path.join(scratch(), `conversation-${crypto.randomUUID()}.txt`);
      fs.writeFileSync(file, text, { mode: 0o600 });
      text = `Read the file ${path.basename(file)} in the current folder. It holds instructions and a conversation. Follow the instructions and write the next assistant message. Output only that message.`;
    }
    const { out, err } = await run([
      `-p=${text}`, "--output-format", "stream-json", "--model", model,
      "--mode", "plan", "--sandbox", "--disable-slash-commands",
      ...(/^[\w-]{8,64}$/.test(conversation || "") ? ["--conversation", conversation] : []),
    ], { signal, timeout: 15 * 60000 });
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
    const answer = String(result.response || "");
    emit({
      usage: { prompt_tokens: (u.input_tokens || 0) + (u.cache_read_tokens || 0), completion_tokens: (u.output_tokens || 0) + (u.thinking_tokens || 0), prompt_tokens_details: { cached_tokens: u.cache_read_tokens || 0 } },
      finishReason: /length|max/i.test(result.finished_reason || "") ? "length" : "stop",
    });
    return { conversationId: /^[\w-]{8,64}$/.test(result.conversation_id || "") ? result.conversation_id : null, answer };
  } finally {
    running--;
    if (file) fs.rmSync(file, { force: true });
  }
}
