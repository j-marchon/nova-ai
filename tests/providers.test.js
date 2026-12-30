import { afterEach, describe, expect, it, vi } from "vitest";
import { activeModel, completeText, endpointFor, fetchProviderModels, hasKey, savedProviderModels, sentSampler, sourceOf, streamChat } from "../src/lib/api.js";
import { emptyData, normalizeData } from "../src/lib/data.js";
import { clearActivity, startActivity } from "../src/lib/activity.js";
import { BRIDGE_LOCAL, bridgeCandidates, bridgeUrl, isLoopbackBase, newProvider, presetForKey, presetForUrl, providersFromLegacy } from "../src/lib/providers.js";

const base = () => JSON.parse(JSON.stringify(emptyData.settings));
const withProvider = (p, extra = {}) => ({ ...base(), providers: [p], activeProvider: p.id, ...extra });

/* A fetch that records the request and answers with an SSE stream. */
function stubStream(frames) {
  const calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    calls.push({ url, init, body: init?.body ? JSON.parse(init.body) : null });
    const text = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("");
    return new Response(new Blob([text]).stream(), { status: 200 });
  }));
  return calls;
}

afterEach(() => { clearActivity(); vi.unstubAllGlobals(); });

describe("moving off the three fixed sources", () => {
  it("keeps an OpenRouter key, model and favourites", () => {
    const d = normalizeData({ settings: { apiKey: "sk-or-v1-abc", model: "x/y:free", favoriteModels: ["a/b"] } });
    expect(d.settings.providers).toHaveLength(2);
    expect(d.settings.providers[0]).toMatchObject({ id: "nova-bridge", name: "Subscriptions" });
    expect(d.settings.providers[1]).toMatchObject({ id: "openrouter", key: "sk-or-v1-abc", model: "x/y:free", favorites: ["a/b"] });
    expect(d.settings.activeProvider).toBe("openrouter");
    expect(d.settings.apiKey).toBeUndefined();
    expect(d.settings.favoriteModels).toBeUndefined();
  });

  it("keeps Google in use, with its own key and model", () => {
    const { providers, activeProvider } = providersFromLegacy({ apiKey: "sk-or-v1-a", source: "google", googleKey: "AIzaX", googleModel: "gemma-3" });
    expect(activeProvider).toBe("google");
    expect(providers.find((p) => p.id === "google")).toMatchObject({ key: "AIzaX", model: "gemma-3" });
  });

  it("turns a server address into a local custom provider holding the shared key", () => {
    const s = providersFromLegacy({ apiKey: "koboldpass", baseUrl: "http://192.168.1.5:5001/v1" });
    const server = s.providers.find((p) => p.preset === "custom");
    expect(s.activeProvider).toBe(server.id);
    expect(server).toMatchObject({ base: "http://192.168.1.5:5001/v1", key: "koboldpass", local: true });
    /* the key was the server's, not OpenRouter's */
    expect(s.providers.some((p) => p.preset === "openrouter")).toBe(false);
    expect(sourceOf({ ...base(), ...s })).toBe("local");
    expect(activeModel({ ...base(), ...s })).toBe("local");
  });

  it("starts a fresh install without a provider", async () => {
    vi.resetModules();
    const fresh = await vi.importActual("../src/lib/data.js");
    const s = fresh.normalizeData({}).settings;
    expect(s.providers.map((p) => p.preset)).toEqual(["nova-bridge"]);
    expect(hasKey(s)).toBe(false);
    expect(hasKey({ ...s, bridgeLan: "http://192.168.1.5:5005/v1" })).toBe(true);
  });

  it("has no key or model on a provider just added", () => {
    const s = base();
    expect(sourceOf(s)).toBe("openrouter");
    expect(activeModel(s)).toBe("");
    expect(hasKey(s)).toBe(false);
  });

  it("leaves already-migrated settings alone", () => {
    const g = newProvider("groq", { key: "gsk_1", model: "llama" });
    const d = normalizeData({ settings: { providers: [g], activeProvider: "groq" } });
    expect(d.settings.providers).toEqual([expect.objectContaining({ preset: "nova-bridge" }), expect.objectContaining({ id: "groq", key: "gsk_1", model: "llama" })]);
    expect(d.settings.activeProvider).toBe("groq");
  });

  it("always puts one Nova Bridge first, under its plain name", () => {
    const b = { ...newProvider("nova-bridge"), name: "Nova Bridge (Subscriptions)", key: "k" };
    const g = newProvider("groq");
    const d = normalizeData({ settings: { providers: [g, b], activeProvider: "groq" } });
    expect(d.settings.providers.map((p) => p.preset)).toEqual(["nova-bridge", "groq"]);
    expect(d.settings.providers[0]).toMatchObject({ name: "Subscriptions", key: "k" });
  });
});

