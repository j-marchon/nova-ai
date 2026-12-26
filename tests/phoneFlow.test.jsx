// @vitest-environment jsdom
/* The phone's flow through the chat: nothing runs on mount; opening a
   phone that is on but not set up sets it up; a phone that is off is turned
   on from the chat's phone button; no clock or "later" caption shows in the
   chat, and each message links to what it put on the phone (a chip, and
   cards for the <phone> tags in its text). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChatPage } from "../src/pages/ChatPage.jsx";
import "../src/components/phone/Phone.jsx"; // comes when first used: here at once
import { emptyData } from "../src/lib/data.js";
import { clearActivity } from "../src/lib/activity.js";
import { startChatSide } from "../src/pages/chat/replyJob.js";

vi.mock("../src/pages/chat/replyJob.js", async (original) => ({ ...await original(), startChatSide: vi.fn(() => Promise.resolve()) }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;

const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel) => document.querySelector(sel);
const byLabel = (label) => q(`[aria-label="${label}"]`);
const buttons = () => [...document.querySelectorAll("button")];
const button = (text) => buttons().find((b) => b.textContent.trim() === text || b.textContent.trim().startsWith(text) || b.getAttribute("aria-label") === text);
const click = async (el) => { expect(el, "element to click").toBeTruthy(); await act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true }))); await flush(); };
const type = async (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const escape = async () => { await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))); await flush(); };
const phoneCalls = () => startChatSide.mock.calls.filter(([a]) => a.kind === "phone");

const at = (id) => ({ id, swipe: 0 });
const post = (id, by, text, tick, anchor, extra = {}) => ({
  id, by, text, kind: "post", stats: { likes: 3, reposts: 0, replies: 0, quotes: 0 }, pot: { likes: 3, reposts: 0, replies: 0, quotes: 0 },
  ago: 0, tick, anchor: at(anchor), ...extra,
});
function seed() {
  const d = structuredClone(emptyData);
  d.username = "Ana";
  d.settings.providers[0].key = "sk-test";
  d.settings.providers[0].model = "test-model";
  d.characters = [{ id: "c1", name: "Mira", description: "A thief.", greetings: [], avatar: "" }];
  d.chats = [{
    id: "k1", kind: "character", characterId: "c1", personaId: "", createdAt: 1, updatedAt: 1,
    messages: [
      { id: "m0", role: "assistant", content: "Hello, Ana." },
      { id: "m1", role: "user", content: "Look at this." },
      { id: "m2", role: "assistant", content: "Nice." },
    ],
    handset: {
      v: 2,
      level: "light",
      tick: { n: 2, lastMsgId: "m2", pending: false, seeded: true },
      me: { fame: 0, followers: 0 },
      people: { "npc:bea": { key: "npc:bea", handle: "bea", name: "Bea" } },
      posts: [
        post("p2", "npc:bea", "Newest post", 2, "m2"),
        post("g1", "npc:bea", "morning", 2, "m2", { photo: "A harbour at dawn" }),
        post("p3", "npc:bea", "Ghost post", 1, "gone"),
        post("p1", "char:c1", "Older post", 1, "m0"),
      ],
      stories: [],
      threads: { "char:c1": [{ id: "d1", from: "char:c1", text: "Where are you?", tick: 2, anchor: at("m2") }] },
      seen: { feed: 0, stories: [], messages: {} },
    },
  }];
  return d;
}

function Harness({ initial }) {
  const [data, setData] = useState(initial);
  Harness.data = data;
  const update = (p) => setData((prev) => (typeof p === "function" ? p(prev) : { ...prev, ...p }));
  return <ChatPage data={data} chatId="k1" update={update} goBack={() => {}} goSettings={() => {}} />;
}
const chat = () => Harness.data.chats[0];
const mount = async (data = seed()) => { await act(async () => root.render(<Harness initial={data} />)); await flush(); };
const openPhone = async () => { await click(q('.nv-chat-header [aria-label^="In-chat phone"]')); expect(q('[data-testid="phone"]')).toBeTruthy(); };
const openApp = async (name) => { await click(buttons().find((b) => (b.getAttribute("aria-label") || "").startsWith(name) && b.closest('[aria-label="Apps"]'))); };

beforeEach(() => {
  clearActivity();
  startChatSide.mockClear();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("no network in this test"))));
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  globalThis.cancelAnimationFrame = (t) => clearTimeout(t);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { root.unmount(); clearActivity(); });
  host.remove();
  vi.unstubAllGlobals();
});


/* any model request (a phone batch would make one) */
const requests = () => fetch.mock.calls.length;
const notSetUp = (d = seed()) => { d.chats[0].handset.tick = { ...d.chats[0].handset.tick, seeded: false }; return d; };
/* a set-up phone whose clock stands at 120 in-world minutes after m2 */
const clocked = (d = seed()) => {
  d.chats[0].handset.clock = { min: 120, at: at("m2"), step: "1h", last: 120 };
  d.chats[0].messages[1].wt = 110;
  d.chats[0].messages[2].wt = 115;
  return d;
};

