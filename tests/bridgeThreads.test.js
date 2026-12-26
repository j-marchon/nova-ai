import { describe, expect, it } from "vitest";
import { cacheKey, findThread, keepThread, notesInline, resumePrompt, threadView } from "../bridge/threads.mjs";

const sys = { role: "system", content: "You are Mara." };
const chat = [sys, { role: "user", content: "Hi" }, { role: "assistant", content: "Hello." }, { role: "system", content: "[Tracker: day 2]" }, { role: "user", content: "Walk?" }];

it("keeps the system prompt to the head, so a changing tracker leaves the cached opening alone", () => {
  expect(notesInline(chat).map((m) => m.role)).toEqual(["system", "user", "assistant", "user", "user"]);
  const later = chat.map((m) => (m.content === "[Tracker: day 2]" ? { ...m, content: "[Tracker: day 3]" } : m));
  expect(cacheKey("gpt", later)).toBe(cacheKey("gpt", chat));
  expect(cacheKey("gpt", [{ role: "system", content: "You are Iris." }, ...chat.slice(1)])).not.toBe(cacheKey("gpt", chat));
});

it("never keeps a request without a chat id", () => {
  expect(keepThread([], { id: "a", key: "m", view: threadView(chat), reply: "Hello." })).toEqual([]);
  const kept = keepThread([], { id: "a", key: "m", view: threadView(chat.slice(0, 2)), reply: "Hello.", chat: "c1" });
  expect(findThread(kept, "m", threadView(chat))).toBeNull();
  expect(findThread(kept, "m", threadView(chat), new Set(), "c1")).toMatchObject({ from: 2, swipe: false });
  expect(findThread(kept, "m", threadView(chat), new Set(["a"]), "c1")).toBeNull();
});

it("keeps a Nova chat in its one thread through tidied replies, new lore and a moving window", () => {
  const view = (msgs) => threadView(msgs);
  const head = [{ role: "system", content: "You are Mara." }, { role: "system", content: "[Lore] The pier." }];
  const one = [...head, { role: "user", content: "Hi" }];
  let threads = keepThread([], { id: "t1", key: "m", view: view(one), reply: "Hello, *waves* <phone>x</phone>", chat: "c1" });
  /* Nova saved the reply in another form, and a new lorebook entry joined the head */
  const two = [{ role: "system", content: "You are Mara." }, { role: "system", content: "[Lore] The lighthouse." }, { role: "user", content: "Hi" }, { role: "assistant", content: "Hello." }, { role: "user", content: "Walk?" }];
  const f = findThread(threads, "m", view(two), new Set(), "c1");
  expect(f).toMatchObject({ from: 2, drop: 0, swipe: false });
  const p = resumePrompt(view(two), f);
  expect(p).toMatch(/The lighthouse/);
  expect(p).toMatch(/Walk\?/);
  expect(p).toMatch(/last reply now reads:\nHello\./);
  expect(p).not.toMatch(/You are Mara|The pier/);
  /* without the chat id the same request matches nothing */
  expect(findThread(threads, "m", view(two))).toBeNull();
  /* another chat, even with the same character, or another model: no thread */
  expect(findThread(threads, "m", view(two), new Set(), "c2")).toBeNull();
  expect(findThread(threads, "other", view(two), new Set(), "c1")).toBeNull();

  threads = keepThread(threads, { id: "t1", key: "m", view: view(two), reply: "Sure.", chat: "c1" });
  expect(threads).toHaveLength(1);
  /* the window's start moved on: still the same thread */
  const three = [head[0], { role: "assistant", content: "Hello." }, { role: "user", content: "Walk?" }, { role: "assistant", content: "Sure." }, { role: "user", content: "Left." }];
  expect(findThread(threads, "m", view(three), new Set(), "c1")).toMatchObject({ from: 3, drop: 0 });
  /* a swipe is told to the thread; an edited message is found as dropped turns (the Bridge starts over) */
  const swipe = findThread(threads, "m", view(two), new Set(), "c1");
  expect(swipe).toMatchObject({ swipe: true, drop: 1 });
  expect(resumePrompt(view(two), swipe)).toMatch(/discarded/);
  const edited = [...two.slice(0, 4), { role: "user", content: "Run!" }];
  expect(findThread(threads, "m", view(edited), new Set(), "c1")).toMatchObject({ from: 2, drop: 2, swipe: false });
  /* a chat starting over in a new thread replaces its old one */
  threads = keepThread(threads, { id: "t2", key: "m", view: view(one), reply: "Yo.", chat: "c1" });
  expect(threads.map((t) => t.id)).toEqual(["t2"]);
});