describe("recognising keys and addresses", () => {
  it("names the service a key belongs to, longest prefix first", () => {
    expect(presetForKey("sk-or-v1-123")?.id).toBe("openrouter");
    expect(presetForKey("sk-ant-api03-x")?.id).toBe("anthropic");
    expect(presetForKey("gsk_abc")?.id).toBe("groq");
    expect(presetForKey("nvapi-abc")?.id).toBe("nvidia");
    expect(presetForKey("sk-plain")).toBeNull();
  });

  it("names the service an address belongs to", () => {
    expect(presetForUrl("https://openrouter.ai/api/v1")?.id).toBe("openrouter");
    expect(presetForUrl("https://example.com/v1")).toBeNull();
  });
});

describe("requests to other services", () => {
  it("sends a listed service a plain OpenAI request with none of OpenRouter's fields", async () => {
    const calls = stubStream([{ choices: [{ delta: { content: "Hi" } }] }, { choices: [{ delta: {}, finish_reason: "stop" }] }]);
    const s = withProvider(newProvider("groq", { key: "gsk_1", model: "llama-3.3" }), { sessionId: "c1" });
    let out = "";
    await streamChat({ settings: s, messages: [{ role: "system", content: "sys" }, { role: "user", content: "hey" }], onToken: (t) => { out += t; }, sessionId: "c1", activity: { kind: "Reply", owner: { chatId: "c1" } }, expectedTokens: 100 });
    expect(out).toBe("Hi");
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(calls[0].init.headers.Authorization).toBe("Bearer gsk_1");
    expect(calls[0].body.model).toBe("llama-3.3");
    for (const k of ["provider", "session_id", "models", "reasoning", "min_p", "top_k", "activity", "expectedTokens"]) expect(calls[0].body[k]).toBeUndefined();
    expect(calls[0].init.headers["X-Title"]).toBeUndefined();
  });

  it("sends the thinking switch to every model on OpenRouter", async () => {
    for (const model of ["z-ai/glm-4.7-flash", "z-ai/glm-5.3-flash", "xiaomi/mimo-v2.6", "meta-llama/llama-3.3-70b"]) {
      const calls = stubStream([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]);
      await streamChat({ settings: withProvider(newProvider("openrouter", { key: "sk-or-1", model })), messages: [{ role: "user", content: "hi" }], onToken: () => {} });
      expect(calls[0].body.reasoning).toEqual({ enabled: false });
    }
  });

  it("remembers thinking per model", async () => {
    const { thinkingOn, withThinking } = await import("../src/lib/styles.js");
    const on = (model, extra) => withProvider(newProvider("openrouter", { key: "sk-or-1", model }), extra);
    const glm = withThinking(on("z-ai/glm-4.7-flash", { thinking: true }), false);
    expect(thinkingOn(glm)).toBe(false);
    /* another model keeps the old app-wide switch until it is flipped */
    expect(thinkingOn({ ...glm, providers: [{ ...glm.providers[0], model: "qwen/qwen3" }] })).toBe(true);
  });

  it("refuses to send without a model rather than letting the service guess", async () => {
    const s = withProvider(newProvider("groq", { key: "gsk_1" }));
    await expect(streamChat({ settings: s, messages: [{ role: "user", content: "x" }], onToken: () => {} })).rejects.toThrow(/No model picked for Groq/);
  });

  it("speaks Anthropic's format to Anthropic-compatible providers", async () => {
    const calls = stubStream([
      { type: "message_start", message: { model: "claude-haiku-5-5", usage: { input_tokens: 12 } } },
      { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hmm" } },
      { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hello" } },
      { type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]);
    const s = withProvider(newProvider("anthropic", { key: "sk-ant-1", model: "claude-haiku-5-5" }), { thinking: true });
    let out = "";
    let thought = "";
    const res = await streamChat({
      settings: s,
      /* a chat that opens on the character's greeting */
      messages: [{ role: "system", content: "You are Mira." }, { role: "assistant", content: "Hello." }, { role: "user", content: "Hi" }],
      onToken: (t) => { out += t; },
      onReasoning: (t) => { thought += t; },
      activity: startActivity({ kind: "Reply" }),
    });
    expect(out).toBe("Hello");
    expect(thought).toBe("hmm");
    expect(res).toMatchObject({ finishReason: "length", servedBy: "claude-haiku-5-5", tokensIn: 12, tokensOut: 5, sawThinking: true });

    const { url, init, body } = calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.headers["x-api-key"]).toBe("sk-ant-1");
    expect(init.headers["anthropic-version"]).toBeTruthy();
    expect(init.headers.Authorization).toBeUndefined();
    /* the character's prompt is the same every turn: cached */
    expect(body.system).toEqual([{ type: "text", text: "You are Mira.", cache_control: { type: "ephemeral" } }]);
    expect(body).not.toHaveProperty("activity");
    expect(body.messages[0].role).toBe("user");
    expect(body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(body.thinking).toEqual({ type: "adaptive", display: "summarized" });
    /* the newest Claude models refuse sampling parameters */
    expect(body.temperature).toBeUndefined();
  });

  it("returns one-shot text from an Anthropic-compatible relay", async () => {
    const calls = stubStream([
      { type: "content_block_delta", delta: { type: "text_delta", text: "Notes." } },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
    ]);
    const relay = newProvider("custom", { name: "Relay", base: "https://relay.example.com/v1/", protocol: "anthropic", key: "r1", model: "some-model" });
    const res = await completeText({ settings: withProvider(relay), system: "s", user: "u", activity: { kind: "Notes" } });
    expect(res.text).toBe("Notes.");
    expect(calls[0].url).toBe("https://relay.example.com/v1/messages");
    expect(calls[0].init.headers.Authorization).toBe("Bearer r1");
    /* not a Claude id, so the sampler is sent as asked */
    expect(calls[0].body.temperature).toBe(0.3);
    expect(calls[0].body).not.toHaveProperty("activity");
  });

  it("names the service when it rejects the key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 })));
    const s = withProvider(newProvider("xai", { key: "xai-1", model: "grok" }));
    await expect(streamChat({ settings: s, messages: [{ role: "user", content: "x" }], onToken: () => {} })).rejects.toThrow(/xAI rejected the key/);
  });

  it("shows Nova Bridge's own words, not a guess from the status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: 401, message: "The Gemini app sign-in has expired. Sign in again." } }), { status: 401 })));
    const s = withProvider(newProvider("nova-bridge", { model: "gemini-web/4-hydrogen-high" }));
    await expect(streamChat({ settings: s, messages: [{ role: "user", content: "x" }], onToken: () => {} })).rejects.toThrow(/^The Gemini app sign-in has expired/);
  });

  it("asks Nova Bridge to put a chat reply first, and passes on what it waits on", async () => {
    const sse = (o) => `data: ${JSON.stringify(o)}\n\n`;
    const fetchMock = vi.fn(async () => new Response(
      sse({ choices: [{ delta: {} }], nova_status: "Waiting for a free Gemini slot" }) + sse({ choices: [{ delta: { content: "Hi" } }] }) + "data: [DONE]\n\n",
      { status: 200 },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const s = withProvider(newProvider("nova-bridge", { model: "gemini-web/4-hydrogen-high" }));
    const statuses = [];
    let text = "";
    await streamChat({ settings: s, messages: [{ role: "user", content: "x" }], onToken: (t) => { text += t; }, onStatus: (t) => statuses.push(t) });
    expect(statuses).toEqual(["Waiting for a free Gemini slot"]);
    expect(text).toBe("Hi");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).nova_priority).toBe("reply");
    /* an error after the stream opened keeps its own status and words */
    vi.stubGlobal("fetch", vi.fn(async () => new Response(sse({ choices: [{ delta: {} }], nova_status: "Waiting for Gemini" }) + sse({ error: { code: 422, message: "The Gemini app refused this reply twice." } }), { status: 200 })));
    await expect(streamChat({ settings: s, messages: [{ role: "user", content: "x" }], onToken: () => {} })).rejects.toMatchObject({ status: 422, message: "The Gemini app refused this reply twice." });
  });
});

describe("model lists", () => {
  it("lists a custom server's models after the ids typed in by hand, without prices it did not report", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "m-a" }, { id: "text-embedding-3" }, { id: "typed" }] }), { status: 200 })));
    const p = newProvider("custom", { base: "https://x.example.com/v1", models: ["typed"] });
    const list = await fetchProviderModels(p, { fresh: true });
    expect(list.map((m) => m.id)).toEqual(["m-a", "typed"]);
    expect(list.every((m) => m.pricing === null)).toBe(true);
  });

  it("reads OpenRouter-shaped prices and free models wherever they appear", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [
      { id: "a", pricing: { prompt: "0.000001", completion: "0.000002" } },
      { id: "b", pricing: { prompt: "0", completion: "0" } },
      { id: "c", pricing: { prompt: "-1", completion: "-1" } },
    ] }), { status: 200 })));
    const list = await fetchProviderModels(newProvider("nanogpt", { key: "sk-nano-1" }), { fresh: true });
    expect(list.find((m) => m.id === "a").pricing).toEqual({ prompt: 0.000001, completion: 0.000002 });
    expect(list.find((m) => m.id === "b").free).toBe(true);
    expect(list.find((m) => m.id === "c").pricing).toBeNull();
  });

  it("keeps the last list on the device for the next launch, never under another key", async () => {
    const store = new Map();
    vi.stubGlobal("localStorage", { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
    vi.stubGlobal("window", { dispatchEvent: () => true });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "m-a" }] }), { status: 200 })));
    const p = newProvider("custom", { base: "https://saved.example.com/v1", key: "sk-1" });
    expect(savedProviderModels(p)).toBeNull();
    await fetchProviderModels(p, { fresh: true });
    await Promise.resolve();
    const saved = savedProviderModels(p);
    expect(saved.map((m) => m.id)).toEqual(["m-a"]);
    expect(saved.syncedAt).toBeGreaterThan(0);
    expect([...store.values()].join()).not.toContain("sk-1");
    expect(savedProviderModels({ ...p, key: "sk-2" })).toBeNull();
  });

  it("reports an unreachable service by name", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(fetchProviderModels(newProvider("cerebras", { key: "csk-1" }), { fresh: true })).rejects.toThrow(/Could not reach Cerebras/);
  });

  it("points each listed service at its own address", () => {
    const ep = endpointFor(withProvider(newProvider("nvidia", { key: "nvapi-1", model: "m" })));
    expect(ep.base).toBe("https://integrate.api.nvidia.com/v1");
    expect(ep.src).toBe("nvidia");
  });
});

