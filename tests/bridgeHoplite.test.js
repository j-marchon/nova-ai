import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { parseHopliteLine, hopliteFailure, findKey, hopliteStatus, hopliteKey } from "../bridge/hoplite-cli.mjs";

/* Hoplite is the hoplite CLI on this computer: the Bridge picks up its
   sign-in, chats through `hoplite ask` with the conversation on stdin, and
   reports a used-up allowance as a 429 the Usage tab can show. */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nova-bridge-hoplite-"));
process.env.NOVA_BRIDGE_KEY = "test-bridge-key";
process.env.NOVA_BRIDGE_HOME = TMP;
process.env.XDG_CONFIG_HOME = TMP;
delete process.env.HOPLITE_API_KEY;
process.env.NOVA_BRIDGE_AUTH_FILE = path.join(TMP, "auth.json");
process.env.NOVA_BRIDGE_AGY_BIN = path.join(import.meta.dirname, "fixtures", "fake-agy.mjs");
process.env.FAKE_AGY_OUT = "1";
process.env.NOVA_BRIDGE_HOPLITE_BIN = path.join(import.meta.dirname, "fixtures", "fake-hoplite.mjs");
process.env.FAKE_HOPLITE_LOG = path.join(TMP, "hoplite.log");
const { server, hopliteDiscovered } = await import("../bridge/bridge.mjs");

let base;
const H = { Authorization: "Bearer test-bridge-key", "Content-Type": "application/json" };
const store = () => JSON.parse(fs.readFileSync(process.env.NOVA_BRIDGE_AUTH_FILE, "utf8"));
const runs = () => fs.readFileSync(process.env.FAKE_HOPLITE_LOG, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const chat = (body) => fetch(`${base}/v1/chat/completions`, { method: "POST", headers: H, body: JSON.stringify(body) });
/* Hoplite's API, stubbed for every test: the archive calls it gets */
const patched = [];
const realFetch = globalThis.fetch;
beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
    if (!String(url).startsWith("https://api.hoplite.sh/")) return realFetch(url, init);
    if (init?.method === "PATCH") patched.push([String(url).split("/").pop(), JSON.parse(init.body).status === "archived"]);
    return Promise.resolve(new Response(JSON.stringify({ ok: true, thread: {}, models: [], projects: [] }), { status: 200 }));
  });
  await hopliteDiscovered;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => { vi.restoreAllMocks(); return new Promise((r) => server.close(r)); });

it("uses the hoplite CLI's sign-in without keeping any token", () => {
  expect(store().hoplite).toEqual({ source: "hoplite-cli" });
});

it("lists Hoplite's default model when no API key can be read", async () => {
  const d = await (await fetch(`${base}/v1/models`, { headers: H })).json();
  expect(d.data.map((m) => m.id)).toContain("hoplite/default");
});

it("chats through hoplite ask, the conversation on stdin, and answers with final_output", async () => {
  const r = await chat({ model: "hoplite/gpt-6.1", stream: false, messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "hi" }] });
  expect(r.status).toBe(200);
  const d = await r.json();
  expect(d.choices[0].message.content).toBe("Hello from Hoplite");
  expect(d.usage).toMatchObject({ prompt_tokens: 7, completion_tokens: 4 });
  const ask = runs().find((x) => x.args[0] === "ask");
  expect(ask.args).toEqual(expect.arrayContaining(["--json=stream", "--model", "gpt-6.1"]));
  expect(ask.input).toMatch(/Be brief\./);
  expect(ask.input).toMatch(/hi/);
});

it("leaves --model out for the default model", async () => {
  await chat({ model: "hoplite/default", stream: false, messages: [{ role: "user", content: "hi" }] });
  expect(runs().filter((x) => x.args[0] === "ask").pop().args).not.toContain("--model");
});

it("reports a used-up allowance as 429 and shows it in /usage", async () => {
  process.env.FAKE_HOPLITE_FAIL = "limit";
  try {
    const r = await chat({ model: "hoplite/default", stream: false, messages: [{ role: "user", content: "hi" }] });
    const body = await r.json();
    expect([r.status, body.error.message]).toEqual([429, expect.stringMatching(/Daily included usage reached/)]);
  } finally {
    delete process.env.FAKE_HOPLITE_FAIL;
  }
  const u = await (await fetch(`${base}/v1/usage`, { headers: H })).json();
  expect(u.providers.hoplite).toMatchObject({ kind: "spend", limit: { resetsAt: "2026-12-05T00:00:00Z" } });
  expect(u.providers.hoplite.limitHit.message).toMatch(/Daily included usage/);
  expect(u.bridge.requests).toBeGreaterThan(0);
});