describe("with Nova's chat id", () => {
  const head = { role: "system", content: "You are Mara." };
  const turns = [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello." }, { role: "user", content: "Walk?" }];
  const first = [head, ...turns.slice(0, 1)];
  const kept = () => keepThread([], { id: "t1", key: "m", view: threadView(first), reply: "Hello.", chat: "c1" });

  it("continues when Nova saved the reply in another form, and sends only the new turn", () => {
    const tidied = [head, turns[0], { role: "assistant", content: "Hello. *waves* [mood: happy]" }, turns[2]];
    const found = findThread(kept(), "m", threadView(tidied), new Set(), "c1");
    expect(found).toMatchObject({ from: 2, drop: 0, swipe: false });
    const prompt = resumePrompt(threadView(tidied), found);
    expect(prompt).toMatch(/Walk\?/);
    expect(prompt).toMatch(/last reply now reads:[^]*waves/);
    expect(prompt).not.toMatch(/You are Mara/);
  });

  it("keeps the thread when the system prompt changes, and sends only the new part", () => {
    const lore = [head, { role: "system", content: "[World info] The pier is closed." }, ...turns];
    const found = findThread(kept(), "m", threadView(lore), new Set(), "c1");
    expect(found).toMatchObject({ from: 2, drop: 0 });
    const prompt = resumePrompt(threadView(lore), found);
    expect(prompt).toMatch(/The pier is closed/);
    expect(prompt).not.toMatch(/You are Mara/);
  });

  it("keeps the thread when the window's start moves on", () => {
    const long = [head, ...turns, { role: "assistant", content: "Sure." }, { role: "user", content: "Now?" }];
    const t = keepThread([], { id: "t1", key: "m", view: threadView(long.slice(0, 4)), reply: "Sure.", chat: "c1" });
    expect(findThread(t, "m", threadView([head, ...long.slice(3)]), new Set(), "c1")).toMatchObject({ from: 2, drop: 0 });
  });

  it("tells the thread about a swipe, and finds an edit as dropped turns", () => {
    const t = keepThread([], { id: "t1", key: "m", view: threadView([head, ...turns]), reply: "Sure.", chat: "c1" });
    expect(findThread(t, "m", threadView([head, ...turns]), new Set(), "c1")).toMatchObject({ from: 3, drop: 1, swipe: true });
    const edited = [head, turns[0], turns[1], { role: "user", content: "Run!" }];
    expect(findThread(t, "m", threadView(edited), new Set(), "c1")).toMatchObject({ from: 2, drop: 2, swipe: false });
  });

  it("takes a continued reply, seen in pieces and saved whole, as the same reply", () => {
    let t = keepThread([], { id: "t1", key: "m", view: threadView(first), reply: "Hel", chat: "c1" });
    t = keepThread(t, { id: "t1", key: "m", view: threadView([head, turns[0], { role: "assistant", content: "Hel" }]), reply: "lo there.", chat: "c1" });
    const next = [head, turns[0], { role: "assistant", content: "Hello there." }, turns[2]];
    expect(findThread(t, "m", threadView(next), new Set(), "c1")).toMatchObject({ from: 2, drop: 0 });
  });

  it("keeps only an id for older chats, which starts a new thread when it comes back", () => {
    let t = [];
    for (let i = 0; i < 70; i++) t = keepThread(t, { id: `t${i}`, key: "m", view: threadView(first), reply: "Hello.", chat: `c${i}` });
    expect(t).toHaveLength(70);
    expect(t.at(-1)).toMatchObject({ id: "t0", chat: "c0", turns: [] });
    expect(findThread(t, "m", threadView([head, ...turns]), new Set(), "c0")).toBeNull();
  });

  it("gives every chat one thread, whatever the model", () => {
    let t = kept();
    expect(findThread(t, "m", threadView([head, ...turns]), new Set(), "c2")).toBeNull();
    expect(findThread(t, "other", threadView([head, ...turns]), new Set(), "c1")).toBeNull();
    t = keepThread(t, { id: "t2", key: "other", view: threadView([head, ...turns]), reply: "Sure.", chat: "c1" });
    expect(t.map((x) => x.id)).toEqual(["t2"]);
    expect(cacheKey("gpt", first, "c1")).toBe(cacheKey("gpt", [{ role: "system", content: "Other" }], "c1"));
  });
});

describe("a chat changed by hand", () => {
  const head = { role: "system", content: "You are Mara." };
  const u = (content) => ({ role: "user", content });
  const a = (content) => ({ role: "assistant", content });
  const note = (content) => ({ role: "system", content });
  const seen = (msgs, reply, before = []) => keepThread(before, { id: "t1", key: "m", view: threadView([head, ...msgs]), reply, chat: "c1" });
  const find = (t, msgs) => findThread(t, "m", threadView([head, ...msgs]), new Set(), "c1");
  const prompt = (t, msgs) => resumePrompt(threadView([head, ...msgs]), find(t, msgs));

  it("tells the thread how its last reply reads after an edit or a return to an earlier version", () => {
    const t = seen([u("Hi")], "She draws her sword and stabs you.");
    const next = [u("Hi"), a("She pours you some tea."), u("I sit down.")];
    expect(find(t, next)).toMatchObject({ from: 2, drop: 0, edited: 1 });
    expect(prompt(t, next)).toMatch(/last reply now reads[^]*pours you some tea[^]*I sit down/);
    /* a reply left as it was is not repeated */
    expect(prompt(t, [u("Hi"), a("She draws her sword and stabs you."), u("Ouch.")])).not.toMatch(/now reads|sword/);
  });

  it("starts over when an earlier message was edited or deleted", () => {
    const t = seen([u("I am Ana."), a("Hello, Ana."), u("Nice pier.\n\nVery old.")], "It is.");
    const after = [a("It is."), u("What is my name?")];
    expect(find(t, [u("I am Ana."), a("Hello, Ana."), u("Nice pier.\n\nVery old."), ...after])).toMatchObject({ drop: 0 });
    expect(find(t, [u("I am Lena."), a("Hello, Ana."), u("Nice pier.\n\nVery old."), ...after])).toBeNull();
    expect(find(t, [u("I am Ana."), a("Hello, Lena."), u("Nice pier.\n\nVery old."), ...after])).toBeNull();
    expect(find(t, [u("I am Ana."), a("Hello, Ana."), u("Nice pier.\n\nVery new."), ...after])).toBeNull();
    expect(find(t, [u("Nice pier.\n\nVery old."), a("It is."), u("I am Ana."), ...after])).toBeNull();
    expect(find(t, [u("I am Ana."), ...after])).toBeNull();
  });

  it("keeps the thread when only Nova's own text around a message moved on, or an old prop lost its HTML", () => {
    const prop = "She hands it over.\n<!-- HTML_START -->\n<style>.x{color:red}</style>\n<div>At my place\n<b>at nine</b></div>\n<!-- HTML_END -->";
    const t = seen([u("Hi"), a(prop), u("Walk?\n\n[Reply style: short.]")], "Sure.");
    const next = [u("Hi"), a("She hands it over.\n[prop: At my place at nine]"), u("Walk?"), a("Sure."), u("Left.\n\n[Reply style: short.]")];
    expect(find(t, next)).toMatchObject({ from: 4, drop: 0 });
  });

  it("sends a note that returns to an earlier value again", () => {
    let t = seen([u("one")], "1.");
    const two = [u("one"), a("1."), note("[Mood: calm]"), u("two")];
    t = seen(two, "2.", t);
    const three = [u("one"), a("1."), u("two"), a("2."), note("[Mood: furious]"), u("three")];
    t = seen(three, "3.", t);
    const four = [u("one"), a("1."), u("two"), a("2."), u("three"), a("3."), note("[Mood: calm]"), u("four")];
    expect(prompt(t, four)).toMatch(/Mood: calm/);
    expect(prompt(t, four)).toMatch(/no longer appl/);
  });

  it("says which instructions still count once a note was removed", () => {
    const t = seen([note("Always write in Spanish."), u("one")], "Uno.");
    const p = prompt(t, [u("one"), a("Uno."), u("two")]);
    expect(p).toMatch(/no longer appl[^]*"You are Mara\."/);
    expect(p).not.toMatch(/Spanish/);
    /* nothing changed: nothing said */
    const same = seen([u("one")], "Uno.");
    expect(prompt(same, [u("one"), a("Uno."), u("two")])).not.toMatch(/no longer appl|Mara/);
  });

  it("takes a new picture under the same words as a new message", () => {
    const pic = (url) => ({ role: "user", content: [{ type: "text", text: "Look" }, { type: "image_url", image_url: { url } }] });
    const t = seen([pic("data:image/png;base64,AA")], "A cat.");
    expect(find(t, [pic("data:image/png;base64,AA"), a("A cat."), u("Yes")])).toMatchObject({ from: 2, drop: 0 });
    expect(find(t, [pic("data:image/png;base64,BB"), a("A cat."), u("Yes")])).toBeNull();
  });
});
