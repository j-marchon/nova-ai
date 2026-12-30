import { afterEach, describe, expect, it, vi } from "vitest";
import { INSTRUCT_TEMPLATES, canThink, renderInstruct } from "../src/lib/instruct.js";
import { _resetLocalServers, fetchLocalServer, localName, templateForModel, templateFromChat } from "../src/lib/localServer.js";
import { completeJson, completeText, fetchProviderModels, sentSampler, streamChat, textTemplateOf, thinkingControl, thinkingFor } from "../src/lib/api.js";
import { buildApiMessages, historyBudget, memoryRoom, withPromptRoom } from "../src/lib/prompt.js";
import { estTokens, msgTokens } from "../src/lib/window.js";
import { emptyData } from "../src/lib/data.js";
import { samplerPreset, styleTuning, withThinking, withTuning } from "../src/lib/styles.js";
import { DEFAULT_PRESET_ID, NOTES_TOKENS } from "../src/lib/defaultPreset.js";
import { stageLine } from "../src/pages/chat/StreamingBubble.jsx";
import { activityModelLabel, clearActivity } from "../src/lib/activity.js";

const gemma4 = INSTRUCT_TEMPLATES.find((t) => t.name === "Gemma 4");
const kcpp = (extra = {}) => ({ ...structuredClone(emptyData.settings), providers: [{ id: "k", preset: "custom", name: "KoboldCpp", base: "http://192.168.1.73:5001/v1", protocol: "text", local: true, model: "" }], activeProvider: "k", ...extra });

