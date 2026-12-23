import { afterEach, describe, expect, it, vi } from "vitest";
import { INSTRUCT_TEMPLATES, canThink, renderInstruct } from "../src/lib/instruct.js";
import { _resetLocalServers, fetchLocalServer, templateForModel } from "../src/lib/localServer.js";
import { completeJson, completeText, streamChat } from "../src/lib/api.js";
import { buildApiMessages, historyBudget, memoryRoom, withPromptRoom } from "../src/lib/prompt.js";
import { estTokens, msgTokens } from "../src/lib/window.js";
import { emptyData } from "../src/lib/data.js";
import { stageLine } from "../src/pages/chat/StreamingBubble.jsx";
import { activityModelLabel, clearActivity } from "../src/lib/activity.js";

const gemma4 = INSTRUCT_TEMPLATES.find((t) => t.name === "Gemma 4");
const kcpp = (extra = {}) => ({ ...structuredClone(emptyData.settings), providers: [{ id: "k", preset: "custom", name: "KoboldCpp", base: "http://192.168.1.73:5001/v1", protocol: "text", local: true, model: "" }], activeProvider: "k", ...extra });

/* a fake KoboldCpp: its info endpoints, and a stream for /v1/completions */
function fakeKobold({ ctx = 8192, model = "koboldcpp/RPBizkit-Gemma4-v2-26B-A4B.i1-IQ3_M", frames = [] } = {}) {
  const calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    const u = String(url);
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    if (u.endsWith("/v1/models")) return json({ data: [{ id: model }] });
    if (u.endsWith("/api/extra/version")) return json({ result: "KoboldCpp", version: "1.126.2" });
    if (u.endsWith("/api/extra/true_max_context_length")) return json({ value: ctx });
    if (u.endsWith("/api/extra/perf")) return json({ last_input_count: 10, last_token_count: 2, last_process_speed: 160, last_eval_speed: 14.5 });
    if (u.endsWith("/api/extra/tokencount")) return json({ value: 12 });
    if (u.endsWith("/v1/completions")) return new Response(frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join(""), { status: 200 });
    return new Response("", { status: 404 });
  }));
  return calls;
}

afterEach(() => { vi.unstubAllGlobals(); _resetLocalServers(); clearActivity(); });

describe("Gemma 4's thinking switch", () => {
  it("closes the thought before the reply when thinking is off", () => {
    expect(renderInstruct([{ role: "user", content: "Yo" }], gemma4).prompt.endsWith("<|turn>model\n<|channel>thought\n<channel|>")).toBe(true);
  });
  it("opens it when on, and says the reply starts inside it", () => {
    const r = renderInstruct([{ role: "user", content: "Yo" }], gemma4, {}, { thinking: true });
    expect(r.prompt.endsWith("<|turn>model\n<|think|><|channel>thought")).toBe(true);
    expect(r.inThought).toBe(true);
  });
  it("continues a reply behind the empty thought it was started with", () => {
    const begun = (thinking) => renderInstruct([{ role: "user", content: "Yo" }, { role: "assistant", content: "She" }], gemma4, {}, { thinking });
    expect(begun(false).prompt.endsWith("<|turn>model\n<|channel>thought\n<channel|>She")).toBe(true);
    expect(begun(true)).toMatchObject({ prompt: begun(false).prompt, inThought: false });
  });
  it("Gemma 4 and Qwen have one, plain ChatML and Muse do not", () => {
    const by = (n) => INSTRUCT_TEMPLATES.find((t) => t.name === n);
    expect(canThink(gemma4)).toBe(true);
    expect(canThink(by("Qwen"))).toBe(true);
    expect(canThink(by("ChatML"))).toBe(false);
    expect(canThink(by("Muse"))).toBe(false);
  });
  it("Qwen closes an empty thought when thinking is off, as its template does", () => {
    const qwen = INSTRUCT_TEMPLATES.find((t) => t.name === "Qwen");
    expect(renderInstruct([{ role: "user", content: "Yo" }], qwen).prompt.endsWith("<|im_start|>assistant\n<think>\n\n</think>\n\n")).toBe(true);
    expect(renderInstruct([{ role: "user", content: "Yo" }], qwen, {}, { thinking: true }).inThought).toBe(true);
  });
  it("Muse addresses the reply to the user and stops at the end of the turn", () => {
    const muse = INSTRUCT_TEMPLATES.find((t) => t.name === "Muse");
    const r = renderInstruct([{ role: "system", content: "Be Mara." }, { role: "user", content: "Yo" }, { role: "assistant", content: "Hey." }, { role: "user", content: "Drink?" }], muse);
    expect(r.prompt).toBe("<|start|>system<|message|>Be Mara.<|eot|><|start|>user<|message|>Yo<|eot|><|start|>assistant to=user<|message|>Hey.<|eot|><|start|>user<|message|>Drink?<|eot|><|start|>assistant to=user<|message|>");
    expect(r.stop).toContain("<|eot|>");
  });
  it("names pictures, since a text prompt cannot carry them", () => {
    expect(renderInstruct([{ role: "user", content: "Look", images: [{ name: "cat.png", url: "data:" }] }], gemma4).prompt).toContain("Look\n[Attached image: cat.png]");
  });
});

