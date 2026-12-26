import { afterEach, describe, expect, it, vi } from "vitest";
import { completeJson, completeText, streamChat, thinkingControl, thinkingFor } from "../src/lib/api.js";
import { emptyData } from "../src/lib/data.js";
import { newProvider } from "../src/lib/providers.js";
import { withThinking } from "../src/lib/styles.js";

const using = (preset, model, value, extra = {}) => {
  const p = newProvider(preset, { key: "k", model, ...extra });
  const s = { ...JSON.parse(JSON.stringify(emptyData.settings)), providers: [p], activeProvider: p.id };
  return value === undefined ? s : withThinking(s, value);
};
const body = async (settings) => {
  let sent;
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (init?.body) sent = JSON.parse(init.body);
    const frames = [{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }, { type: "content_block_delta", delta: { type: "text_delta", text: "ok" } }, { type: "message_stop" }];
    return new Response(new Blob([frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("")]).stream(), { status: 200 });
  }));
  await streamChat({ settings, messages: [{ role: "user", content: "hi" }], onToken: () => {} });
  return sent;
};
afterEach(() => vi.unstubAllGlobals());

describe("the thinking control follows the model", () => {
  it.each([
    ["groq", "llama-3.3", 0, true, true],
    ["groq", "openai/gpt-oss-120b", 3, false, false],
    ["groq", "deepseek-r1-distill", 0, false, true],
    ["google", "gemini-3-flash", 3, true, false],
    ["google", "gemini-2.5-pro", 3, false, false],
    ["google", "gemma-4-31b-it", 0, true, true],
    ["google", "gemini-3.8-flash", 3, false, false],
    ["google", "gemini-3.1-flash-lite", 3, true, false],
    ["google", "gemini-helium", 3, false, false],
    ["deepseek", "deepseek-v4", 0, true, false],
    ["nanogpt", "zai-org/glm-5.2", 3, true, false],
    ["nanogpt", "moonshotai/kimi-k3", 3, false, false],
    ["anthropic", "claude-haiku-5-5", 3, true, false],
    ["anthropic", "claude-opus-5-6", 3, false, false],
    ["anthropic", "claude-haiku-4-5", 0, true, true],
    ["openrouter", "someone/new-model", 0, true, false],
    ["nova-bridge", "claude/claude-opus-5-6", 3, false, false],
    ["nova-bridge", "antigravity/gemini-4-argon-high", 0, true, true],
  ])("%s %s", (preset, model, levels, off, fixed) => {
    const c = thinkingControl(using(preset, model));
    expect([c.levels.length, c.off, !!c.fixed]).toEqual([levels, off, fixed]);
  });

  it("keeps a saved choice the model can take, and gives the nearest otherwise", () => {
    expect(thinkingFor(using("google", "gemini-3-flash", "high"))).toBe("high");
    expect(thinkingFor(using("openrouter", "someone/new-model", "high"))).toBe(true);
    expect(thinkingFor(using("google", "gemini-2.5-pro", false))).toBe("low");
  });

  it("sends each service its own field", async () => {
    expect((await body(using("groq", "openai/gpt-oss-120b", "high"))).reasoning_effort).toBe("high");
    expect((await body(using("openrouter", "someone/new-model", true))).reasoning).toEqual({ enabled: true });
    expect(await body(using("anthropic", "claude-haiku-5-5", "medium"))).toMatchObject({ thinking: { type: "adaptive" }, output_config: { effort: "medium" } });
    expect((await body(using("anthropic", "claude-haiku-5-5", false))).thinking).toEqual({ type: "disabled" });
    expect((await body(using("anthropic", "claude-opus-5-6", false))).thinking.type).toBe("adaptive");
    const local = await body(using("custom", "gemma-4-e4b", true, { base: "http://localhost:1234/v1" }));
    expect(local.chat_template_kwargs).toEqual({ enable_thinking: true });
  });

  it("reads OpenRouter's own list", async () => {
    vi.resetModules();
    const row = (id, reasoning) => ({ id, name: id, architecture: { output_modalities: ["text"] }, pricing: {}, ...(reasoning ? { reasoning } : {}) });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [
      row("a/levels", { mandatory: true, supported_efforts: ["high", "medium", "low"] }), row("a/switch", { mandatory: false }), row("a/always", { mandatory: true }), row("a/none"),
    ] })));
    const api = await import("../src/lib/api.js");
    await api.loadCatalogue();
    const c = (m) => api.thinkingControl(using("openrouter", m));
    expect(c("a/levels")).toMatchObject({ levels: ["low", "medium", "high"], off: false });
    expect(c("a/switch")).toMatchObject({ levels: [], off: true, fixed: "" });
    expect(c("a/always").fixed).toMatch(/Always on/);
    expect(c("a/none").fixed).toMatch(/does not think/);
    expect((await body(using("openrouter", "someone/other", false))).reasoning).toEqual({ enabled: false });
  });
});

