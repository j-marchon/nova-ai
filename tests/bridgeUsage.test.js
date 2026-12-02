import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/* Antigravity is signed in (agy), and `agy usage` carries the quotas. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-usage-test-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
fs.writeFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, JSON.stringify({
  antigravity: { source: "agy-cli" },
  claude: { source: "claude-code" },
}));
process.env.NOVA_BRIDGE_AGY_BIN = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "fixtures", "fake-agy.mjs");
const { server } = await import("../bridge/bridge.mjs");

const realFetch = globalThis.fetch;
const hours = (h) => new Date(Date.now() + h * 3600000).toISOString();
let rows = "";

describe("Usage limits on /v1/usage", () => {
  let base;
  beforeAll(async () => {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const usage = (query = "") => {
    process.env.FAKE_AGY_USAGE = rows;
    return realFetch(`${base}/v1/usage${query}`, { headers: { Authorization: "Bearer test-bridge-key" } });
  };

  it("needs the key", async () => {
    expect((await realFetch(`${base}/v1/usage`)).status).toBe(401);
  });

  it("shows Antigravity's 5-hour and weekly allowances, and says Claude reports nothing", async () => {
    rows = `Gemini Models	Five Hour Limit Remaining	60%	${hours(2)}
Gemini Models	Weekly Limit Remaining	0%	${hours(90)}`;
    const d = await (await usage()).json();
    expect(d.providers.antigravity).toMatchObject({ kind: "quota" });
    expect(d.providers.antigravity.windows.map((w) => [w.id, w.remaining])).toEqual([["5h", 0.6], ["weekly", 0]]);
    expect(d.providers.antigravity.models).toHaveLength(2);
    expect(d.providers.antigravity.raw).toBeUndefined();
    expect(d.providers.claude).toEqual({ connected: true, kind: "none" });
    expect(d.providers["gemini-web"]).toBeUndefined();
  });

  it("can show the rows as agy printed them", async () => {
    const d = await (await usage("?raw=1")).json();
    expect(d.providers.antigravity.raw).toHaveLength(2);
  });
});