/* a fake KoboldCpp: its info endpoints, and a stream for /v1/completions */
function fakeKobold({ jinja, story = {}, ctx = 8192, model = "koboldcpp/RPBizkit-Gemma4-v2-26B-A4B.i1-IQ3_M", frames = [], count = () => 12 } = {}) {
  const calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    const u = String(url);
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    if (u.endsWith("/v1/models")) return json({ data: [{ id: model }] });
    if (u.endsWith("/api/extra/version")) return json({ result: "KoboldCpp", version: "1.126.2", jinja });
    if (u.endsWith("/api/extra/true_max_context_length")) return json({ value: ctx });
    if (u.endsWith("/api/extra/preloadstory")) return json(story);
    if (u.endsWith("/api/extra/perf")) return json({ last_input_count: 10, last_token_count: 2, last_process_speed: 160, last_eval_speed: 14.5 });
    if (u.endsWith("/api/extra/tokencount")) return json({ value: count(JSON.parse(init.body).prompt) });
    if (/\/v1\/(chat\/)?completions$/.test(u)) return new Response(frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join(""), { status: 200 });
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
    expect(templateForModel("G4-MeroMero-26B-A4B-it-uncensored-heretic")).toBe("Gemma 4");
    expect(templateForModel("GLM-4.5-Air")).toBe("GLM-4");
    expect(templateForModel("Magistral-Small-2509")).toBe("Mistral V7");
    expect(templateForModel("Hermes-3-Llama-3.1-8B")).toBe("ChatML");
  });

  /* a llama.cpp server: its /props, and a stream for /v1/completions */
  const llamaCpp = (props = {}) => {
    const sent = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      const u = String(url);
      if (u.endsWith("/v1/models")) return Response.json({ data: [{ id: "Llama-3-tune" }] });
      if (u.endsWith("/props")) return Response.json({ default_generation_settings: { n_ctx: 8192 }, ...props });
      if (u.endsWith("/v1/completions")) { sent.push(JSON.parse(init.body)); return new Response(`data: ${JSON.stringify({ choices: [{ text: "ok" }] })}\n\n`, { status: 200 }); }
      return new Response("", { status: 404 });
    }));
    return sent;
  };

  it("trusts the model's own chat template over its name, and a template picked by hand over both", async () => {
    llamaCpp({ chat_template: "{% if enable_thinking %}<|im_start|>" });
    const p = kcpp().providers[0];
    await fetchLocalServer(p.base);
    expect(textTemplateOf(p).name).toBe("Qwen");
    expect(textTemplateOf({ ...p, instructAuto: false, instruct: gemma4 }).name).toBe("Gemma 4");
    expect(["<|turn>", "<start_of_turn>", "<|start_header_id|>", "[SYSTEM_PROMPT]", "<|im_start|>", "[gMASK]<sop>", "{{ messages }}"].map(templateFromChat))
      .toEqual(["Gemma 4", "Gemma", "Llama 3", "Mistral V7", "ChatML", "GLM-4", null]);
  });

  it("sends llama.cpp a repetition penalty it reads, and no DRY window of 0", async () => {
    const sent = llamaCpp();
    const s = kcpp();
    await fetchLocalServer(s.providers[0].base);
    await streamChat({ settings: s, messages: [{ role: "user", content: "Hi" }], onToken: () => {} });
    expect(sent[0].repetition_penalty).toBe(sent[0].rep_pen);
    expect(sent[0]).not.toHaveProperty("dry_penalty_last_n");
  });

  it("follows the settings the server gives, in every built-in style, with nothing of Nova's own added", async () => {
    const calls = fakeKobold({ story: { savedsettings: { temperature: 0.9, top_k: 64, top_p: 0.95, min_p: 0.05, rep_pen: 1, dry_multiplier: 0, max_length: 512 } } });
    for (const stylePreset of ["neutral", "custom"]) {
      const s = kcpp({ stylePreset });
      await fetchLocalServer(s.providers[0].base);
      await streamChat({ settings: s, messages: [{ role: "user", content: "Hi" }], onToken: () => {} }).catch(() => {});
      expect(calls.findLast((c) => c.url.endsWith("/v1/completions")).body)
        .toMatchObject({ temperature: 0.9, top_k: 64, top_p: 0.95, min_p: 0.05, rep_pen: 1, dry_multiplier: 0 });
    }
  });

  it("leaves a sampler you set, or one your prompt came with, alone", async () => {
    fakeKobold({ story: { savedsettings: { temperature: 0.9, top_k: 64, rep_pen: 1 } } });
    const s = kcpp();
    await fetchLocalServer(s.providers[0].base);
    const imported = { ...s, stylePreset: "custom", customStyleId: "i", customStyles: [{ id: "i", name: "I", text: "x", sampler: { temperature: 0.7, repetition_penalty: 1.1 } }] };
    expect(sentSampler(imported).sent).toMatchObject({ temperature: 0.7, rep_pen: 1.1 });
    expect(sentSampler(imported).sent.top_k).toBeUndefined();
    const written = { ...imported, customStyles: [{ id: "i", name: "I", text: "x", temperature: 0.6 }] };
    expect(sentSampler(written).sent).toMatchObject({ temperature: 0.6, top_k: 64 });
    const preset = samplerPreset(s);
    const on = withTuning(s, preset.id, { ...styleTuning(s, preset), on: true });
    expect(sentSampler(on).sent).toMatchObject({ temperature: 0.9, top_k: 64, rep_pen: 1 });
    expect(sentSampler(withTuning(s, preset.id, { on: true, temperature: 0.5, top_k: 20 })).sent).toMatchObject({ temperature: 0.5, top_k: 20 });
  });

  it("reads llama.cpp's own settings, and falls back to Nova's where a server gives none", async () => {
    llamaCpp({ default_generation_settings: { n_ctx: 8192, params: { temperature: 0.800000011920929, top_k: 40, min_p: 0.05000000074505806, repeat_penalty: 1, max_tokens: -1 } } });
    const s = kcpp();
    await fetchLocalServer(s.providers[0].base);
    expect(sentSampler(s).sent).toMatchObject({ temperature: 0.8, top_k: 40, min_p: 0.05, rep_pen: 1, max_tokens: 1000 });
    expect(sentSampler(s).sent.dry_multiplier).toBeUndefined();
    _resetLocalServers();
    fakeKobold();
    await fetchLocalServer(s.providers[0].base);
    expect(sentSampler(s).sent).toMatchObject({ temperature: 1, min_p: 0.05, rep_pen: 1.05, dry_multiplier: 0.8 });
  });

  it("does not send a chat the server has no room for", async () => {
    const calls = fakeKobold({ ctx: 130 });
    const s = kcpp();
    await fetchLocalServer(s.providers[0].base);
    await expect(streamChat({ settings: s, messages: [{ role: "user", content: "Hi" }], onToken: () => {} })).rejects.toThrow(/does not fit your server/);
    expect(calls.some((c) => c.url.endsWith("/v1/completions"))).toBe(false);
  });

  it("opens a reply with scene notes, kept out of the story, in place of the model's own thinking", async () => {
    const calls = fakeKobold({ frames: [{ choices: [{ text: "<think>\nWhere: the quay.\n</think>\nShe waves.", finish_reason: "stop" }] }] });
    const s = kcpp({ stylePreset: "custom", customStyleId: DEFAULT_PRESET_ID });
    const prompt = (set) => buildApiMessages({ character: { name: "Mara" }, username: "Ana", history: [{ id: "u", role: "user", content: "Hi" }], settings: set });
    await fetchLocalServer(s.providers[0].base);
    expect(thinkingFor(s)).toBe(true);
    expect(prompt(s).at(-1).content).toContain("Begin with private notes");
    expect(JSON.stringify(prompt(s))).not.toContain("<hover_tags>");
    expect(JSON.stringify(prompt(s))).toContain("<continuity>");
    expect(JSON.stringify(prompt(withThinking(s, false)))).not.toContain("private notes, which");
    let text = "", notes = "";
    await streamChat({ settings: s, messages: [{ role: "user", content: "Hi" }], onToken: (t) => { text += t; }, onReasoning: (t) => { notes += t; } });
    expect(text).toBe("She waves.");
    expect(notes).toContain("the quay");
    const on = calls.findLast((c) => c.url.endsWith("/v1/completions")).body;
    await streamChat({ settings: withThinking(s, false), messages: [{ role: "user", content: "Hi" }], onToken: () => {} });
    const off = calls.findLast((c) => c.url.endsWith("/v1/completions")).body;
    expect(on.prompt).toBe(off.prompt);
    expect(on.max_tokens - off.max_tokens).toBe(NOTES_TOKENS);
    /* another preset keeps the model's own switch, off until chosen */
    expect(thinkingFor(kcpp())).toBe(false);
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
    expect(windows[0]).toBeGreaterThan(3100);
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

describe("a hosted model", () => {
  it("is sent the settings OpenRouter lists for it, or Nova's own where it lists none", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url) => (String(url).endsWith("/models")
      ? Response.json({ data: [{ id: "g/listed", default_parameters: { temperature: 0.7, top_p: 0.95, top_k: 64, frequency_penalty: null } }, { id: "g/plain", default_parameters: {} }] })
      : new Response("", { status: 404 }))));
    const on = (model) => ({ ...structuredClone(emptyData.settings), stylePreset: "custom", providers: [{ id: "o", preset: "openrouter", key: "k", model }], activeProvider: "o" });
    await fetchProviderModels(on("g/listed").providers[0], { fresh: true });
    const { sent } = sentSampler(on("g/listed"));
    expect(sent).toMatchObject({ temperature: 0.7, top_p: 0.95, top_k: 64 });
    expect(sent).not.toHaveProperty("frequency_penalty");
    expect(sentSampler(on("g/plain")).sent).toMatchObject({ temperature: 1, min_p: 0.05, frequency_penalty: 0.3 });
  });
});

