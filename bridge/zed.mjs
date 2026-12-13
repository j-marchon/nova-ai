/* Zed's hosted models (a Zed plan), the way the Zed editor reaches them.
   Read from Zed's own source (zed-industries/zed: crates/client,
   cloud_api_client, cloud_llm_client, language_models_cloud) and checked
   live, Dec 2026.

   Sign-in is Zed's own: the browser opens zed.dev/native_app_signin with a
   fresh RSA public key and a port on this computer; zed.dev sends the user
   id and the access token, encrypted to that key, back to the port. The
   Bridge keeps that pair (like the Zed app keeps it in the keychain) and
   trades it for a short-lived LLM token (POST cloud.zed.dev/client/llm_tokens,
   `Authorization: <user id> <access token>`).

   A reply is POST cloud.zed.dev/completions: { thread_id, prompt_id,
   provider, model, provider_request }, where provider_request is the
   upstream's own request (OpenAI's Responses API for OpenAI models). The
   answer is one JSON per line: { event } holding the upstream's own event,
   or { status } (queued, started, failed, stream_ended). The chat's thread
   id doubles as OpenAI's prompt_cache_key, so every turn of a chat reads
   its opening from the cache (measured: 1848 of 1928 input tokens cached on
   a second turn).

   shortcut: only OpenAI models are spoken to (the only ones a Zed student
   plan lists, Dec 2026); add Anthropic (Messages API, cache_control) and
   Google requests here if a plan ever lists them. */

import crypto from "node:crypto";
import http from "node:http";
import { parseCodexEvent } from "../src/lib/subBridge.js";

const CLOUD = "https://cloud.zed.dev";
const SITE = "https://zed.dev";
/* the Zed release the requests say they come from (x-zed-version) */
const ZED_VERSION = "1.33.0";
const SIGN_IN_MS = 10 * 60000;
const MODEL_OK = /^[a-z0-9][a-z0-9.\-_:]{0,95}$/i;

const fail = (message, status = 502, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

/* ---------- sign-in ---------- */

/* The browser sign-in. `open(url)` shows the page; resolves { user, token }.
   Only zed.dev's redirect to this port carries both; anything else that
   knocks gets a 404. */
export function zedSignIn({ open, signal } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const key = b64url(publicKey.export({ type: "pkcs1", format: "der" }));
  return new Promise((resolve, reject) => {
    let timer = null;
    const end = (fn) => { clearTimeout(timer); server.close(); signal?.removeEventListener?.("abort", stop); fn(); };
    const stop = () => end(() => reject(fail("The Zed sign-in was cancelled.", 400)));
    const server = http.createServer((req, res) => {
      const q = new URL(req.url, "http://127.0.0.1").searchParams;
      const user = q.get("user_id"), sealed = q.get("access_token");
      if (!/^\d{1,20}$/.test(user || "") || !sealed) { res.writeHead(404); res.end(); return; }
      res.writeHead(302, { Location: `${SITE}/native_app_signin_succeeded` });
      res.end();
      try {
        const token = zedDecrypt(privateKey, sealed);
        end(() => resolve({ user, token }));
      } catch {
        end(() => reject(fail("Zed's sign-in answer could not be read. Try again.")));
      }
    });
    server.on("error", (e) => end(() => reject(e)));
    server.listen(0, "127.0.0.1", () => {
      const url = `${SITE}/native_app_signin?${new URLSearchParams({ native_app_port: String(server.address().port), native_app_public_key: key })}`;
      open?.(url);
    });
    timer = setTimeout(() => end(() => reject(fail("The Zed sign-in took too long. Select Sign in to try again.", 408))), SIGN_IN_MS);
    timer.unref?.();
    if (signal?.aborted) stop();
    signal?.addEventListener?.("abort", stop, { once: true });
  });
}

/* zed.dev encrypts with RSA-OAEP (SHA-256); Zed's older format, PKCS#1 v1.5,
   is tried second, as the Zed app does */
export function zedDecrypt(privateKey, sealed) {
  const bytes = Buffer.from(String(sealed).replace(/-/g, "+").replace(/_/g, "/"), "base64");
  try {
    return crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, bytes).toString("utf8");
  } catch {
    return crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_PADDING }, bytes).toString("utf8");
  }
}

/* ---------- the account ---------- */

const clientAuth = (account) => ({ Authorization: `${account.user} ${account.token}` });

/* GET /client/users/me: { login, org, plan } */
export async function zedAccount(account) {
  const r = await fetch(`${CLOUD}/client/users/me`, { headers: clientAuth(account), redirect: "error" });
  if (r.status === 401) throw fail("Zed signed this computer out. Sign in to Zed again in the Bridge window.", 401);
  if (!r.ok) throw fail(`Zed answered ${r.status}.`);
  const d = await r.json();
  const org = d.default_organization_id || d.organizations?.[0]?.id || null;
  return { login: d.user?.github_login || d.user?.username || null, org, plan: (org && d.plans_by_organization?.[org]) || d.plan?.plan_v3 || d.plan?.plan || null };
}