describe("a local server", () => {
  it("is read like SillyTavern reads KoboldCpp, and its model picks the format", async () => {
    fakeKobold();
    const info = await fetchLocalServer("http://192.168.1.73:5001/v1");
    expect(info).toMatchObject({ online: true, kind: "koboldcpp", server: "KoboldCpp 1.126.2", model: "RPBizkit-Gemma4-v2-26B-A4B.i1-IQ3_M", ctx: 8192 });
    expect(templateForModel(info.model)).toBe("Gemma 4");
    expect(templateForModel("L3-8B-Stheno-v3.2")).toBe("Llama 3");
    expect(templateForModel("Muse-Glimmer-1.5-30B-Uncensored.i1-IQ3_M")).toBe("Muse");
    expect(templateForModel("Qwen3.6-Fallen-Fabulist-35B-A3B-heretic.i1-Q2_K")).toBe("Qwen");
    expect(templateForModel("Qwen2.5-32B-Instruct")).toBe("ChatML");
  });

  it("holds the history window under its context, less the reply and the card", async () => {
    fakeKobold({ ctx: 8192 });
    const s = kcpp({ historyTokens: 20000 });
    expect(historyBudget(s)).toBe(20000);
    await fetchLocalServer(s.providers[0].base);
    expect(historyBudget(s)).toBeLessThanOrEqual(8192 - 2000);
    expect(historyBudget({ ...s, historyTokens: 3000 })).toBe(3000);
    /* automatic: a little below the most it could take, for messages waiting for their summary */
    expect(historyBudget({ ...s, historyTokens: 0 })).toBe(Math.floor(historyBudget(s) * 0.9));
  });

  it("fits the window round each chat's own card, so card, memory, chat and a reply stay inside the context", async () => {
    fakeKobold({ ctx: 8192 });
    const s = kcpp({ historyTokens: 0, memoryOn: true, ragOn: true });
    await fetchLocalServer(s.providers[0].base);
    const words = (tokens) => "a word ".repeat(Math.ceil((tokens * 3.6) / 7));
    const history = Array.from({ length: 120 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "user" : "assistant", content: words(i % 2 ? 60 : 280) }));
    const windows = [200, 1500, 3000].map((size) => {
      const character = { name: "Mara", description: words(size) };
      const parts = { character, username: "Ana", vars: {} };
      /* a full memory, a quarter over its room: the most mergeMemory lets it grow */
      const memory = { summary: words(memoryRoom(withPromptRoom(s, parts)) * 1.25), lastId: "m113" };
      const mine = withPromptRoom(s, { ...parts, memory });
      const budget = historyBudget(mine);
      expect(historyBudget(withPromptRoom(s, parts))).toBeGreaterThan(budget);
      const sent = buildApiMessages({ character, username: "Ana", history: history.slice(0, 118), settings: mine, memory });
      expect(sent.reduce((n, m) => n + msgTokens(m), 0) + 800).toBeLessThanOrEqual(8192);
      expect(sent[0].content).toContain(character.description.trim());
      return budget;
    });
    expect(windows[0]).toBeGreaterThan(3200);
    expect(windows[0]).toBeGreaterThan(windows[1]);
    expect(windows[1]).toBeGreaterThan(windows[2]);
    expect(estTokens(words(200))).toBeGreaterThan(190);
  });

  it("asks a chat endpoint for no more reply than the prompt left room for", async () => {
    const calls = fakeKobold({ ctx: 4096 });
    const s = kcpp({ historyTokens: 0 });
    s.providers = s.providers.map((p) => ({ ...p, protocol: "chat" }));
    await fetchLocalServer(s.providers[0].base);
    await streamChat({ settings: s, messages: [{ role: "system", content: "x".repeat(3.6 * 3600) }, { role: "user", content: "Hi" }], onToken: () => {} }).catch(() => {});
    const sent = calls.find((c) => c.url.endsWith("/chat/completions")).body;
    expect(sent.max_tokens).toBeLessThanOrEqual(4096 - 3600);
    expect(sent.max_tokens).toBeGreaterThanOrEqual(128);
  });

  it("writes helpers (summaries, trackers) with the template, its samplers and no thinking", async () => {
    const calls = fakeKobold({ frames: [{ choices: [{ text: "A short note." }] }, { choices: [{ text: "", finish_reason: "stop" }] }] });
    await fetchLocalServer("http://192.168.1.73:5001/v1");
    const res = await completeText({ settings: kcpp(), system: "Summarise.", user: "Text", maxTokens: 300 });
    expect(res.text).toBe("A short note.");
    const gen = calls.find((c) => c.url.endsWith("/v1/completions")).body;
    expect(gen.prompt).toBe("<|turn>system\nSummarise.<turn|>\n<|turn>user\nText<turn|>\n<|turn>model\n<|channel>thought\n<channel|>");
    expect(gen).toMatchObject({ max_tokens: 300, temperature: 0.3, top_k: 0, sampler_order: [6, 0, 1, 3, 4, 2, 5] });
    expect(calls.some((c) => c.url.endsWith("/chat/completions"))).toBe(false);
  });

  it("sends no repetition penalties with a structured (JSON) request or a note, and keeps them for prose", async () => {
    const calls = fakeKobold({ frames: [{ choices: [{ text: '{"name":"Marta"}', finish_reason: "stop" }] }] });
    await completeText({ settings: kcpp(), system: "Reply with ONE JSON object.", user: "u" });
    await completeJson({ settings: kcpp(), system: "Write a card.", user: "u" });
    await completeText({ settings: kcpp(), system: "Summarise.", user: "u" });
    await completeText({ settings: kcpp(), system: "Go on with the story.", user: "u", temperature: 0.9 });
    const sent = calls.filter((c) => c.url.endsWith("/v1/completions")).map((c) => [c.body.dry_multiplier, c.body.rep_pen]);
    expect(sent).toEqual([[0, 1], [0, 1], [0, 1], [0.8, 1.05]]);
  });
});

