import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChat, thinkingControl, thinkingFor } from "../src/lib/api.js";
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