describe("fine tuning per model", () => {
  const on = (model) => ({ ...withProvider(newProvider("openrouter", { key: "k", model })), stylePreset: "neutral" });

  it("keeps separate values for each model", async () => {
    const { styleTuning, withTuning } = await import("../src/lib/styles.js");
    const neutral = { id: "neutral", temperature: 0.95, maxTokens: 700 };
    let glm = on("z-ai/glm-4.6");
    glm = withTuning(glm, "neutral", { ...styleTuning(glm, neutral), on: true, temperature: 0.6 });
    const kimi = { ...glm, providers: [{ ...glm.providers[0], model: "moonshotai/kimi-k2" }] };
    expect(styleTuning(glm, neutral)).toMatchObject({ on: true, temperature: 0.6 });
    expect(styleTuning(kimi, neutral)).toMatchObject({ on: false, temperature: 0.95 });
  });

  it("switching it on starts from what was being sent", async () => {
    const { samplerPreset, styleTuning, withTuning, DEFAULT_ADVANCED_SAMPLERS } = await import("../src/lib/styles.js");
    const local = withProvider({ id: "k", preset: "custom", base: "http://localhost:5001/v1", local: true, model: "local" });
    const imported = { stylePreset: "custom", customStyleId: "i", customStyles: [{ id: "i", name: "I", text: "x", sampler: { temperature: 0.8, top_p: 0.9 } }] };
    /* off, the light sampler leaves out what does nothing; on, it is spelled out */
    const nothing = { top_p: 1, min_p: 0, frequency_penalty: 0, presence_penalty: 0, repetition_penalty: 1, rep_pen: 1 };
    for (const base of [local, on("z-ai/glm-4.6"), withProvider(newProvider("openai", { key: "k", model: "m" }))]) {
      for (const style of [{ stylePreset: "neutral" }, { stylePreset: "custom", customStyleId: "a", customStyles: [{ id: "a", name: "A", text: "x" }] }, imported]) {
        const s = { ...base, ...style };
        const preset = samplerPreset(s);
        const off = sentSampler(s).sent;
        const after = sentSampler(withTuning(s, preset.id, { ...styleTuning(s, preset), on: true })).sent;
        for (const k of new Set([...Object.keys(off), ...Object.keys(after)])) {
          if (k === "repetition_penalty" && off.rep_pen) continue; // the same value under its other name
          expect([k, after[k] ?? nothing[k]]).toEqual([k, off[k] ?? nothing[k]]);
        }
      }
    }
    expect(sentSampler(local).sent).toMatchObject({ dry_multiplier: 0.8, dry_sequence_breakers: DEFAULT_ADVANCED_SAMPLERS.dry_sequence_breakers, rep_pen: 1.05, min_p: 0.05 });
    /* a prompt with its own sampler sends the same one everywhere */
    expect(sentSampler({ ...local, ...imported }).sent).toMatchObject({ temperature: 0.8, top_p: 0.9, rep_pen: 1 });
    expect(sentSampler({ ...local, ...imported }).sent.dry_multiplier).toBeUndefined();
  });

  it("moves the old single set under the model in use", () => {
    const s = on("z-ai/glm-4.6");
    const d = normalizeData({ settings: { ...s, styleTuning: { neutral: { on: true, temperature: 0.7 } } } });
    expect(d.settings.styleTuning).toBeUndefined();
    expect(d.settings.modelTuning["z-ai/glm-4.6"].neutral).toMatchObject({ on: true, temperature: 0.7 });
  });
});