describe("setup by itself", () => {
  it("nothing runs on mount; opening a phone that is on but not set up starts its setup", async () => {
    await mount(notSetUp());
    expect(phoneCalls()).toHaveLength(0);
    expect(requests()).toBe(0);
    await openPhone();
    expect(q('[data-testid="phone-setup"]')).toBeTruthy();
    expect(byLabel("Refresh")).toBeNull();
    expect(requests()).toBeGreaterThan(0);
  });

  it("switched off in Settings, no chat shows the phone button", async () => {
    const d = seed(); d.settings.phoneOn = false;
    await mount(d);
    expect(q('[aria-label^="In-chat phone"]')).toBeNull();
    expect(byLabel("In-chat phone, off")).toBeNull();
  });

  it("turning the phone on from Off shows the card, which sets the phone up", async () => {
    const d = notSetUp(); d.chats[0].handset.level = "off";
    await mount(d);
    await click(byLabel("In-chat phone, off"));
    expect(q('[data-testid="phone"]')).toBeNull();
    expect(requests()).toBe(0);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent.includes("Turn phone on")));
    expect(chat().handset.level).toBe("light");
    expect(q('[data-testid="phone-setup"]')).toBeTruthy();
    expect(requests()).toBeGreaterThan(0);
  });
});

describe("no updates card", () => {
  it("the chat shows no \"Phone: N updates\" card, on or off", async () => {
    await mount(clocked());
    expect(q('[data-testid="phone-updates"]')).toBeNull();
  });
});

describe("no time on chat messages", () => {
  it("shows no in-world time by the name, on or off", async () => {
    await mount(clocked());
    expect(q("[data-wt]")).toBeNull();
  });

  it("shows nothing while the phone is off", async () => {
    const d = clocked(); d.chats[0].handset.level = "off";
    await mount(d);
    expect(q("[data-wt]")).toBeNull();
  });

  it("a message sent with the phone set up is stamped with the phone's now", async () => {
    await mount(clocked());
    const box = document.querySelector("textarea");
    await type(box, "On my way");
    await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await flush();
    const sent = chat().messages.find((m) => m.content === "On my way");
    expect(sent, "sent message").toBeTruthy();
    expect(sent.wt).toBe(120);
  });

  it("no \"later\" caption under the transcript, however far the phone ran", async () => {
    const d = clocked();
    d.chats[0].handset.clock = { ...d.chats[0].handset.clock, min: 1750 };
    await mount(d);
    expect(q('[data-testid="phone-time-gap"]')).toBeNull();
  });

  it("before the phone is set up, nothing is stamped or shown", async () => {
    const d = notSetUp(clocked());
    await mount(d);
    expect(q("[data-wt]")).toBeNull();
  });
});

describe("the story and the phone, linked", () => {
  it("under a message, a chip says what landed on the phone with it; tapping opens the phone", async () => {
    await mount();
    const chip = q('#msg-m2 [data-testid="phone-chip"]');
    expect(chip.textContent).toBe("phone · 2 posts · text from Mira");
    expect(q('#msg-m1 [data-testid="phone-chip"]')).toBeNull();
    expect(q('#msg-m0 [data-testid="phone-chip"]').textContent).toBe("phone · 1 post");
    await click(chip);
    expect(q('[data-testid="phone"]')).toBeTruthy();
  });

  it("no chips while the phone is off", async () => {
    const d = seed(); d.chats[0].handset.level = "off";
    await mount(d);
    expect(q('[data-testid="phone-chip"]')).toBeNull();
  });

  it("a <phone> tag in a reply is drawn as a card, not as raw text; tapping a text opens Messages", async () => {
    const d = seed();
    d.chats[0].messages[2].content = 'Her phone lights up. <phone kind="text" from="Bea">u coming tonight??</phone> She ignores it.';
    await mount(d);
    const card = q('#msg-m2 [data-testid="phone-tag"]');
    expect(card.dataset.kind).toBe("text");
    expect(card.textContent).toContain("Bea");
    expect(card.textContent).toContain("u coming tonight??");
    expect(q("#msg-m2").textContent).not.toContain("<phone");
    expect(q("#msg-m2").textContent).toContain("She ignores it.");
    await click(card);
    expect(q('[data-route="messages"]')).toBeTruthy();
  });
});
