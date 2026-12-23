// @vitest-environment jsdom
/* Stories (storyMode.js, StoryPage.jsx, Create → Stories): the Blank story
   button starts an empty story, Generate streams the model's continuation
   onto the end of the document, Undo takes it back, and the data keeps the
   stories through normalizeData. The model is a mock of completeText. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { CreatePage } from "../src/pages/CreatePage.jsx";
import { StoryPage, storyProgress } from "../src/pages/StoryPage.jsx";
import { completeText } from "../src/lib/api.js";
import { emptyData, normalizeData } from "../src/lib/data.js";
import { normalizeStory } from "../src/lib/storyMode.js";
import { clearActivity } from "../src/lib/activity.js";

const mocks = vi.hoisted(() => ({ calls: [] }));
vi.mock("../src/lib/api.js", async (original) => ({
  ...await original(),
  completeText: vi.fn(async (opts) => {
    mocks.calls.push(opts);
    for (const t of [" and walked", " out — into the rain."]) opts.onProgress?.(t);
    return { text: "and walked out, into the rain." };
  }),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel) => document.querySelector(sel);
const click = async (el) => { expect(el, "element to click").toBeTruthy(); await act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true }))); await flush(); };

function seed() {
  const d = structuredClone(emptyData);
  d.settings.providers[0].key = "test";
  d.settings.providers[0].model = "test-model";
  return d;
}

/* Create and the story page, switched the way App.jsx does it */
function Harness({ initial }) {
  const [data, setData] = useState(initial);
  const [open, setOpen] = useState(null);
  Harness.data = data;
  const update = (p) => setData((prev) => (typeof p === "function" ? p(prev) : { ...prev, ...p }));
  const blankStory = () => {
    const story = normalizeStory({ id: "s-new", name: "", text: "" });
    update((d) => ({ ...d, stories: [story, ...(d.stories || [])] }));
    setOpen(story.id);
  };
  if (open) return <StoryPage data={data} update={update} storyId={open} goBack={() => setOpen(null)} />;
  return <CreatePage data={data} update={update} onEdit={() => {}} startChat={() => {}} startGroupChat={() => {}} openChat={() => {}} openStory={setOpen} blankStory={blankStory} />;
}
const mount = async (d = seed()) => { await act(async () => root.render(<Harness initial={d} />)); await flush(); };
const openStoriesTab = async () => click([...document.querySelectorAll(".nv-tabs button")].find((b) => b.textContent.startsWith("Stories")));

beforeEach(() => {
  mocks.calls.length = 0;
  clearActivity();
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  globalThis.cancelAnimationFrame = (t) => clearTimeout(t);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  clearActivity();
});

