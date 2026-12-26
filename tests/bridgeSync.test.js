import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

/* The shared copy on the Bridge (/sync): two devices sending at once. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-sync-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_SYNC_DIR = path.join(TMP, "sync");
const { server } = await import("../bridge/bridge.mjs");

beforeAll(() => new Promise((r) => server.listen(0, "127.0.0.1", r)));
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(TMP, { recursive: true, force: true });
});

const backup = (who) => JSON.stringify({ app: "nova", who });
/* a PUT whose body is sent in two halves, so another can finish in between */
function put(who, baseRev) {
  const body = backup(who);
  let done;
  const answer = new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1", port: server.address().port, path: "/sync", method: "PUT",
      headers: { Authorization: "Bearer test-bridge-key", "Content-Type": "application/json", ...(baseRev == null ? {} : { "X-Nova-Base-Rev": String(baseRev) }) },
    }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    });
    req.on("error", reject);
    req.write(body.slice(0, 15));
    done = () => req.end(body.slice(15));
  });
  return { answer, finish: () => { done(); return answer; } };
}

it("refuses an upload another device overtook while it was being sent", async () => {
  const slow = put("phone", 0);
  while (!fs.existsSync(process.env.NOVA_BRIDGE_SYNC_DIR) || !fs.readdirSync(process.env.NOVA_BRIDGE_SYNC_DIR).length) await new Promise((r) => setTimeout(r, 10));
  const first = await put("desktop", 0).finish();
  expect(first).toMatchObject({ status: 200, body: { rev: expect.any(Number) } });
  expect(await slow.finish()).toMatchObject({ status: 409, body: { rev: first.body.rev, error: { message: expect.stringMatching(/Get its changes first/) } } });
  /* the desktop's copy stands, and nothing half-sent is left behind */
  expect(fs.readFileSync(path.join(process.env.NOVA_BRIDGE_SYNC_DIR, "library.json"), "utf8")).toBe(backup("desktop"));
  expect(fs.readdirSync(process.env.NOVA_BRIDGE_SYNC_DIR).sort()).toEqual(["library.json", "library.meta.json"]);
  /* and an old revision is refused before anything is stored */
  expect((await put("phone", 0).finish()).status).toBe(409);
  expect((await put("phone", first.body.rev).finish()).body.rev).toBeGreaterThan(first.body.rev);
});

it("a new Bridge takes any first send, then refuses a revision seen on the old one", async () => {
  fs.rmSync(process.env.NOVA_BRIDGE_SYNC_DIR, { recursive: true });
  expect((await put("tablet", 2).finish()).status).toBe(200);
  await put("tablet", (await put("tablet", null).finish()).body.rev).finish();
  for (const old of [1, 2, 3]) expect((await put("phone", old).finish()).status).toBe(409);
  expect(fs.readFileSync(path.join(process.env.NOVA_BRIDGE_SYNC_DIR, "library.json"), "utf8")).toBe(backup("tablet"));
});
