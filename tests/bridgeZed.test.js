import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { parseZedLine, zedFailure, zedSignIn } from "../bridge/zed.mjs";

/* Zed: its own browser sign-in, its model list, and replies through
   cloud.zed.dev/completions with the chat's thread id as the cache key.
   cloud.zed.dev is stubbed: no test reaches Zed. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-zed-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_HOPLITE_WSL = "0";
process.env.NOVA_BRIDGE_HOPLITE_BIN = path.join(TMP, "no-hoplite.mjs");
fs.writeFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, JSON.stringify({ zed: { source: "zed", user: "42", token: "access-1", org: "org_1", login: "mara" } }));

const sent = [];
const zed = {
  tokens: 0,
  expireNext: false,
  reply: () => [
    { event: { type: "response.output_text.delta", delta: "Evening, " } },
    { event: { type: "response.output_text.delta", delta: "keeper." } },
    { event: { type: "response.completed", response: { usage: { input_tokens: 1928, output_tokens: 3, total_tokens: 1931, input_tokens_details: { cached_tokens: 1848 } } } } },
    { status: "stream_ended" },
  ].map((l) => JSON.stringify(l)).join("\n") + "\n",
  completions: null,
};
const realFetch = globalThis.fetch;
const { server } = await import("../bridge/bridge.mjs");
let base;
const H = { Authorization: "Bearer test-bridge-key", "Content-Type": "application/json" };
const chat = (body) => realFetch(`${base}/v1/chat/completions`, { method: "POST", headers: H, body: JSON.stringify(body) });

beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith("https://cloud.zed.dev/")) return realFetch(url, init);
    const p = new URL(u).pathname;
    sent.push({ path: p, init });
    if (p === "/client/llm_tokens") {
      expect(init.headers.Authorization).toBe("42 access-1");
      return new Response(JSON.stringify({ token: `llm-${++zed.tokens}` }));
    }
    if (p === "/models") return new Response(JSON.stringify({ models: [
      { provider: "open_ai", id: "gpt-6-luna", display_name: "GPT-6 Luna", max_token_count: 400000 },
      { provider: "anthropic", id: "claude-x", display_name: "Claude X", max_token_count: 200000 },
      { provider: "open_ai", id: "gpt-old", display_name: "Old", max_token_count: 1, is_disabled: true },
    ], default_model: "gpt-6-luna" }));
    if (p === "/completions") {
      if (zed.expireNext) { zed.expireNext = false; return new Response("expired", { status: 401, headers: { "x-zed-expired-token": "true" } }); }
      if (zed.completions) return zed.completions();
      return new Response(zed.reply(), { headers: { "x-zed-server-supports-status-messages": "true" } });
    }
    return new Response("not found", { status: 404 });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => { vi.restoreAllMocks(); return new Promise((r) => server.close(r)); });

it("signs in the way the Zed app does: an RSA key out, the token back encrypted to it", async () => {
  let url;
  const done = zedSignIn({ open: (u) => { url = new URL(u); } });
  await vi.waitFor(() => expect(url).toBeTruthy());
  expect(url.origin + url.pathname).toBe("https://zed.dev/native_app_signin");
  const der = Buffer.from(url.searchParams.get("native_app_public_key").replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const key = crypto.createPublicKey({ key: der, format: "der", type: "pkcs1" });
  const sealed = crypto.publicEncrypt({ key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from("secret-token")).toString("base64url");
  const port = url.searchParams.get("native_app_port");
  /* anything else that knocks is turned away */
  expect((await realFetch(`http://127.0.0.1:${port}/?user_id=x`, { redirect: "manual" })).status).toBe(404);
  const r = await realFetch(`http://127.0.0.1:${port}/?user_id=42&access_token=${sealed}`, { redirect: "manual" });
  expect(r.status).toBe(302);
  expect(r.headers.get("location")).toBe("https://zed.dev/native_app_signin_succeeded");
  expect(await done).toEqual({ user: "42", token: "secret-token" });
});

