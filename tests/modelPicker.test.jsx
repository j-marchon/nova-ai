// @vitest-environment jsdom
/* The model picker: stars and filters compose when pressed in the same
   frame, search needs every word, a model nothing serves says so. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { ModelList } from "../src/components/models.jsx";
import { newProvider } from "../src/lib/providers.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const row = (id, name, extra = {}) => ({ id, name, context_length: 8000, pricing: { prompt: "0.000001", completion: "0.000002" }, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, ...extra });
const CATALOG = [row("a/alpha", "Alpha One"), row("a/beta", "Beta Two"), row("b/alpha-mini", "Alpha Mini"), row("c/old", "Old Model", { expiration_date: "2020-01-01" })];

let root, host;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const u = String(url);
    if (u.includes("/endpoints")) return Response.json({ data: { endpoints: [] } });
    if (u.endsWith("/models/user")) return new Response("{}", { status: 500 }); // cannot tell what the key allows
    return Response.json({ data: CATALOG });
  }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const mount = async (onChange) => {
  const provider = { ...newProvider("openrouter", { key: "k" }), id: "p1" };
  const settings = { providers: [provider], activeProvider: "p1" };
  await act(async () => root.render(<ModelList settings={settings} onChange={onChange} />));
  await flush();
};
const buttons = (label) => [...host.querySelectorAll(`button[aria-label="${label}"]`)];
const text = () => host.textContent;

describe("model picker", () => {
  it("stars pressed in the same frame both land", async () => {
    const patches = [];
    await mount((p) => patches.push(p));
    const stars = buttons("Add to favourites");
    await act(async () => { stars[0].click(); stars[1].click(); });
    const last = patches.at(-1).providers[0].favorites;
    expect(last).toHaveLength(2);
  });

  it("needs every word of the search, and says what is retired", async () => {
    await mount(() => {});
    expect(text()).toContain("Retired");
    const input = host.querySelector('input[aria-label="Search models"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "alpha mini");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(text()).toContain("Alpha Mini");
    expect(text()).not.toContain("Alpha One");
  });

  it("marks a model nothing serves, once it has asked", async () => {
    await mount(() => {});
    await flush();
    expect(text()).toMatch(/No provider is serving it/);
  });

  it("on Nova Bridge filters by service, with no price controls", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [
      { id: "claude/opus", name: "Opus", pricing: { prompt: "0", completion: "0" } },
      { id: "openai/gpt", name: "GPT", pricing: { prompt: "0", completion: "0" } },
    ] })));
    const provider = { ...newProvider("nova-bridge", { base: "http://localhost:5005/v1" }), id: "b1" };
    const patches = [];
    await act(async () => root.render(<ModelList settings={{ providers: [provider], activeProvider: "b1" }} onChange={(p) => patches.push(p)} />));
    await flush();
    expect(text()).not.toContain("Free only");
    expect(text()).not.toContain("Price");
    expect(host.querySelector('[data-service="claude"]')).toBeTruthy();
    await act(async () => buttons("Claude only")[0].click());
    expect(patches.at(-1).providers[0].service).toBe("claude");
  });
});
