import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

/* ChatGPT through the Codex CLI's sign-in: renewing it. OpenAI's servers are
   stubbed: no test reaches them. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-openai-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.CODEX_HOME = path.join(TMP, ".codex");
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_HOPLITE_WSL = "0";
process.env.NOVA_BRIDGE_HOPLITE_BIN = path.join(TMP, "no-hoplite.mjs");
process.env.NOVA_BRIDGE_AGY_BIN = path.join(TMP, "no-agy.mjs");
const CODEX = path.join(process.env.CODEX_HOME, "auth.json");
fs.mkdirSync(process.env.CODEX_HOME);
fs.writeFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, JSON.stringify({ openai: { source: "codex-cli" } }));

const realFetch = globalThis.fetch;
const { server } = await import("../bridge/bridge.mjs");
let base, renew;
const chat = async () => {
  const r = await realFetch(`${base}/v1/chat/completions`, { method: "POST", headers: { Authorization: "Bearer test-bridge-key", "Content-Type": "application/json" }, body: JSON.stringify({ model: "openai/gpt-6", stream: false, messages: [{ role: "user", content: "hi" }] }) });
  return { status: r.status, body: await r.json() };
};
beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const u = String(url);
    if (u.startsWith("https://auth.openai.com/oauth/token")) return renew(JSON.parse(init.body).refresh_token);
    if (!u.startsWith("https://chatgpt.com/")) return new Response("{}", { status: 404 });
    if (new Headers(init.headers).get("authorization") !== "Bearer fresh") return new Response("{}", { status: 401 });
    return new Response(["response.output_text.delta", "response.completed"].map((type) => `data: ${JSON.stringify({ type, delta: "Hello", response: {} })}\n\n`).join(""));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => { vi.restoreAllMocks(); return new Promise((r) => server.close(r)); });
beforeEach(() => fs.writeFileSync(CODEX, JSON.stringify({ OPENAI_API_KEY: null, tokens: { access_token: "old", refresh_token: "r1" } })));

it("renews the sign-in once for replies asked at the same moment", async () => {
  const used = [];
  renew = async (token) => {
    await new Promise((r) => setTimeout(r, 100));
    used.push(token);
    /* a refresh token works once */
    return used.length > 1 ? new Response("{}", { status: 401 }) : new Response(JSON.stringify({ access_token: "fresh", refresh_token: "r2", expires_in: 3600 }));
  };
  expect((await Promise.all([chat(), chat()])).map((r) => r.status)).toEqual([200, 200]);
  expect(used).toEqual(["r1"]);
  expect(JSON.parse(fs.readFileSync(CODEX, "utf8"))).toMatchObject({ OPENAI_API_KEY: null, tokens: { access_token: "fresh", refresh_token: "r2" } });
  expect(fs.readdirSync(process.env.CODEX_HOME)).toEqual(["auth.json"]);
});

it("asks for a new sign-in only when OpenAI refuses the old one", async () => {
  renew = async () => { throw new TypeError("fetch failed"); };
  expect(await chat()).toMatchObject({ status: 502, body: { error: { message: "ChatGPT's sign-in server is not answering. Try again." } } });
  renew = async () => new Response("busy", { status: 503 });
  expect((await chat()).status).toBe(502);
  renew = async () => new Response("{}", { status: 400 });
  expect(await chat()).toMatchObject({ status: 401, body: { error: { message: expect.stringMatching(/sign-in expired/) } } });
});