it("reads the stream loosely and finds a saved key anywhere in the credentials file", () => {
  expect(parseHopliteLine('{"type":"assistant_text","delta":"x"}')).toEqual({ text: "x" });
  expect(parseHopliteLine('{"type":"usage","usage":{"inputTokens":3,"outputTokens":2}}')).toEqual({ usage: { prompt_tokens: 3, completion_tokens: 2 } });
  expect(parseHopliteLine('{"output":"a","exit_code":0}')).toEqual({ result: { output: "a", exit_code: 0 } });
  expect(parseHopliteLine("not json")).toBeNull();
  expect(hopliteFailure({ error: "NotSignedIn" }).status).toBe(401);
  expect(findKey({ profiles: [{ name: "w", key: "hop_abcdefgh1234" }] })).toBe("hop_abcdefgh1234");
  expect(findKey({ key: "sk-nope" })).toBeNull();
});

it("runs Hoplite in WSL with the arguments kept out of the shell's text", async () => {
  const { wslCommand } = await import("../bridge/hoplite-cli.mjs");
  const cmd = wslCommand({ NOVA_BRIDGE_HOPLITE_PROJECT: "proj_1" });
  expect(cmd.slice(0, 5)).toEqual(["--cd", "~", "-e", "sh", "-lc"]);
  expect(cmd[5]).toMatch(/HOPLITE_PROJECT_ID=proj_1;/);
  expect(cmd[5]).toMatch(/exec dbus-run-session -- sh -c "\$run" "\$0" "\$@"; fi; exec "\$0" "\$@"$/);
  expect(cmd.at(-1)).toBe("hoplite");
  expect(wslCommand({ NOVA_BRIDGE_HOPLITE_PROJECT: "x; rm -rf ~" })[5]).not.toMatch(/HOPLITE_PROJECT_ID/);
});

it("explains WSL failures, which wsl.exe prints on stdout", async () => {
  const { wslFailure } = await import("../bridge/hoplite-cli.mjs");
  const utf16 = (s) => s.split("").join("\0");
  expect(wslFailure(utf16("WSL2 is not supported.\r\nError code: Wsl/Service/CreateInstance/CreateVm/HCS/HCS_E_HYPERV_NOT_INSTALLED\r\n"), "").message).toMatch(/Virtual Machine Platform is off/);
  expect(wslFailure("Something broke\r\n", "").message).toBe("Could not reach WSL: Something broke");
  expect(wslFailure("", "").message).toBe("Could not reach WSL: unknown error");
});