describe("custom prompts", () => {
  it("preserves user-saved prompts even when their bundled original is removed", () => {
    const d = normalizeData({ settings: { ...base(), stylePreset: "custom", customStyleId: "evening-truth", customStyles: [{ id: "evening-truth", name: "Evening Truth", text: "old" }, { id: "imp-1", name: "Mine", text: "x" }] } });
    expect(d.settings.customStyles.map((x) => x.id)).toEqual(["evening-truth", "imp-1"]);
    expect(d.settings.customStyleId).toBe("evening-truth");
  });
});

describe("services that refuse web pages", () => {
  const nvidia = () => withProvider(newProvider("nvidia", { key: "nvapi-1", model: "nvidia/nemotron" }));

  it("sends NVIDIA through native HTTP in the app, and reads the buffered stream", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const calls = [];
    const text = [{ choices: [{ delta: { content: "Hel" } }] }, { choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] }]
    .map((f) => `data: ${JSON.stringify(f)}\n\n`).join("") + "data: [DONE]\n\n";
    vi.stubGlobal("window", { Capacitor: {
    isNativePlatform: () => true,
    Plugins: { CapacitorHttp: { request: async (o) => { calls.push(o); return { status: 200, headers: {}, data: text }; } } },
    } });
    let out = "";
    const r = await streamChat({ settings: nvidia(), messages: [{ role: "user", content: "hi" }], onToken: (t) => { out += t; } });
    expect(out).toBe("Hello");
    expect(r.finishReason).toBe("stop");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(calls[0]).toMatchObject({ url: "https://integrate.api.nvidia.com/v1/chat/completions", method: "POST", responseType: "text" });
    expect(calls[0].headers.Authorization).toBe("Bearer nvapi-1");
    expect(calls[0].data.model).toBe("nvidia/nemotron");
  });

  it("keeps other services on fetch in the app", async () => {
    const calls = stubStream([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]);
    const request = vi.fn();
    vi.stubGlobal("window", { Capacitor: { isNativePlatform: () => true, Plugins: { CapacitorHttp: { request } } } });
    await streamChat({ settings: withProvider(newProvider("groq", { key: "gsk_1", model: "m" })), messages: [{ role: "user", content: "hi" }], onToken: () => {} });
    expect(calls).toHaveLength(1);
    expect(request).not.toHaveBeenCalled();
  });
});