describe("Stories", () => {
  it("Blank story opens an empty editor; Generate streams the continuation onto the end; Undo takes it back", async () => {
    await mount();
    await openStoriesTab();
    expect(q('[data-testid="blank-story"]').textContent).toContain("Blank story");
    await click(q('[data-testid="blank-story"]'));
    expect(q('[data-testid="story-page"]')).toBeTruthy();
    const field = q('[data-testid="story-text"]');
    expect(field.value).toBe("");
    /* the person writes, then the model jumps in */
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    await act(async () => { setter.call(field, "She closed the book"); field.dispatchEvent(new Event("input", { bubbles: true })); });
    await click(q('[data-testid="story-generate"]'));
    expect(mocks.calls).toHaveLength(1);
    expect(mocks.calls[0].stream).toBe(true);
    expect(mocks.calls[0].system).not.toContain("[About this story");
    expect(mocks.calls[0].user).toContain("She closed the book");
    expect(q('[data-testid="story-text"]').value).toBe("She closed the book and walked out, into the rain.");
    expect(q('[data-testid="story-count"]').textContent).toMatch(/^10 words/);
    await click(q('[aria-label="Undo"]'));
    expect(q('[data-testid="story-text"]').value).toBe("She closed the book");
    /* the document saved itself on the card */
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    expect(Harness.data.stories[0].text).toBe("She closed the book");
  });

  it("a story card opens its own document; its premise goes to the model", async () => {
    const d = seed();
    d.stories = [normalizeStory({ id: "s1", name: "The Lisbon job", premise: "A 1940s noir.", opening: "Rui waited." })];
    await mount(d);
    await openStoriesTab();
    expect(document.body.textContent).toContain("The Lisbon job");
    await click(q('[aria-label="Open story"]'));
    expect(q('[data-testid="story-text"]').value).toBe("Rui waited.");
    await click(q('[data-testid="story-generate"]'));
    expect(mocks.calls[0].system).toContain("A 1940s noir.");
  });

  it("the settings sheet changes length and creativity on the story", async () => {
    const d = seed();
    d.stories = [normalizeStory({ id: "s1", name: "X", text: "Hi." })];
    await mount(d);
    await openStoriesTab();
    await click(q('[aria-label="Open story"]'));
    await click(q('[aria-label="Story settings"]'));
    const choice = (label) => [...q('[data-testid="story-settings"]').querySelectorAll('[role="radio"]')].find((b) => b.textContent === label);
    await click(choice("Long"));
    await click(choice("Wild"));
    expect(Harness.data.stories[0].settings).toMatchObject({ length: 400, temperature: 1.2 });
  });

  it("while a run goes: a sketch of the lines to come, a ring that fills, and the thinking a tap away", async () => {
    let finish;
    completeText.mockImplementationOnce(async (opts) => {
      opts.onReasoning?.("She should leave.");
      await new Promise((r) => { finish = r; });
      opts.onProgress?.(" She left.");
      return { text: "She left." };
    });
    const d = seed();
    d.stories = [normalizeStory({ id: "s1", name: "X", text: "Rain." })];
    await mount(d);
    await openStoriesTab();
    await click(q('[aria-label="Open story"]'));
    await click(q('[data-testid="story-generate"]'));
    expect(q('[data-testid="story-skeleton"]')).toBeTruthy();
    expect(q('[data-testid="story-progress"]').textContent).toContain("Thinking");
    await click(q('[data-testid="story-progress"]'));
    expect(q('[data-testid="story-thinking"]').textContent).toBe("She should leave.");
    await act(async () => finish());
    await flush();
    expect(q('[data-testid="story-skeleton"]')).toBeNull();
    expect(q('[data-testid="story-progress"]')).toBeNull();
    expect(q('[data-testid="story-text"]').value).toBe("Rain. She left.");
  });

  /* a run goes on after its page is left; `run` is what the page handed it */
  const leaveMidRun = async () => {
    const run = {};
    completeText.mockImplementationOnce(async (opts) => {
      run.write = opts.onProgress;
      opts.onProgress(" She left");
      return new Promise((r) => { run.finish = r; });
    });
    const d = seed();
    d.stories = [normalizeStory({ id: "s1", name: "X", text: "Hi." })];
    await mount(d);
    await openStoriesTab();
    await click(q('[aria-label="Open story"]'));
    await click(q('[data-testid="story-generate"]'));
    await click(q('[aria-label="Back"]'));
    expect(q('[data-testid="story-page"]')).toBeNull();
    return run;
  };
  const type = async (value) => {
    const field = q('[data-testid="story-text"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    await act(async () => { setter.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
  };
  const reopen = async () => { await openStoriesTab(); await click(q('[aria-label="Open story"]')); };

  it("keeps what the model writes after the page is left, and an open page shows it", async () => {
    const run = await leaveMidRun();
    await reopen();
    await act(async () => { run.write(" by the back door."); run.finish({ text: "" }); });
    await flush();
    expect(Harness.data.stories[0].text).toBe("Hi. She left by the back door.");
    expect(q('[data-testid="story-text"]').value).toBe("Hi. She left by the back door.");
  });

  it("a run that ends late never writes over what was typed since", async () => {
    const run = await leaveMidRun();
    await reopen();
    await type("My own ending.");
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    await act(async () => { run.write(" by the back door."); run.finish({ text: "" }); });
    await flush();
    expect(Harness.data.stories[0].text).toBe("My own ending.");
    expect(q('[data-testid="story-text"]').value).toBe("My own ending.");
  });

  it("storyProgress creeps before the first word, then follows the words, round by round", () => {
    const a = storyProgress({ elapsed: 1000 }), b = storyProgress({ elapsed: 8000 });
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThan(0.15);
    expect(storyProgress({ written: 100, budget: 200 })).toBeCloseTo(0.575);
    expect(storyProgress({ round: 1, rounds: 2, written: 200, budget: 200 })).toBeLessThan(1);
    expect(storyProgress({ round: 1, rounds: 2 })).toBeGreaterThanOrEqual(0.5);
  });

  it("normalizeData keeps stories and fills them in", () => {
    const d = normalizeData({ stories: [{ id: "a", name: "A", opening: "Once." }, "junk"] });
    expect(d.stories).toHaveLength(1);
    expect(d.stories[0]).toMatchObject({ id: "a", text: "Once.", settings: { length: 200 } });
    expect(normalizeData({}).stories).toEqual([]);
  });
});