describe("the stage line in the reply bubble", () => {
  const t = 1_000_000;
  it("reads the prompt with the server's count and how long it should take", () => {
    expect(stageLine({ stage: "prompt", promptTokens: 1226, ppSpeed: 163, at: t }, { now: t + 3200 })).toBe("Reading prompt · 1,226 tokens · 3 s of ~8");
  });
  it("thinks and writes with tokens and speed", () => {
    expect(stageLine({ stage: "thinking", thinkTokens: 40, tokens: 0, tps: 14.2 })).toBe("Thinking · 40 tokens · 14 tok/s");
    expect(stageLine({ stage: "writing", thinkTokens: 0, tokens: 142, tps: 9.46 })).toBe("Writing · 142 tokens · 9.5 tok/s");
  });
  it("estimates an API's speed from the text", () => {
    expect(stageLine(null, { text: "x".repeat(360), since: t, now: t + 2000 })).toBe("Writing · ~100 tokens · ~50 tok/s");
  });
});

describe("the model's name on a local server", () => {
  it("names what is loaded where a job would say \"local\"", async () => {
    expect(activityModelLabel(kcpp(), "local")).toBe("Local model");
    fakeKobold();
    await fetchLocalServer("http://192.168.1.73:5001/v1");
    expect(activityModelLabel(kcpp(), "local")).toContain("RPBizkit-Gemma4");
  });
});

describe("the first request after opening the app", () => {
  it("asks what is loaded before writing the prompt, so a helper gets the model's own format", async () => {
    const calls = fakeKobold({ frames: [{ choices: [{ text: "Ok", finish_reason: "stop" }] }] });
    await completeText({ settings: kcpp(), system: "s", user: "u" });
    expect(calls.find((c) => c.url.endsWith("/v1/completions")).body.prompt).toMatch(/^<\|turn>system\ns/);
  });
});

describe("the live stage on a local server", () => {
  const stagesOf = async (pieces) => {
    fakeKobold({ frames: pieces.map((text) => ({ choices: [{ text }] })) });
    /* every frame far enough from the last to be reported */
    let t = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => (t += 300));
    const seen = [];
    try { await completeText({ settings: kcpp(), system: "s", user: "u", onStats: (s) => { if (s.stage !== "done" && seen.at(-1) !== s.stage) seen.push(s.stage); } }); } finally { clock.mockRestore(); }
    return seen;
  };
  it("stays on writing while a story tag arrives in pieces", async () => {
    expect(await stagesOf(["Hi. ", "<", "side", " name=\"Liss\">", "Yo.", "</", "side", ">"])).toEqual(["prompt", "writing"]);
  });
  it("says thinking for a thought, then writing", async () => {
    expect(await stagesOf(["<", "think", ">", "Hmm, let me see. ", "She waits.", "</", "think", ">", "Hi."])).toEqual(["prompt", "thinking", "writing"]);
  });
});

describe("the reply's length on a local server", () => {
  it("gets what the context has left by the server's count, not a guess", async () => {
    const calls = fakeKobold({ ctx: 8192, frames: [{ choices: [{ text: "Ok", finish_reason: "stop" }] }] });
    await fetchLocalServer("http://192.168.1.73:5001/v1");
    /* a long prompt the character guess would put near the whole context */
    await completeText({ settings: kcpp(), system: "x".repeat(23000), user: "Go", maxTokens: 1200 });
    expect(calls.find((c) => c.url.endsWith("/v1/completions")).body.max_tokens).toBe(1200);
  });
});