describe("the stage line in the reply bubble", () => {
  const t = 1_000_000;
  it("reads the prompt with the server's count and how long it should take", () => {
    expect(stageLine({ stage: "reading", promptTokens: 1226, ppSpeed: 163, at: t }, { now: t + 3200 })).toBe("Reading prompt · 1,226 tokens · 163 tok/s · 3 s of ~8");
  });
  it("counts only what the server has not kept", () => {
    const at = { stage: "reading", promptTokens: 12000, ppSpeed: 100, at: t };
    expect(stageLine({ ...at, readTokens: 300 }, { now: t })).toBe("Reading prompt · ~300 new tokens · 100 tok/s · 0 s of ~3");
    expect(stageLine({ ...at, readTokens: 1 }, { now: t })).toBe("Reading prompt · 12,000 tokens cached · 100 tok/s · 0 s");
  });
  it.each(["openai", "text"])("estimates the next turn from what the last one left on the server (%s)", async (protocol) => {
    const frame = protocol === "text" ? { choices: [{ text: "Fine." }] } : { choices: [{ delta: { content: "Fine." } }], timings: { prompt_n: 900, prompt_per_second: 150 } };
    fakeKobold({ frames: [frame], count: (p) => Math.ceil(p.length / 4) });
    const settings = kcpp();
    if (protocol === "text") await fetchLocalServer("http://192.168.1.73:5001/v1");
    settings.providers = settings.providers.map((p) => ({ ...p, protocol }));
    const ask = async (messages) => {
      let first = null;
      await streamChat({ settings, messages, onToken: () => {}, onStats: (x) => { first ??= x; } });
      await new Promise((r) => setTimeout(r, 0));
      return first;
    };
    const turn = [{ role: "system", content: "A long card. ".repeat(400) }, { role: "user", content: "Hello" }];
    const first = await ask(turn);
    expect([first.readTokens, first.ppSpeed]).toEqual([first.promptTokens, 0]);
    const second = await ask([...turn, { role: "assistant", content: "Fine." }, { role: "user", content: "And you?" }]);
    expect(second.readTokens).toBeLessThan(second.promptTokens / 20);
    expect(second.ppSpeed).toBeGreaterThan(0);
  });
  it("thinks and writes with tokens and speed", () => {
    expect(stageLine({ stage: "thinking", thinkTokens: 40, tokens: 0, tps: 14.2 })).toBe("Thinking · 40 tokens · 14 tok/s");
    expect(stageLine({ stage: "writing", thinkTokens: 0, tokens: 142, tps: 9.46 })).toBe("Writing · 142 tokens · 9.5 tok/s");
  });
  it("shows no numbers while sending, live progress while reading, and marks estimates", () => {
    expect(stageLine({ stage: "sending", promptTokens: 900, at: t })).toBe("Sending");
    expect(stageLine({ stage: "reading", promptTokens: 9000, readTokens: 8000, readDone: 2000, ppSpeed: 400, at: t }, { now: t + 5000 })).toBe("Reading prompt · 2,000 of 8,000 tokens · 400 tok/s · 5 s of ~20");
    expect(stageLine({ stage: "writing", tokens: 100, tps: 50, approx: true })).toBe("Writing · ~100 tokens · ~50 tok/s");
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
    expect(await stagesOf(["Hi. ", "<", "side", " name=\"Liss\">", "Yo.", "</", "side", ">"])).toEqual(["sending", "reading", "writing"]);
  });
  it("keeps reading through PolyStrata's empty first frame, and counts what it reports", async () => {
    const progress = (processed) => ({ choices: [{ delta: {} }], prompt_progress: { total: 900, cache: 100, processed, time_ms: 1000 } });
    const frames = [{ choices: [{ delta: { role: "assistant", content: "" } }] }, progress(500), progress(900), { choices: [{ delta: { content: "Hi." } }] }];
    let sent = null, res = null;
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      const path = new URL(url).pathname;
      if (path === "/v1/chat/completions") { sent = JSON.parse(init.body); return new Response(frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("")); }
      const replies = { "/health": { service: "strata" }, "/v1/models": { data: [{ id: "orion" }] } };
      return path === "/" ? new Response("<title>PolyStrata</title>") : replies[path] ? Response.json(replies[path]) : new Response("", { status: 404 });
    }));
    const settings = { ...kcpp(), providers: [{ ...kcpp().providers[0], name: "PolyStrata", base: "http://192.168.1.73:8080/v1", protocol: "openai" }] };
    await fetchLocalServer(settings.providers[0].base);
    let t = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => (t += 300));
    const seen = [];
    try { res = await streamChat({ settings, messages: [{ role: "user", content: "Hi" }], onToken: () => {}, onStats: (s) => seen.push([s.stage, s.readDone]) }); } finally { clock.mockRestore(); }
    expect(sent.return_progress).toBe(true);
    /* the empty frame is not a response: both clocks stop at "Hi." (each look at the clock is 300) */
    expect(res.ttft - res.ttfb).toBeLessThanOrEqual(300);
    expect(seen).toContainEqual(["reading", 400]);
    expect(seen.findIndex(([stage]) => stage === "writing")).toBeGreaterThan(seen.findIndex(([, done]) => done === 800));
  });
  it("says thinking for a thought, then writing", async () => {
    expect(await stagesOf(["<", "think", ">", "Hmm, let me see. ", "She waits.", "</", "think", ">", "Hi."])).toEqual(["sending", "reading", "thinking", "writing"]);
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

describe("a local server says what it is", () => {
  const over = (protocol) => { const s = kcpp(); s.providers = [{ ...s.providers[0], protocol }]; return s; };
  it("KoboldCpp without --jinja has no thinking switch in chat completions, only in text completions", async () => {
    fakeKobold({ jinja: false });
    await fetchLocalServer("http://192.168.1.73:5001/v1", "", { fresh: true });
    expect(thinkingControl(over("openai"))).toMatchObject({ levels: [], fixed: expect.stringContaining("--jinja") });
    expect(thinkingControl(over("text")).fixed).toBeFalsy();
    fakeKobold({ jinja: true });
    await fetchLocalServer("http://192.168.1.73:5001/v1", "", { fresh: true });
    expect(thinkingControl(over("openai")).fixed).toBeFalsy();
  });
  it("started without its picture reader, gets the picture's name and not the picture", async () => {
    const calls = fakeKobold({ frames: [{ choices: [{ delta: { content: "Fine." } }] }] });
    await fetchLocalServer("http://192.168.1.73:5001/v1", "", { fresh: true });
    await streamChat({ settings: over("openai"), messages: [{ role: "user", content: "Look", images: [{ name: "cat.png", dataUrl: "data:image/png;base64,AAAA" }] }], onToken: () => {} });
    const sent = JSON.stringify(calls.find((c) => c.url.endsWith("/v1/chat/completions")).body.messages);
    expect(sent).toContain("[Attached image: cat.png]");
    expect(sent).not.toContain("base64");
  });
  it("is named by its program, not by the entry's first name", async () => {
    expect(localName({ name: "KoboldCpp", base: "http://localhost:1234/v1" })).toBe("LM Studio");
    expect(localName({ name: "Attic PC", base: "http://localhost:1234/v1" })).toBe("Attic PC");
    expect(localName({ name: "KoboldCpp", base: "http://localhost:9999/v1" })).toBe("Local server");
    fakeKobold();
    await fetchLocalServer("http://localhost:9999/v1", "", { fresh: true });
    expect(localName({ name: "LM Studio", base: "http://localhost:9999/v1" })).toBe("KoboldCpp");
  });
});