it("reads Zed's stream: the upstream's events, the queue, a failure", () => {
  expect(parseZedLine(JSON.stringify({ event: { type: "response.output_text.delta", delta: "Hi" } }))).toMatchObject({ content: "Hi" });
  expect(parseZedLine(JSON.stringify({ status: { queued: { position: 2 } } }))).toEqual({ status: "Queued at Zed (3 ahead)" });
  expect(parseZedLine(JSON.stringify({ status: { failed: { code: "upstream_http_429", message: "Slow down", retry_after: 3 } } }))).toMatchObject({ error: "Slow down", retryAfter: 3 });
  expect(parseZedLine(JSON.stringify({ status: "stream_ended" }))).toBeNull();
});

it("turns a used-up plan (402) into a 429, so a reserve or another service takes over", async () => {
  expect(await zedFailure(new Response("{}", { status: 402 }))).toMatchObject({ status: 429 });
  expect(await zedFailure(new Response(JSON.stringify({ code: "upstream_http_429", message: "busy", retry_after: 2 }), { status: 500 }))).toMatchObject({ status: 429, retryAfter: 2 });
});

it("lists the plan's OpenAI models in Nova's picker", async () => {
  const d = await (await realFetch(`${base}/v1/models`, { headers: H })).json();
  const ids = d.data.map((m) => m.id);
  expect(ids).toContain("zed/gpt-6-luna");
  expect(ids).not.toContain("zed/claude-x");
  expect(ids).not.toContain("zed/gpt-old");
});

it("keeps a chat on one Zed thread and prompt cache, and only that chat", async () => {
  const messages = [{ role: "system", content: "You are Mara." }, { role: "user", content: "Evening." }];
  const r = await chat({ model: "zed/gpt-6-luna", stream: false, messages, nova_chat: "chat1" });
  expect(r.status).toBe(200);
  expect((await r.json()).choices[0].message.content).toBe("Evening, keeper.");
  const body = () => JSON.parse(sent.filter((x) => x.path === "/completions").at(-1).init.body);
  const first = body();
  expect(first).toMatchObject({ provider: "open_ai", model: "gpt-6-luna" });
  expect(first.provider_request.prompt_cache_key).toBe(first.thread_id);
  expect(first.provider_request.instructions).toBe("You are Mara.");
  expect(sent.filter((x) => x.path === "/completions").at(-1).init.headers.Authorization).toBe("Bearer llm-1");

  /* the next turn, with a tracker that changes: the same thread, the same opening */
  await chat({ model: "zed/gpt-6-luna", stream: false, nova_chat: "chat1", messages: [...messages, { role: "assistant", content: "Evening, keeper." }, { role: "system", content: "[Tracker: dusk]" }, { role: "user", content: "Tea?" }] });
  const second = body();
  expect(second.thread_id).toBe(first.thread_id);
  expect(second.provider_request.instructions).toBe("You are Mara.");
  expect(second.prompt_id).not.toBe(first.prompt_id);

  /* a new chat with the same character: a thread of its own */
  await chat({ model: "zed/gpt-6-luna", stream: false, messages, nova_chat: "chat2" });
  expect(body().thread_id).not.toBe(first.thread_id);
});

it("gets a fresh model token when Zed says it expired, and reports a used-up plan as 429", async () => {
  zed.expireNext = true;
  const before = zed.tokens;
  const r = await chat({ model: "zed/gpt-6-luna", stream: false, messages: [{ role: "user", content: "Hi" }] });
  expect(r.status).toBe(200);
  expect(zed.tokens).toBe(before + 1);

  zed.completions = () => new Response(JSON.stringify({ code: "payment_required", message: "Upgrade" }), { status: 402 });
  try {
    expect((await chat({ model: "zed/gpt-6-luna", stream: false, messages: [{ role: "user", content: "Hi" }] })).status).toBe(429);
  } finally {
    zed.completions = null;
  }
});
