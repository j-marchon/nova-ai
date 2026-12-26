// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fallbackCandidates, streamChat } from "../src/lib/api.js";
import { emptyData } from "../src/lib/data.js";
import { clearCooling, isExhausted, isRefusal, usageOf } from "../src/lib/fallback.js";
import { newProvider } from "../src/lib/providers.js";
import { clearToasts, toasts } from "../src/lib/toast.js";

const base = "http://localhost:5005/v1";
const bridge = newProvider("nova-bridge", { base, model: "antigravity/gemini-4-hydrogen-high" });
const router = newProvider("openrouter", { key: "sk-or-1", model: "x" });
const settings = (extra = {}) => ({ ...structuredClone(emptyData.settings), providers: [bridge, router], activeProvider: bridge.id, ...extra });
const list = (...ids) => ids.map((m) => ({ providerId: bridge.id, model: m }));
const sse = (o) => `data: ${JSON.stringify(o)}\n\n`;
const BRIDGE_MODELS = { data: [
  { id: "antigravity/gemini-4-hydrogen-high", name: "Gemini 4 Hydrogen (High)" },
  { id: "hoplite/gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
  { id: "gemini-web/gemini-4-hydrogen", name: "4 Hydrogen" },
  { id: "claude/opus", name: "Claude Opus" },
] };

/* the Bridge: Antigravity fails (mode), every other service answers */
function stubBridge(calls = [], mode = "limit") {
  vi.stubGlobal("fetch", vi.fn(async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://openrouter.ai")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    if (u.endsWith("/models")) return new Response(JSON.stringify(BRIDGE_MODELS), { status: 200 });
    const body = JSON.parse(init.body);
    calls.push(body.model);
    if (body.model.startsWith("antigravity/")) {
      if (mode === "empty") return new Response(sse({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n", { status: 200 });
      if (mode === "filter") return new Response(sse({ choices: [{ delta: {}, finish_reason: "content_filter" }] }) + "data: [DONE]\n\n", { status: 200 });
      return new Response(JSON.stringify({ error: { code: 429, message: "Antigravity rate limit or quota reached." } }), { status: 429 });
    }
    return new Response(sse({ model: body.model, choices: [{ delta: { content: `Hi from ${body.model}` } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) + "data: [DONE]\n\n", { status: 200 });
  }));
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearToasts();
  for (const m of BRIDGE_MODELS.data) clearCooling(`${bridge.id}|${m.id}`);
});

const ASK = { messages: [{ role: "user", content: "x" }] };

describe("fallback triggers", () => {
  it("tells a used-up allowance from a plain failure", () => {
    expect(isExhausted(Object.assign(new Error("x"), { status: 429 }))).toBe(true);
    expect(isExhausted(Object.assign(new Error("x"), { status: 402 }))).toBe(true);
    expect(isExhausted(new Error("RESOURCE_EXHAUSTED: quota"))).toBe(true);
    expect(isExhausted(Object.assign(new Error("bad key"), { status: 401 }))).toBe(false);
    expect(isExhausted(Object.assign(new Error("x"), { name: "AbortError", status: 429 }))).toBe(false);
  });

  it("tells a refusal from a plain failure", () => {
    expect(isRefusal(Object.assign(new Error("The provider refused this request: safety filter"), { status: 403 }))).toBe(true);
    expect(isRefusal(Object.assign(new Error("Blocked by content filter"), { status: 400 }))).toBe(true);
    expect(isRefusal(Object.assign(new Error("refused"), { status: 500 }))).toBe(false);
    expect(isRefusal(Object.assign(new Error("bad key"), { status: 401 }))).toBe(false);
  });
});

describe("auto fallback", () => {
  const both = list("hoplite/gemini-4-hydrogen", "gemini-web/gemini-4-hydrogen");

  it("lists the saved models, without the one in use", () => {
    const c = fallbackCandidates(settings({ fallbackList: [...list("antigravity/gemini-4-hydrogen-high"), ...both] }), { providerId: bridge.id, model: "antigravity/gemini-4-hydrogen-high" });
    expect(c.map((x) => x.model)).toEqual(["hoplite/gemini-4-hydrogen", "gemini-web/gemini-4-hydrogen"]);
    expect(c[0].provider).toBe("Hoplite");
  });

  it("asks the next model when one runs out, says so, and skips the first for a while", async () => {
    const calls = stubBridge();
    let text = "";
    const s = settings({ fallbackList: both });
    const r = await streamChat({ settings: s, ...ASK, onToken: (t) => { text += t; } });
    expect(text).toBe("Hi from hoplite/gemini-4-hydrogen");
    expect(r.servedBy).toBe("hoplite/gemini-4-hydrogen");
    expect(calls).toEqual(["antigravity/gemini-4-hydrogen-high", "hoplite/gemini-4-hydrogen"]);
    const notice = toasts.get().at(-1);
    expect(notice.text).toMatch(/ran out\. Using gemini-4-hydrogen on Hoplite\./);
    expect(notice.action.label).toBe("Fallback");
    expect(usageOf("bridge:hoplite").session).toMatchObject({ replies: 1, tokensIn: 3, tokensOut: 2 });
    expect(usageOf("bridge:antigravity").session.limitAt).toBeTruthy();
    await streamChat({ settings: s, ...ASK, onToken: () => {} });
    expect(calls.slice(2)).toEqual(["hoplite/gemini-4-hydrogen"]);
  });

  it("follows the order of the list", async () => {
    const calls = stubBridge();
    await streamChat({ settings: settings({ fallbackList: list("gemini-web/gemini-4-hydrogen", "hoplite/gemini-4-hydrogen") }), ...ASK, onToken: () => {} });
    expect(calls).toEqual(["antigravity/gemini-4-hydrogen-high", "gemini-web/gemini-4-hydrogen"]);
  });

  it("takes any model in the list at random mode", async () => {
    const calls = stubBridge();
    await streamChat({ settings: settings({ fallbackMode: "random", fallbackList: both }), ...ASK, onToken: () => {} });
    expect(calls).toHaveLength(2);
    expect(both.map((e) => e.model)).toContain(calls[1]);
  });

  it("answers an empty reply with the next model, and says so", async () => {
    const calls = stubBridge([], "empty");
    let text = "";
    await streamChat({ settings: settings({ fallbackList: both }), ...ASK, onToken: (t) => { text += t; } });
    expect(text).toBe("Hi from hoplite/gemini-4-hydrogen");
    expect(calls).toEqual(["antigravity/gemini-4-hydrogen-high", "hoplite/gemini-4-hydrogen"]);
    expect(toasts.get().at(-1).text).toMatch(/sent nothing/);
  });

  it("answers a filtered reply with the next model", async () => {
    stubBridge([], "filter");
    let text = "";
    await streamChat({ settings: settings({ fallbackList: both }), ...ASK, onToken: (t) => { text += t; } });
    expect(text).toBe("Hi from hoplite/gemini-4-hydrogen");
    expect(toasts.get().at(-1).text).toMatch(/refused to answer/);
  });

  it("stays put when switched off", async () => {
    const calls = stubBridge();
    await expect(streamChat({ settings: settings({ serviceFallback: false, fallbackList: both }), ...ASK, onToken: () => {} })).rejects.toMatchObject({ status: 429 });
    expect(calls).toEqual(["antigravity/gemini-4-hydrogen-high"]);
  });
});

describe("the fallback list in backups", () => {
  it("is kept through a backup without credentials and a restore", async () => {
    const { redactCredentials } = await import("../src/lib/backup.js");
    const { normalizeData } = await import("../src/lib/data.js");
    const fallbackList = list("hoplite/gemini-4-hydrogen");
    const saved = redactCredentials(settings({ fallbackList, fallbackMode: "random", serviceFallback: false }));
    const restored = normalizeData({ ...structuredClone(emptyData), settings: saved }).settings;
    expect(restored.fallbackList).toEqual(fallbackList);
    expect(restored.fallbackMode).toBe("random");
    expect(restored.serviceFallback).toBe(false);
  });
});

describe("an error inside a stream", () => {
  it("counts as a used-up allowance only when it says so", async () => {
    const status = async (error) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(sse({ error }), { status: 200 })));
      const only = newProvider("groq", { key: "k", model: "m" });
      const s = { ...structuredClone(emptyData.settings), providers: [only], activeProvider: only.id };
      return streamChat({ settings: s, ...ASK, onToken: () => {} }).catch((e) => e.status);
    };
    expect(await status({ message: "The model crashed." })).toBe(500);
    expect(await status({ code: "server_error", message: "x" })).toBe(500);
    expect(await status({ type: "rate_limit_error", message: "slow down" })).toBe(429);
    expect(await status({ code: 429, message: "x" })).toBe(429);
  });
});
