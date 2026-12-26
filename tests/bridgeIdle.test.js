import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

/* A service that thinks for longer than the Bridge's silence limit (1 s here) */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-idle-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_TIMEOUT = "1";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.CODEX_HOME = path.join(TMP, ".codex");
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_HOPLITE_WSL = "0";
process.env.NOVA_BRIDGE_HOPLITE_BIN = path.join(TMP, "no-hoplite.mjs");
process.env.NOVA_BRIDGE_AGY_BIN = path.join(import.meta.dirname, "fixtures", "fake-agy.mjs");
fs.writeFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, JSON.stringify({ antigravity: { source: "agy-cli" } }));
const { server } = await import("../bridge/bridge.mjs");

it("waits for Antigravity while it works, streamed or not", async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.FAKE_AGY_DELAY = "2500";
  try {
    const ask = (stream) => fetch(`http://127.0.0.1:${server.address().port}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: "Bearer test-bridge-key", "Content-Type": "application/json" },
      body: JSON.stringify({ model: "antigravity/gemini-4-hydrogen-high", stream, messages: [{ role: "user", content: "hi" }] }),
    }).then((r) => r.text());
    for (const reply of await Promise.all([ask(false), ask(true)])) expect(reply).toMatch(/Hello from agy/);
  } finally {
    delete process.env.FAKE_AGY_DELAY;
    await new Promise((r) => server.close(r));
  }
}, 15000);