describe("Nova Bridge addresses", () => {
  it("fills out a typed address", () => {
    expect(bridgeUrl("192.168.1.5")).toBe("http://192.168.1.5:5005/v1");
    expect(bridgeUrl("192.168.1.5:6000")).toBe("http://192.168.1.5:6000/v1");
    expect(bridgeUrl("http://pc.local:5005/v1/")).toBe("http://pc.local:5005/v1");
    expect(bridgeUrl("")).toBe("");
    expect(bridgeUrl("desktop-pc")).toBe("http://desktop-pc:5005/v1");
    expect(bridgeUrl("pc.tail1234.ts.net")).toBe("http://pc.tail1234.ts.net:5005/v1");
    /* a tunnel's own address keeps its port */
    expect(bridgeUrl("https://bridge.example.com")).toBe("https://bridge.example.com/v1");
  });

  it("tells this device from another", () => {
    expect(isLoopbackBase(BRIDGE_LOCAL)).toBe(true);
    expect(isLoopbackBase("http://192.168.1.5:5005/v1")).toBe(false);
  });

  it("tries the saved address first, the page's host on a phone, localhost last", () => {
    expect(bridgeCandidates({ saved: BRIDGE_LOCAL, pageHost: "192.168.1.5", lan: "192.168.1.5" }))
      .toEqual([BRIDGE_LOCAL, "http://192.168.1.5:5005/v1"]);
    expect(bridgeCandidates({ pageHost: "localhost" })).toEqual([BRIDGE_LOCAL]);
    expect(bridgeCandidates({ lan: "http://10.0.0.2:5005/v1" })).toEqual(["http://10.0.0.2:5005/v1", BRIDGE_LOCAL]);
  });
});

