import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

/* OpenCode and Kilo: the CLI's own server on this computer (a fake here),
   every provider it is signed in to in Nova's picker, one CLI session per
   Nova chat with only the new turns sent, a used-up free tier as a 429, and
   Kilo's own device sign-in. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-opencode-"));
const FAKE = path.join(import.meta.dirname, "fixtures", "fake-opencode.mjs");
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_HOPLITE_WSL = "0";
process.env.NOVA_BRIDGE_HOPLITE_BIN = path.join(TMP, "no-hoplite.mjs");
process.env.NOVA_BRIDGE_OPENCODE_BIN = FAKE;
process.env.NOVA_BRIDGE_KILO_BIN = FAKE;
fs.writeFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, JSON.stringify({ opencode: { source: "opencode-cli" } }));

const { server, bridgeSignIn, bridgeInfo, bridgeSetOpener } = await import("../bridge/bridge.mjs");
let base;
const H = { Authorization: "Bearer test-bridge-key", "Content-Type": "application/json" };
const chat = (body) => fetch(`${base}/v1/chat/completions`, { method: "POST", headers: H, body: JSON.stringify(body) });
const log = (kind) => fs.readFileSync(path.join(TMP, `.nova-bridge-${kind}`, "requests.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const prompts = (kind) => log(kind).filter((r) => r.path.endsWith("/prompt_async"));

beforeAll(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((r) => server.close(r)));

it("lists the text models of every provider the CLI is signed in to", async () => {
  const ids = (await (await fetch(`${base}/v1/models`, { headers: H })).json()).data.map((m) => m.id);
  expect(ids).toContain("opencode/openrouter/vendor/model-a");
  expect(ids).toContain("opencode/opencode/free-one");
  expect(ids).not.toContain("opencode/openrouter/vendor/painter");
  expect(ids).not.toContain("opencode/anthropic/not-signed-in");
  /* the server runs in its own folder, with the tool-less "nova" agent */
  const config = JSON.parse(fs.readFileSync(path.join(TMP, ".nova-bridge-opencode", "opencode.json"), "utf8"));
  expect(config.agent.nova.tools).toEqual({ "*": false });
});

it("keeps a chat in one CLI session, sends only what is new, and keeps it when the model changes", async () => {
  const first = [{ role: "system", content: "You are Mara." }, { role: "user", content: "Evening." }];
  const r = await chat({ model: "opencode/openrouter/vendor/model-a", stream: false, nova_chat: "c1", messages: first });
  expect(r.status).toBe(200);
  const d = await r.json();
  expect(d.choices[0].message.content).toBe("Evening, keeper.");
  expect(d.choices[0].message.reasoning).toBe("Thinking.");
  const p1 = prompts("opencode").at(-1);
  expect(p1.body).toMatchObject({ agent: "nova", model: { providerID: "openrouter", modelID: "vendor/model-a" } });
  expect(p1.body.parts[0].text).toContain("You are Mara.");
  const session = p1.path.split("/")[2];

  /* the next turn, on another model: the same session, only the new turn */
  await chat({ model: "opencode/opencode/free-one", stream: false, nova_chat: "c1", messages: [...first, { role: "assistant", content: "Evening, keeper." }, { role: "user", content: "Tea?" }] });
  const p2 = prompts("opencode").at(-1);
  expect(p2.path.split("/")[2]).toBe(session);
  expect(p2.body.model).toEqual({ providerID: "opencode", modelID: "free-one" });
  expect(p2.body.parts[0].text).toContain("Tea?");
  expect(p2.body.parts[0].text).not.toContain("You are Mara.");

  /* a new chat with the same character: a session of its own */
  await chat({ model: "opencode/openrouter/vendor/model-a", stream: false, nova_chat: "c2", messages: first });
  expect(prompts("opencode").at(-1).path.split("/")[2]).not.toBe(session);
});

it("starts the chat over in a new session when the CLI no longer has its own", async () => {
  const first = [{ role: "system", content: "You are Mara." }, { role: "user", content: "Evening." }];
  await chat({ model: "opencode/openrouter/vendor/model-a", stream: false, nova_chat: "c3", messages: first });
  const gone = prompts("opencode").at(-1).path.split("/")[2];
  await fetch(`${base}/v1/models`, { headers: H });
  /* the session is deleted behind the Bridge's back */
  const { cliServer } = await import("../bridge/opencode-cli.mjs");
  const s = await cliServer("opencode", TMP);
  await fetch(`${s.url}/session/${gone}`, { method: "DELETE", headers: { Authorization: s.auth } });
  const r = await chat({ model: "opencode/openrouter/vendor/model-a", stream: false, nova_chat: "c3", messages: [...first, { role: "assistant", content: "Evening, keeper." }, { role: "user", content: "Tea?" }] });
  expect(r.status).toBe(200);
  const last = prompts("opencode").at(-1);
  expect(last.path.split("/")[2]).not.toBe(gone);
  expect(last.body.parts[0].text).toContain("You are Mara.");
});

it("signs Kilo in to its own account with a device code, then lists who is signed in", async () => {
  const opened = [];
  bridgeSetOpener((u) => opened.push(u));
  try {
    await bridgeSignIn("kilo", { window: true });
    await expect.poll(() => bridgeInfo().subscriptions.find((p) => p.id === "kilo").flow?.code, { timeout: 10000 }).toBe("ABCD-1234");
    expect(opened).toEqual(["https://app.kilo.ai/device-auth?code=ABCD-1234"]);
    await expect.poll(() => bridgeInfo().subscriptions.find((p) => p.id === "kilo").connected, { timeout: 10000 }).toBe(true);
    const kilo = bridgeInfo().subscriptions.find((p) => p.id === "kilo");
    expect(kilo.note).toBe("Signed in as mara@example.com");
    expect(kilo.accounts).toEqual(["mara@example.com"]);
    expect(bridgeInfo().subscriptions.find((p) => p.id === "opencode").accounts).toEqual(["The opencode CLI on this computer"]);
  } finally {
    bridgeSetOpener(null);
  }
});

it("reports a used-up free tier as a 429 instead of waiting for the retry", async () => {
  const r = await chat({ model: "opencode/opencode/free-one", stream: false, nova_chat: "c4", messages: [{ role: "user", content: "[fake: limit]" }] });
  expect(r.status).toBe(429);
  expect((await r.json()).error.message).toMatch(/Free usage exceeded/);
  expect(log("opencode").some((x) => x.path.endsWith("/abort"))).toBe(true);
  /* the session it opened goes too, or every retry leaves one in the user's list */
  const opened = prompts("opencode").at(-1).path.split("/")[2];
  await expect.poll(() => log("opencode").some((x) => x.method === "DELETE" && x.path === `/session/${opened}`), { timeout: 3000 }).toBe(true);
});