/* The LLM token, by user: fetched once and again when Zed says it expired */
const llmTokens = new Map();
async function llmToken(account, fresh = false) {
  const cached = llmTokens.get(account.user);
  if (!fresh && cached) return cached;
  account.org ||= (await zedAccount(account)).org;
  const r = await fetch(`${CLOUD}/client/llm_tokens`, {
    method: "POST",
    headers: { ...clientAuth(account), "Content-Type": "application/json" },
    body: JSON.stringify({ organization_id: account.org }),
    redirect: "error",
  });
  if (r.status === 401) throw fail("Zed signed this computer out. Sign in to Zed again in the Bridge window.", 401);
  if (r.status === 402) throw fail("Zed's plan has no model use left (Zed asks for payment).", 429);
  if (!r.ok) throw fail(`Zed would not hand out a model token (${r.status}).`);
  const token = (await r.json())?.token;
  if (typeof token !== "string" || !token) throw fail("Zed sent no model token.");
  llmTokens.set(account.user, token);
  return token;
}
export const zedForget = (account) => llmTokens.delete(account?.user);

/* A request with the LLM token, made again once with a fresh one when Zed
   says the token expired or is outdated */
async function llm(account, path, init = {}) {
  const send = async (fresh) => fetch(`${CLOUD}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${await llmToken(account, fresh)}` },
    redirect: "error",
  });
  const res = await send(false);
  const stale = res.status === 401 || res.headers.get("x-zed-expired-token") || res.headers.get("x-zed-outdated-token");
  if (!stale) return res;
  await res.body?.cancel().catch(() => {});
  return send(true);
}

/* [{ id, name, ctx }]: the models Zed's own picker offers this plan */
export async function zedModels(account) {
  const r = await llm(account, "/models", { headers: { "x-zed-client-supports-x-ai": "true", "x-zed-version": ZED_VERSION } });
  if (!r.ok) throw await zedFailure(r);
  const d = await r.json();
  return (d.models || [])
    .filter((m) => m?.provider === "open_ai" && MODEL_OK.test(m.id || "") && !m.is_disabled)
    .map((m) => ({ id: m.id, name: m.display_name || m.id, ctx: m.max_token_count || null }));
}

/* A refused request as an Error with the status Nova should see: a used-up
   plan (402) is a 429, so a reserve account or another service can take
   over. Zed's errors are { code, message, retry_after }. */
export async function zedFailure(res) {
  const text = await res.text().catch(() => "");
  let j = {};
  try { j = JSON.parse(text); } catch {}
  const msg = String(j.message || text || res.statusText || "").slice(0, 300);
  const upstream = Number(j.upstream_status) || Number(String(j.code || "").match(/^upstream_http_(\d{3})$/)?.[1]) || 0;
  const status = res.status === 402 ? 429 : upstream === 429 || res.status === 429 ? 429 : res.status === 401 || res.status === 403 ? res.status : res.status === 404 ? 404 : res.status === 400 ? 400 : 502;
  const why = res.status === 402 ? "Zed's plan has no model use left" : status === 429 ? "Zed's rate limit or quota reached" : `Zed (${res.status})`;
  const minimum = res.headers.get("x-zed-minimum-required-version");
  return fail(`${why}${msg ? `: ${msg}` : "."}${minimum ? ` Zed now asks for version ${minimum}; the Bridge needs an update.` : ""}`, status, { retryAfter: Number(j.retry_after) || Number(res.headers.get("retry-after")) || null });
}

/* One `/completions` line, read: what the Codex parser makes of an OpenAI
   event, { status } for a word on the wait, { error }, or null */
export function parseZedLine(line) {
  let d;
  try { d = JSON.parse(line); } catch { return null; }
  if (!d || typeof d !== "object") return null;
  if (d.event) return parseCodexEvent(d.event);
  const s = d.status;
  if (s?.queued) return { status: `Queued at Zed (${Number(s.queued.position) + 1} ahead)` };
  if (s?.failed) return { error: String(s.failed.message || s.failed.code || "Zed could not finish the reply."), code: String(s.failed.code || ""), retryAfter: Number(s.failed.retry_after) || null };
  return null;
}

/* One reply. `request` is the Responses API request (the chat already in
   it), `thread` the chat's id at Zed (also its prompt cache key). */
export async function zedChat({ account, model, request, thread, signal }) {
  if (!MODEL_OK.test(model || "")) throw fail(`Unknown Zed model: ${model}`, 400);
  const res = await llm(account, "/completions", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "x-zed-version": ZED_VERSION,
      "x-zed-client-supports-status-messages": "true",
      "x-zed-client-supports-stream-ended-request-completion-status": "true",
    },
    body: JSON.stringify({
      thread_id: thread,
      prompt_id: crypto.randomUUID(),
      provider: "open_ai",
      model,
      provider_request: { ...request, model, prompt_cache_key: thread },
    }),
  });
  if (!res.ok) throw await zedFailure(res);
  return res;
}