it("keeps a chat in one Hoplite thread and sends only what is new", async () => {
  const sys = { role: "system", content: "You are Mara. Stay in character." };
  const first = [sys, { role: "user", content: "Hello there" }];
  await chat({ model: "hoplite/thread-test", stream: false, messages: first, nova_chat: "chatX" });
  const opened = runs().filter((x) => x.args[0] === "ask").pop();
  expect(opened.args.some((a) => a.startsWith("--resume"))).toBe(false);
  const id = store().hoplite.threads[0].id;

  /* Nova tidied the reply's spacing: still the same chat */
  const next = [...first, { role: "assistant", content: "Hello  from Hoplite\n" }, { role: "system", content: "[Scene: the pier, dusk]" }, { role: "user", content: "Walk with me" }];
  const r = await (await chat({ model: "hoplite/thread-test", stream: false, messages: next, nova_chat: "chatX" })).json();
  const resumed = runs().filter((x) => x.args[0] === "ask").pop();
  expect(resumed.args).toContain(`--resume=${id}`);
  expect(resumed.input).toMatch(/Walk with me/);
  expect(resumed.input).toMatch(/\[Scene: the pier, dusk\]/);
  expect(resumed.input).not.toMatch(/Stay in character|Hello there/);
  /* the thread's running totals, less what came before */
  expect(r.usage).toMatchObject({ prompt_tokens: 7, completion_tokens: 4 });

  /* the same request again is a swipe: the same thread, told the last reply went */
  await chat({ model: "hoplite/thread-test", stream: false, messages: next, nova_chat: "chatX" });
  const swiped = runs().filter((x) => x.args[0] === "ask").pop();
  expect(swiped.args).toContain(`--resume=${id}`);
  expect(swiped.input).toMatch(/discarded/);
  expect(swiped.input).not.toMatch(/Walk with me|\[Scene/);

  /* another chat: a thread of its own */
  await chat({ model: "hoplite/thread-test", stream: false, messages: next, nova_chat: "chatY" });
  expect(runs().filter((x) => x.args[0] === "ask").pop().args.some((a) => a.startsWith("--resume"))).toBe(false);
});

it("adds a reserve account and switches to it when the first runs out", async () => {
  const { bridgeSignIn, bridgeInfo, bridgeSignOut } = await import("../bridge/bridge.mjs");
  fs.mkdirSync(path.join(TMP, "hoplite"), { recursive: true });
  fs.writeFileSync(path.join(TMP, "hoplite", "credentials.json"), JSON.stringify({ key: "hop_firstaccount1" }));
  process.env.FAKE_HOPLITE_NEXT_KEY = "hop_secondaccount2";
  await bridgeSignIn("hoplite", { reserve: true });
  await expect.poll(() => bridgeInfo().subscriptions.find((p) => p.id === "hoplite").reserves, { timeout: 10000 }).toBe(1);
  /* the account in use keeps its key in the CLI */
  expect(JSON.parse(fs.readFileSync(path.join(TMP, "hoplite", "credentials.json"), "utf8")).key).toBe("hop_firstaccount1");
  expect(store().hoplite.key).toBe("hop_firstaccount1");

  process.env.FAKE_HOPLITE_LIMITED = "hop_firstaccount1";
  try {
    const r = await chat({ model: "hoplite/default", stream: false, messages: [{ role: "user", content: "a new chat" }] });
    expect(r.status).toBe(200);
  } finally {
    delete process.env.FAKE_HOPLITE_LIMITED;
  }
  expect(store().hoplite.key).toBe("hop_secondaccount2");
  expect(store().reserves.hoplite.map((a) => a.key)).toEqual(["hop_firstaccount1"]);

  /* Disconnect hands over to the next account */
  await bridgeSignOut("hoplite");
  expect(store().hoplite.key).toBe("hop_firstaccount1");
  expect(store().reserves.hoplite).toEqual([]);
  expect(JSON.parse(fs.readFileSync(path.join(TMP, "hoplite", "credentials.json"), "utf8")).key).toBe("hop_firstaccount1");
});

it("keeps Nova's chat in one thread, archives the rest, and frees sandboxes at the limit", async () => {
  try {
    const sys = { role: "system", content: "You are Noor." };
    const send = (messages, chatId) => chat({ model: "hoplite/chat-test", stream: false, messages, ...(chatId ? { nova_chat: chatId } : {}) });
    const asks = () => runs().filter((x) => x.args[0] === "ask");
    await send([sys, { role: "user", content: "Morning" }], "chatA");
    const a = store().hoplite.threads.find((t) => t.chat === "chatA");
    /* Nova saved the reply with a tracker tag and a lorebook entry came in: the same thread */
    await send([sys, { role: "system", content: "[World info] Rain." }, { role: "user", content: "Morning" }, { role: "assistant", content: "Hello from Hoplite <mood>calm</mood>" }, { role: "user", content: "Tea?" }], "chatA");
    expect(asks().pop().args).toContain(`--resume=${a.id}`);
    expect(asks().at(-1).input).toMatch(/Rain\.[\s\S]*Tea\?/);
    expect(asks().at(-1).input).not.toMatch(/You are Noor|Morning/);

    /* the same character, a new chat: its own thread, and the last chat's is archived */
    await send([sys, { role: "user", content: "Morning" }], "chatB");
    expect(asks().pop().args.some((x) => x.startsWith("--resume"))).toBe(false);
    await expect.poll(() => patched.some(([id, v]) => id === a.id && v === true)).toBe(true);
    /* a background request: answered, archived at once and never tracked */
    await send([{ role: "user", content: "Summarise" }]);
    const oneOff = `thr_${runs().length + 1}`;
    await expect.poll(() => patched.some(([id, v]) => id === oneOff && v === true)).toBe(true);
    expect(store().hoplite.threads.every((t) => t.chat)).toBe(true);
    /* a third chat: chat B's thread is archived too */
    await send([sys, { role: "user", content: "Evening" }], "chatC");
    const b = store().hoplite.threads.find((t) => t.chat === "chatB");
    await expect.poll(() => patched.some(([id, v]) => id === b.id && v === true)).toBe(true);
    /* chat A again: unarchived, then resumed */
    await send([sys, { role: "user", content: "Morning" }, { role: "assistant", content: "Hello from Hoplite <mood>calm</mood>" }, { role: "user", content: "Tea?" }, { role: "assistant", content: "Hello from Hoplite" }, { role: "user", content: "Milk?" }], "chatA");
    expect(patched).toContainEqual([a.id, false]);
    expect(asks().pop().args).toContain(`--resume=${a.id}`);

    /* a chat deleted in Nova: its thread is archived and forgotten */
    const gone = await (await fetch(`${base}/v1/chats/forget`, { method: "POST", headers: H, body: JSON.stringify({ chats: ["chatC"] }) })).json();
    expect(gone.forgotten).toBe(1);
    expect(store().hoplite.threads.some((t) => t.chat === "chatC")).toBe(false);

    /* the sandbox limit: no reserve account takes over; the Bridge's open threads are archived and it tries again */
    process.env.FAKE_HOPLITE_FAIL = "sandbox";
    const before = patched.length;
    const r = await send([sys, { role: "user", content: "Night" }], "chatD");
    expect(r.status).toBe(503);
    expect(patched.length).toBeGreaterThan(before);
    /* the thread each failed run opened is archived, not left holding a sandbox */
    const failed = asks().filter((x) => /Night/.test(x.input)).length;
    expect(failed).toBe(2);
    const opened = runs().map((x, i) => (x.args[0] === "ask" && /Night/.test(x.input) ? `thr_${i + 2}` : null)).filter(Boolean);
    for (const id of opened) expect(patched).toContainEqual([id, true]);
    expect(hopliteFailure({ error: "HopliteTurnFailed" }, "Couldn't finish this turn: The sandbox limit has been reached")).toMatchObject({ status: 503, sandbox: true });
  } finally {
    delete process.env.FAKE_HOPLITE_FAIL;
  }
});

it("signed in to several workspaces, counts as signed in and uses the default workspace's key", async () => {
  const file = path.join(TMP, "hoplite", "credentials.json");
  const before = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, JSON.stringify({ version: 1, credentials: [
    { baseUrl: "https://api.hoplite.sh", orgId: "org_aaa", key: "hop_firstworkspace" },
    { baseUrl: "https://api.hoplite.sh", orgId: "org_bbb", orgName: "Second Org", key: "hop_defaultworkspace", default: true },
  ] }));
  process.env.FAKE_HOPLITE_ORGS = "1";
  try {
    expect(await hopliteStatus({ fresh: true })).toMatchObject({ loggedIn: true, org: "Second Org" });
    expect(runs().filter((x) => x.args[0] === "auth").pop().args).toEqual(["auth", "status", "--org-id", "org_bbb"]);
    expect(await hopliteKey()).toBe("hop_defaultworkspace");
    /* the Bridge window names the workspace in use, even with one account */
    const { bridgeInfo } = await import("../bridge/bridge.mjs");
    expect(bridgeInfo().subscriptions.find((p) => p.id === "hoplite").account).toBe("Second Org");
  } finally {
    delete process.env.FAKE_HOPLITE_ORGS;
    fs.writeFileSync(file, before);
  }
});

it("archives the thread a stopped reply had opened", async () => {
  process.env.FAKE_HOPLITE_FAIL = "hang";
  try {
    const before = runs().length;
    const stop = new AbortController();
    const reply = fetch(`${base}/v1/chat/completions`, { method: "POST", headers: H, signal: stop.signal, body: JSON.stringify({ model: "hoplite/default", stream: false, messages: [{ role: "user", content: "Stop me" }] }) }).catch(() => {});
    await expect.poll(() => runs().slice(before).some((x) => /Stop me/.test(x.input)), { timeout: 5000 }).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    stop.abort();
    await reply;
    const id = `thr_${runs().length + 1}`;
    await expect.poll(() => patched.some(([t, v]) => t === id && v === true), { timeout: 3000 }).toBe(true);
  } finally {
    delete process.env.FAKE_HOPLITE_FAIL;
  }
});