import { bridgeCandidates as candidates2, bridgeTrusted, learnBridge } from "../src/lib/providers.js";
describe("Nova Bridge over Tailscale", () => {
  const paired = { preset: "nova-bridge", base: "http://192.168.1.5:5005/v1", pairedBase: "http://192.168.1.5:5005/v1", key: "k" };
  it("tries the Tailscale address after the home ones", () => {
    expect(candidates2({ saved: paired.base, tailnet: "http://100.101.2.3:5005/v1" })).toEqual([paired.base, "http://100.101.2.3:5005/v1", "http://localhost:5005/v1"]);
  });
  it("trusts only the addresses the paired Bridge said it has", () => {
    expect(bridgeTrusted(paired, "http://100.101.2.3:5005/v1")).toBe(false);
    const learned = learnBridge(paired, paired.base, { lan: paired.base, tailnet: "http://100.101.2.3:5005/v1" });
    expect(learned).toEqual({ pairedAlso: ["http://100.101.2.3:5005/v1"] });
    expect(bridgeTrusted({ ...paired, ...learned }, "http://100.101.2.3:5005/v1")).toBe(true);
    expect(learnBridge({ ...paired, ...learned }, paired.base, { tailnet: "http://100.101.2.3:5005/v1" })).toBeNull();
    /* a stranger's health does not teach anything */
    expect(learnBridge(paired, "http://192.168.1.99:5005/v1", { tailnet: "http://100.66.6.6:5005/v1" })).toBeNull();
    expect(bridgeTrusted({ preset: "nova-bridge" }, "http://anything")).toBe(true);
  });
});

describe("KoboldCpp text completion, as SillyTavern sends it", () => {
  const kcpp = (extra = {}) => withProvider({ id: "k", preset: "custom", name: "KoboldCpp", base: "http://localhost:5001/v1", protocol: "text", local: true, model: "koboldcpp/x", instruct: { name: "Gemma 4", input_sequence: "<|turn>user\n", input_suffix: "<turn|>\n", output_sequence: "<|turn>model\n", output_suffix: "<turn|>\n", system_sequence: "<|turn>system\n", system_suffix: "<turn|>\n", stop_sequence: "<turn|>" } }, extra);

  it("sends every sampler explicitly, KoboldCpp's order, trim_stop and the bans", async () => {
    const calls = stubStream([{ choices: [{ text: "Hi" }] }, { choices: [{ text: "", finish_reason: "stop" }] }]);
    let text = "";
    await streamChat({ settings: kcpp({ bannedPhrases: "Shivers down\n x \nA testament to" }), messages: [{ role: "user", content: "Yo" }], onToken: (t) => { text += t; }, names: { user: "Ana" } });
    expect(text).toBe("Hi");
    const gen = calls.find((c) => c.url.endsWith("/v1/completions"));
    const b = gen.body;
    expect(b.prompt).toBe("<|turn>user\nYo<turn|>\n<|turn>model\n");
    expect(b.stop).toEqual(["\nAna:", "<turn|>", "<|turn>user", "<|turn>model", "<|turn>system"]);
    expect(b).toMatchObject({ top_k: 0, top_p: 1, typical: 1, tfs: 1, rep_pen_slope: 1, xtc_probability: 0, mirostat: 0, trim_stop: true, sampler_order: [6, 0, 1, 3, 4, 2, 5] });
    expect(b.banned_strings).toEqual(["Shivers down", "A testament to"]);
  });

  it("keeps Gemma 4's thought channel out of the reply", async () => {
    stubStream([{ choices: [{ text: "<|channel>" }] }, { choices: [{ text: "thought\n" }] }, { choices: [{ text: "<channel|>" }] }, { choices: [{ text: "The harbor" }] }]);
    let text = "";
    await streamChat({ settings: kcpp(), messages: [{ role: "user", content: "Yo" }], onToken: (t) => { text += t; } });
    expect(text).toBe("The harbor");
  });

  it("tells KoboldCpp to stop when the reply is stopped", async () => {
    const urls = [];
    const ctrl = new AbortController();
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      urls.push(url);
      if (url.endsWith("/abort")) return new Response("{}");
      return new Response(new ReadableStream({ start(c) { init.signal.addEventListener("abort", () => c.error(new DOMException("Aborted", "AbortError"))); } }));
    }));
    const p = streamChat({ settings: kcpp(), messages: [{ role: "user", content: "Yo" }], onToken: () => {}, signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 20));
    ctrl.abort();
    await expect(p).rejects.toThrow();
    expect(urls).toContain("http://localhost:5001/api/extra/abort");
  });
});