const maker = (host, model, value) => using("custom", model, value, { base: `https://${host}/v1` });
const jsonBody = async (settings, text = "{}") => {
  let sent;
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (init?.body) sent = JSON.parse(init.body);
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\n`, { status: 200 });
  }));
  await completeJson({ settings, system: "s", user: "u" });
  return sent;
};
const textBody = async (settings) => {
  let sent;
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    if (init?.body) sent = JSON.parse(init.body);
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  }));
  await completeText({ settings, system: "s", user: "u" });
  return sent;
};

describe("what each service accepts", () => {
  it("asks Gemini for the least thinking its version takes, and no sampler on the new ones", async () => {
    const google = async (model) => {
      let sent;
      vi.stubGlobal("fetch", vi.fn(async (url, init) => {
        sent = JSON.parse(init.body);
        return new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] } }] })}\n\n`, { status: 200 });
      }));
      await streamChat({ settings: using("google", model, false), messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "She" }], onToken: () => {} });
      return sent;
    };
    const level = (b) => b.generationConfig.thinkingConfig.thinkingLevel;
    const old = await google("gemini-3-flash");
    expect(level(old)).toBe("minimal");
    expect(old.generationConfig).toHaveProperty("temperature");
    for (const model of ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-helium"]) {
      const b = await google(model);
      expect([model, level(b)]).toEqual([model, "low"]);
      expect(b.generationConfig).not.toHaveProperty("temperature");
      expect(b.generationConfig.maxOutputTokens).toBeGreaterThan(old.generationConfig.maxOutputTokens);
      expect(b.contents.at(-1).role).toBe("user");
    }
    expect(level(await google("gemini-flash-latest"))).toBe("low");
  });

  it("gives OpenAI's reasoning models their own cap and no sampler", async () => {
    const s = using("openai", "gpt-5.6", "low");
    for (const b of [await body(s), await jsonBody(s), await textBody(s)]) {
      expect(b.max_completion_tokens).toBeGreaterThan(0);
      for (const k of ["max_tokens", "temperature", "top_p", "presence_penalty", "frequency_penalty"]) expect(b).not.toHaveProperty(k);
    }
    const relay = await body(maker("relay.example.com", "gpt-5.6", "low"));
    expect(relay).toHaveProperty("max_tokens");
    expect(relay).toHaveProperty("temperature");
  });

  it("switches DeepSeek, GLM and Kimi with their makers' own field", async () => {
    expect((await body(using("deepseek", "deepseek-v4", false))).thinking).toEqual({ type: "disabled" });
    expect((await body(using("deepseek", "deepseek-v4", true))).thinking).toEqual({ type: "enabled" });
    expect((await textBody(using("deepseek", "deepseek-v4", true))).thinking).toEqual({ type: "disabled" });
    expect((await jsonBody(maker("api.z.ai", "glm-5.2", false))).thinking).toEqual({ type: "enabled" });
    const k3 = await body(maker("api.moonshot.ai", "kimi-k3", false));
    expect(k3).toMatchObject({ reasoning_effort: "low" });
    expect(k3).not.toHaveProperty("temperature");
    expect(k3).not.toHaveProperty("thinking");
    expect((await body(using("nanogpt", "zai-org/glm-5.2", false))).reasoning).toEqual({ effort: "none" });
    /* the same model anywhere else is left alone */
    expect(await body(maker("relay.example.com", "deepseek-v4", false))).not.toHaveProperty("thinking");
  });

  it("turns a local model's thinking off in replies, cards and helpers alike", async () => {
    const s = using("custom", "qwen3.6", false, { base: "http://localhost:1234/v1" });
    for (const b of [await body(s), await jsonBody(s), await textBody(s)])
      expect(b).toMatchObject({ chat_template_kwargs: { enable_thinking: false }, reasoning_effort: "none" });
  });

  it("asks again with a little thinking when an OpenRouter model cannot stop, and remembers", async () => {
    const sent = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      const b = JSON.parse(init.body);
      sent.push(b);
      if (b.reasoning.enabled === false) return Response.json({ error: { code: 400, message: "Reasoning is mandatory for this endpoint and cannot be disabled." } }, { status: 400 });
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] })}\n\n`, { status: 200 });
    }));
    const ask = () => streamChat({ settings: using("openrouter", "lab/always-thinks", false), messages: [{ role: "user", content: "hi" }], onToken: () => {} });
    await ask();
    await ask();
    expect(sent.map((b) => b.reasoning)).toEqual([{ enabled: false }, { effort: "low" }, { effort: "low" }]);
    expect(sent[1].max_tokens).toBeGreaterThan(sent[0].max_tokens);
    expect(sent[2].max_tokens).toBe(sent[1].max_tokens);
  });
});
