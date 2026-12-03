import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/* Antigravity is the agy program on this computer, run headless: the Bridge
   keeps no token of it, calls no Google endpoint, and chats through agy. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-agy-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_AGY_BIN = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "fixtures", "fake-agy.mjs");
process.env.FAKE_AGY_LOG = path.join(TMP, "agy.log");
fs.writeFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, JSON.stringify({ antigravity: { access_token: "old", refresh_token: "1//old", source: "agy" } }));
const { server, agyDiscovered } = await import("../bridge/bridge.mjs");

const realFetch = globalThis.fetch;
let base;
const store = () => JSON.parse(fs.readFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, "utf8"));
beforeAll(async () => {
  await agyDiscovered;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

it("uses the agy sign-in without keeping any token, and drops one an older Bridge copied", () => {
  expect(store().antigravity).toEqual({ source: "agy-cli" });
});

it("lists the models `agy models` lists", async () => {
  const d = await (await realFetch(`${base}/v1/models`, { headers: { Authorization: "Bearer test-bridge-key" } })).json();
  expect(d.data.map((m) => m.id)).toEqual(["antigravity/gemini-4-hydrogen-high", "antigravity/gemini-4-hydrogen-low"]);
});

it("chats by running agy headless, read-only, and calls no Google endpoint", async () => {
  const upstream = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith(base)) return realFetch(url, { ...init, headers: { ...init.headers, Authorization: "Bearer test-bridge-key" } });
    upstream.push(u);
    throw new TypeError(`unexpected upstream ${u}`);
  }));
  const r = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "antigravity/gemini-4-hydrogen-high", stream: false, messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "hi" }] }),
  });
  vi.unstubAllGlobals();
  expect(r.status).toBe(200);
  expect((await r.json()).choices[0].message.content).toMatch(/^Hello from agy/);
  expect(upstream).toEqual([]);
  const run = fs.readFileSync(process.env.FAKE_AGY_LOG, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((a) => a[0].startsWith("-p="));
  expect(run).toEqual(expect.arrayContaining(["--model", "antigravity/gemini-4-hydrogen-high".replace("antigravity/", ""), "--mode", "plan", "--sandbox"]));
  expect(run[0]).toContain("Be brief.");
});

it("keeps listing agy's models when a later read of them fails", async () => {
  const listed = async () => (await (await realFetch(`${base}/v1/models`, { headers: { Authorization: "Bearer test-bridge-key" } })).json()).data.map((m) => m.id);
  const reads = () => fs.readFileSync(process.env.FAKE_AGY_LOG, "utf8").trim().split("\n").filter((l) => l === '["models"]').length;
  const ids = ["antigravity/gemini-4-hydrogen-high", "antigravity/gemini-4-hydrogen-low"];
  expect(await listed()).toEqual(ids);
  const before = reads();
  /* past the Bridge's 30 s list cache and agy's 60 s status cache, with agy failing */
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61000);
  process.env.FAKE_AGY_OUT = "1";
  try {
    expect(await listed()).toEqual(ids);
    expect(reads()).toBe(before + 1);
  } finally {
    delete process.env.FAKE_AGY_OUT;
    clock.mockRestore();
  }
});

it("picks agy up again from Sign in, after a sign-out here", async () => {
  const { bridgeSignIn, bridgeSignOut } = await import("../bridge/bridge.mjs");
  bridgeSignOut("antigravity");
  expect(store().antigravity).toBeNull();
  await bridgeSignIn("antigravity");
  expect(store().antigravity).toEqual({ source: "agy-cli" });
  fs.mkdirSync(path.join(TMP, ".codex"), { recursive: true });
  fs.writeFileSync(path.join(TMP, ".codex", "auth.json"), JSON.stringify({ tokens: { access_token: "a", refresh_token: "r" } }));
  bridgeSignOut("openai");
  await bridgeSignIn("openai");
  expect(store().openai).toEqual({ source: "codex-cli" });
});