describe("what comes back from a service", () => {
  const raw = (text, init = { status: 200 }) => vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob([text]).stream(), init)));
  const chat = async (settings) => {
    const got = { text: "", thought: "" };
    try {
      got.res = await streamChat({ settings, messages: [{ role: "user", content: "hi" }], onToken: (t) => { got.text += t; }, onReasoning: (t) => { got.thought += t; } });
    } catch (e) { got.error = e; }
    return got;
  };
  const groq = withProvider(newProvider("groq", { key: "gsk_1", model: "llama" }));
  const router = withProvider(newProvider("openrouter", { key: "sk-or-1", model: "a/b" }));
  const google = withProvider(newProvider("google", { key: "AIzaX", model: "gemini-3-flash" }));
  const claude = withProvider(newProvider("anthropic", { key: "sk-ant-1", model: "claude-haiku-5-5" }));
  const server = (protocol) => withProvider(newProvider("custom", { name: "PC", base: "http://localhost:1234/v1", protocol, model: "m" }));

  it("reads Mistral's list of thinking and text", async () => {
    stubStream([{ choices: [{ delta: { content: [{ type: "thinking", thinking: [{ type: "text", text: "hmm" }] }] } }] }, { choices: [{ delta: { content: [{ type: "text", text: "Hi" }] } }] }]);
    expect(await chat(groq)).toMatchObject({ text: "Hi", thought: "hmm" });
  });

  it("reads a last line without its line break, and a plain JSON answer to a streamed request", async () => {
    raw(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] })}`);
    expect((await chat(groq)).text).toBe("Hi");
    raw(JSON.stringify({ choices: [{ message: { content: "Hi" }, finish_reason: "stop" }] }, null, 2));
    expect(await chat(groq)).toMatchObject({ text: "Hi", res: { finishReason: "stop" } });
    raw(JSON.stringify({ type: "message", content: [{ type: "text", text: "Hi" }], stop_reason: "end_turn" }));
    expect((await chat(claude)).text).toBe("Hi");
  });

  it("raises an error sent inside a 200 answer, after the text that came before it", async () => {
    const error = { code: 503, message: "Overloaded today", type: "server_error" };
    const lines = (...f) => f.map((x) => `data: ${JSON.stringify(x)}\n\n`).join("");
    raw(lines({ choices: [{ delta: { content: "Hi" } }] }, { error }));
    expect(await chat(groq)).toMatchObject({ text: "Hi", error: { status: 503 } });
    raw(lines({ candidates: [{ content: { parts: [{ text: "Hi" }] } }] }, { error }));
    expect(await chat(google)).toMatchObject({ text: "Hi", error: { status: 503 } });
    raw(lines({ choices: [{ text: "Hi" }] }, { error: { message: "context full" } }));
    expect(await chat(server("text"))).toMatchObject({ text: "Hi", error: { message: "context full" } });
    raw(JSON.stringify({ error }));
    await expect(completeText({ settings: groq, system: "s", user: "u" })).rejects.toThrow(/Overloaded today/);
  });

  it("gives up on a stream that has gone silent", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hi" } }] })}\n\n`)); } }), { status: 200 })));
      const p = chat(groq);
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 10);
      expect(await p).toMatchObject({ text: "Hi", error: { message: "Groq stopped answering. Try again." } });
    } finally { vi.useRealTimers(); }
  });

  it("says when Claude ran out of context", async () => {
    stubStream([{ type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } }, { type: "message_delta", delta: { stop_reason: "model_context_window_exceeded" } }]);
    expect((await chat(claude)).error.message).toMatch(/filled all the context/);
  });

  it("drops a thought that was cut off from a helper's text", async () => {
    stubStream([]);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ choices: [{ message: { content: "Notes.<think>and then" } }] })));
    expect((await completeText({ settings: groq, system: "s", user: "u" })).text).toBe("Notes.");
  });

  it("shows the service's own words when a 404 or 402 is not about the model", async () => {
    const refuse = (status, body) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
    const said = async (s) => (await chat(s)).error.message;
    refuse(404, { error: { message: "No endpoints found matching your data policy" } });
    expect(await said(router)).toMatch(/data policy/);
    refuse(404, { error: { message: "No endpoints found for a/b." } });
    expect(await said(router)).toMatch(/no longer available/);
    refuse(402, { error: { message: "can only afford 120 tokens" } });
    expect(await said(router)).toMatch(/can only afford 120/);
    refuse(422, { detail: [{ msg: "field required" }, { msg: "bad value" }] });
    expect(await said(groq)).toMatch(/field required; bad value/);
  });

  it("words a local server's refusals", async () => {
    const said = async (status, body) => {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
      return (await chat(server("chat"))).error.message;
    };
    expect(await said(503, { error: { message: "Loading model" } })).toBe("Your server is still loading the model. Try again in a moment.");
    expect(await said(503, { detail: { msg: "Server is busy" } })).toBe("Your server is busy with another request.");
    expect(await said(404, { error: "model 'm' not found" })).toBe("model 'm' not found");
    expect(await said(404, {})).toMatch(/ends in \/v1/);
    expect(await said(400, { error: "prompt too long" })).toBe("prompt too long");
  });
});

