// @vitest-environment jsdom
/* A local server does one request at a time (replyJob.js makeRoom, readNext):
   notes step aside for a reply, or are waited for when it needs them, and the
   next prompt is read ahead while you read the reply. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyData } from "../src/lib/data.js";
import { activity, cancelWhere, clearActivity } from "../src/lib/activity.js";
import { _resetLocalServers } from "../src/lib/localServer.js";
import { startReply, waitForReply } from "../src/pages/chat/replyJob.js";

let data, sent, aborted;
const getData = () => data;
const update = (patch) => { data = typeof patch === "function" ? patch(data) : { ...data, ...patch }; };
const chat = () => data.chats[0];
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 4)); };
const kindOf = (b) => (b.max_tokens === 1 ? "warm" : /You keep the long-term memory/.test(b.prompt) ? "memory" : /You keep the tracker/.test(b.prompt) ? "scene" : "reply");
const last = (kind) => sent.filter((r) => r.kind === kind).at(-1);
/* a reply opens with its scene notes: on by default for a local model */
const finish = async (request, text) => { request.finish(request.kind === "reply" ? `<think>\nWhere: the quay.\n</think>\n${text}` : text); await settle(); };
const say = async (text) => {
  update((d) => ({ ...d, chats: [{ ...chat(), messages: [...chat().messages, { id: `u${chat().messages.length}`, role: "user", content: text }] }] }));
  void startReply({ getData, update, chatId: "c" });
  await settle();
};
const long = (n, words = 60) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "user" : "assistant", content: `Part ${i}. ${"the lamp swings over the quay ".repeat(words / 6)}` }));

beforeEach(() => {
  sent = []; aborted = [];
  vi.stubGlobal("requestAnimationFrame", (fn) => setTimeout(fn, 0)); vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    const u = String(url), json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    if (u.endsWith("/v1/models")) return json({ data: [{ id: "koboldcpp/RPBizkit-Gemma4-v2-26B-A4B" }] });
    if (u.endsWith("/api/extra/version")) return json({ result: "KoboldCpp", version: "1.127" });
    if (u.endsWith("/api/extra/true_max_context_length")) return json({ value: 8192 });
    if (u.endsWith("/api/extra/abort")) { aborted.push(JSON.parse(init.body).genkey); return json({}); }
    if (!u.endsWith("/v1/completions")) return new Response("", { status: 404 });
    const body = JSON.parse(init.body);
    return new Response(new ReadableStream({ start(c) {
      init.signal?.addEventListener("abort", () => c.error(new DOMException("Stopped", "AbortError")), { once: true });
      sent.push({ ...body, kind: kindOf(body), finish: (text) => {
        c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ text, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`));
        c.close();
      } });
    } }));
  }));
  data = structuredClone(emptyData); data.username = "Ana";
  data.settings.providers = [{ id: "k", preset: "custom", name: "KoboldCpp", base: "http://127.0.0.1:5001/v1", protocol: "text", local: true, model: "" }];
  data.settings.activeProvider = "k";
  data.settings.sceneEvery = 0;
  data.characters = [{ id: "m", name: "Mira", description: "A smuggler." }];
  data.chats = [{ id: "c", kind: "character", characterId: "m", messages: [{ id: "g", role: "assistant", content: "Rain on the quay." }] }];
});
afterEach(async () => {
  cancelWhere(() => true); await waitForReply("c"); clearActivity(); _resetLocalServers(); vi.unstubAllGlobals();
});

it("reads the next prompt ahead: the next one begins with exactly that", async () => {
  await say("I wave.");
  await finish(last("reply"), "Mira waves back.");
  const warm = last("warm");
  expect(warm.prompt).toContain("Mira waves back.");
  expect(warm.prompt).not.toContain("nova-next-message");
  await finish(warm, "x");
  expect(chat().messages.at(-1).content).toBe("Mira waves back.");

  await say("I climb down to the boat.");
  expect(sent.filter((r) => r.kind === "reply")).toHaveLength(2);
  /* Gemma 4's thought mark ends it: without one in the prompt KoboldCpp adds its own at the start, and nothing matches */
  expect(warm.prompt.endsWith("<|channel>")).toBe(true);
  const ahead = warm.prompt.slice(0, -"<|channel>".length);
  expect(last("reply").prompt.startsWith(ahead)).toBe(true);
  expect(last("reply").prompt.slice(ahead.length)).toContain("I climb down to the boat.");
});

it("stops a note being written when a reply is asked for, by the note's own key", async () => {
  data.settings.sceneEvery = 1;
  await say("I wave.");
  await finish(last("reply"), "Mira waves back.");
  const note = last("scene");
  expect(note.genkey).toBeTruthy();
  await say("I call out.");
  expect(aborted).toEqual([note.genkey]);
  expect(sent.at(-1).kind).toBe("reply");
  expect(chat().scene?.text).toBeUndefined();
});

it("waits for a summary the reply would lose part of the story without", async () => {
  data.chats[0].messages = long(80);
  await say("I wave.");
  await finish(last("reply"), "Mira waves back.");
  const note = last("memory");
  await say("I call out.");
  expect(aborted).toEqual([]);
  expect(sent.at(-1)).toBe(note);
  expect(activity.get().find((j) => j.kind === "reply" && j.status === "running").stream.get().status).toBe("Updating memory");
  await finish(note, "[BEGINNING= They met.]\n[RECENT=\n- Ana lost the blue key.]");
  expect(sent.at(-1).kind).toBe("reply");
  expect(sent.at(-1).prompt).toContain("Ana lost the blue key.");
});

it("Stop while waiting for the summary sends nothing", async () => {
  data.chats[0].messages = long(80);
  await say("I wave.");
  await finish(last("reply"), "Mira waves back.");
  await say("I call out.");
  cancelWhere((j) => j.kind === "reply" && j.status === "running");
  await waitForReply("c");
  expect(sent.filter((r) => r.kind === "reply")).toHaveLength(1);
});