describe("what goes out to a service", () => {
  const sent = async (p, extra) => {
    const calls = stubStream([{ choices: [{ delta: { content: "ok" } }] }]);
    await streamChat({ settings: withProvider(p, extra), messages: [{ role: "user", content: "hi" }], onToken: () => {} });
    return calls[0];
  };

  it("marks Claude on OpenRouter for the prompt cache, and no other model", async () => {
    expect((await sent(newProvider("openrouter", { key: "k", model: "anthropic/claude-opus-5.6" }))).body.cache_control).toEqual({ type: "ephemeral" });
    expect((await sent(newProvider("openrouter", { key: "k", model: "z-ai/glm-5" }))).body).not.toHaveProperty("cache_control");
  });

  it("sends an older Claude temperature or Top P, never both", async () => {
    const p = newProvider("anthropic", { key: "k", model: "claude-haiku-4-5" });
    const at = async (top_p) => (await sent(p, { stylePreset: "custom", customStyleId: "i", customStyles: [{ id: "i", name: "I", text: "x", sampler: { temperature: 0.8, top_p } }] })).body;
    const half = await at(0.5);
    expect(half.top_p).toBe(0.5);
    expect(half).not.toHaveProperty("temperature");
    const full = await at(1);
    expect(full).toHaveProperty("temperature");
    expect(full).not.toHaveProperty("top_p");
  });

  it("completes an address typed without its scheme", async () => {
    const custom = (base) => newProvider("custom", { base, model: "m" });
    expect((await sent(custom("192.168.1.5:5001/v1"))).url).toBe("http://192.168.1.5:5001/v1/chat/completions");
    expect((await sent(custom("relay.example.com/v1"))).url).toBe("https://relay.example.com/v1/chat/completions");
  });

  it("says a refused key is refused when the model list loads", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url) => (String(url).endsWith("/models/user") ? Response.json({}, { status: 401 }) : Response.json({ data: [] }))));
    await expect(fetchProviderModels(newProvider("openrouter", { key: "bad" }))).rejects.toThrow(/rejected/);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "API key not valid." } }, { status: 400 })));
    await expect(fetchProviderModels(newProvider("google", { key: "bad" }))).rejects.toThrow(/rejected/);
  });

  it("leaves batch variants out of the chat models", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [{ id: "llama" }, { id: "llama:batch" }] })));
    expect((await fetchProviderModels(newProvider("groq", { key: "k" }))).map((m) => m.id)).toEqual(["llama"]);
  });
});
