// @vitest-environment jsdom
/* The World UI of a universe chat: no strip over the message box, the
   World tab of its menu (now, places, where everyone is, lately, narrate) and "Go here",
   which adds a narrator line and starts one ordinary reply. The network is
   a fake model; a held reply stays running until it is let go. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { IDBFactory } from "fake-indexeddb";
import { ChatPage } from "../src/pages/ChatPage.jsx";
import { emptyData } from "../src/lib/data.js";
import { clearActivity } from "../src/lib/activity.js";
import { resetStorageForTests } from "../src/lib/storage.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(HTMLMediaElement.prototype, { play: () => Promise.resolve(), pause() {}, load() {} });

let root, host, requests, hold, held;

const isSide = (body) => /You keep the (?:tracker|long-term memory|cast list)|You read .*(?:character card|list the other people)/.test(body.messages?.[0]?.content || "");
const replies = () => requests.filter((r) => r.stream === true && !isSide(r));
const sentText = (r) => r.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");

function fakeFetch(url, init = {}) {
  const body = init.body ? JSON.parse(init.body) : {};
  requests.push(body);
  if (body.stream === false) {
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "Note" } }], usage: {} }), { status: 200 }));
  }
  const frames = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: "The scene moves." } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`,
    "data: [DONE]\n\n",
  ];
  const stream = new ReadableStream({
    start(c) {
      const go = () => { for (const f of frames) c.enqueue(new TextEncoder().encode(f)); c.close(); };
      if (hold && !isSide(body)) {
        held.push(go);
        init.signal?.addEventListener("abort", () => { try { c.error(new DOMException("Stopped", "AbortError")); } catch { /* closed */ } }, { once: true });
      } else go();
    },
  });
  return Promise.resolve(new Response(stream, { status: 200 }));
}

const flush = async () => {
  for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetStorageForTests();
  clearActivity();
  requests = [];
  hold = false;
  held = [];
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  globalThis.cancelAnimationFrame = (t) => clearTimeout(t);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  for (const go of held) go();
  await flush();
  act(() => { root.unmount(); clearActivity(); });
  host.remove();
  vi.unstubAllGlobals();
});

const NOTE = "[Monday, 3 May | evening | The Mill | rain, 9°C]\n\n[Here: Rook at the stove, Ana by the door.]\n[Ana: wet coat.]\n\n[Elsewhere:\n- Lena: at the Old Bridge, waiting for the ferry]\n\n[Happening: a lantern moves along the river path.]\n\n[IMPORTANT STRINGS: none]";

const universe = {
  id: "u1", name: "Vale", story: "A valley.", rules: "", greetings: [],
  characters: [{ id: "rk", name: "Rook" }, { id: "ln", name: "Lena" }, { id: "ot", name: "Otto" }],
  locations: [
    { id: "l1", name: "The Mill", description: "A wet old mill by the river." },
    { id: "l2", name: "Old Bridge", description: "Stone, and a ferry below." },
  ],
};

const uniChat = (extra = {}) => ({
  id: "uu", kind: "universe", universeId: "u1", personaId: "", createdAt: 1, updatedAt: 1,
  messages: [
    { id: "m0", role: "assistant", content: "Rain on the mill roof." },
    { id: "m1", role: "user", content: "I knock." },
    { id: "m2", role: "assistant", content: "Rook opens the door." },
  ],
  ...extra,
});

function seed(chats) {
  const d = JSON.parse(JSON.stringify(emptyData));
  d.username = "Ana";
  d.settings.providers[0].key = "sk-test";
  d.settings.providers[0].model = "test-model";
  d.settings.sceneEvery = 0;
  d.characters = [{ id: "c1", name: "Mira", description: "A thief.", personality: "", greetings: [], firstMessage: "", avatar: "" }];
  d.universes = [universe];
  d.chats = chats;
  return d;
}

function Harness({ initial, chatId }) {
  const [data, setData] = useState(initial);
  const update = (p) => setData((prev) => (typeof p === "function" ? p(prev) : { ...prev, ...p }));
  Harness.data = data;
  return <ChatPage data={data} chatId={chatId} update={update} goBack={() => {}} goSettings={() => {}} />;
}

const mount = async (chats, chatId = "uu") => {
  await act(async () => root.render(<Harness initial={seed(chats)} chatId={chatId} />));
  await flush();
};
const click = async (el) => {
  expect(el, "element to click").toBeTruthy();
  await act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await flush();
};
const sheet = () => document.body.querySelector('[role="dialog"][aria-label="Vale"]');
const tab = (id) => document.body.querySelector(`[role="dialog"] [data-tab="${id}"]`);
const openHub = async () => {
  await click(host.querySelector('[aria-label="More options"]'));
  await click([...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Stats and world")));
};
/* the World tab of the universe menu (in the + menu) */
const openWorld = async () => {
  await openHub();
  await click(tab("world"));
};
const place = (name) => sheet().querySelector(`[data-place="${name}"]`);
const person = (name) => [...sheet().querySelectorAll("button[aria-pressed]")].find((b) => b.querySelector("p")?.textContent === name);
const leads = async (name) => {
  await openWorld();
  const on = person(name).getAttribute("aria-pressed");
  await click(document.body.querySelector('[role="dialog"] [aria-label="Close"]'));
  return on;
};
const stripChip = (name) => [...host.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent.trim() === name);
const chat = () => Harness.data.chats.find((c) => c.id === "uu");

describe("no strip in a universe", () => {
  it("has no chips over the message box: the world and who leads are in the menu", async () => {
    await mount([uniChat({ scene: { text: NOTE, lastId: "m2" } })]);
    expect(host.querySelector('button[aria-label^="World:"]')).toBeNull();
    expect(stripChip("Narrator")).toBeUndefined();
    await openWorld();
    expect(sheet().textContent).toContain("The Mill · Monday, 3 May, evening");
  });

  it("a character chat keeps its strip", async () => {
    const k = {
      id: "k1", kind: "character", characterId: "c1", personaId: "", createdAt: 1, updatedAt: 1,
      scope: { mode: "manual", carry: false, cardScanned: true, cast: [{ id: "t", name: "Tom", description: "A guard." }] },
      messages: [{ id: "m0", role: "assistant", content: "Evening." }],
    };
    await mount([k], "k1");
    expect(stripChip("Tom")).toBeTruthy();
  });
});

describe("World sheet", () => {
  it("lists places, people and the latest happenings, without entries whose message is gone", async () => {
    const log = [
      { id: "w1", text: "A cart overturns by the bridge.", anchor: { id: "m0", swipe: 0 } },
      { id: "w2", text: "Deleted news.", anchor: { id: "gone", swipe: 0 } },
      { id: "w3", text: "A lantern moves along the river path.", anchor: { id: "m2", swipe: 0 } },
    ];
    await mount([uniChat({ scene: { text: NOTE, lastId: "m2" }, world: { log } })]);
    await openWorld();
    const s = sheet();
    expect(s).toBeTruthy();
    expect(s.textContent).toContain("The Mill · Monday, 3 May, evening");
    expect(s.textContent).toContain("rain, 9°C");
    expect(s.textContent).toContain("Rook at the stove, Ana by the door.");

    /* places: the current one marked, the other one can be gone to */
    expect(place("The Mill").dataset.here).toBe("1");
    expect(place("The Mill").textContent).toContain("A wet old mill by the river.");
    expect(place("The Mill").querySelector('[aria-label="Go to The Mill"]')).toBeNull();
    expect(place("Old Bridge").dataset.here).toBeUndefined();
    expect(place("Old Bridge").querySelector('[aria-label="Go to Old Bridge"]')).toBeTruthy();

    /* where everyone is */
    expect(person("Rook").textContent).toContain("here");
    expect(person("Lena").textContent).toContain("at the Old Bridge, waiting for the ferry");
    expect(person("Lena").textContent).not.toMatch(/here$/);
    expect(person("Otto").textContent).toBe("Otto");

    /* lately: newest first, the deleted message's entry left out */
    const items = [...s.querySelectorAll("[data-world-log] li")].map((li) => li.textContent);
    expect(items).toEqual(["A lantern moves along the river path.", "A cart overturns by the bridge."]);
  });

  it("says the world is still coming into focus before the first note, and hides Lately", async () => {
    await mount([uniChat()]);
    await openWorld();
    expect(sheet().textContent).toContain("The world comes into focus after a couple of replies.");
    expect(sheet().querySelector("[data-world-log]")).toBeNull();
    expect(place("The Mill").dataset.here).toBeUndefined();
  });

  it("sets a character as the next lead from their row, and toggles the narration", async () => {
    await mount([uniChat({ scene: { text: NOTE, lastId: "m2" } })]);
    await openWorld();
    await click(person("Lena"));
    expect(sheet()).toBeNull();
    expect(await leads("Lena")).toBe("true");
    /* tapping the same row again keeps them as lead */
    await openWorld();
    await click(person("Lena"));
    expect(await leads("Lena")).toBe("true");

    await openWorld();
    const narrate = [...sheet().querySelectorAll('[role="switch"]')].find((b) => b.textContent.includes("Narrate the next reply"));
    expect(narrate.getAttribute("aria-checked")).toBe("false");
    await click(narrate);
    expect(narrate.getAttribute("aria-checked")).toBe("true");
    expect(person("Lena").getAttribute("aria-pressed")).toBe("false");
    await click(narrate);
    expect(narrate.getAttribute("aria-checked")).toBe("false");
  });
});

describe("Go here", () => {
  it("adds a narrator line and starts exactly one narrated reply with the move instruction", async () => {
    await mount([uniChat({ scene: { text: NOTE, lastId: "m2" } })]);
    /* a character picked to lead does not take over the move */
    await openWorld();
    await click(person("Rook"));
    await openWorld();
    await click(place("Old Bridge").querySelector('[aria-label="Go to Old Bridge"]'));
    expect(sheet()).toBeNull();
    const msgs = chat().messages;
    const line = msgs.find((m) => m.content === "*Ana heads to Old Bridge.*");
    expect(line).toMatchObject({ role: "system", speaker: "Narrator" });
    expect(msgs.indexOf(line)).toBe(3);
    expect(replies()).toHaveLength(1);
    const prompt = sentText(replies()[0]);
    expect(prompt).toContain("Move the scene to Old Bridge: the arrival, who is there and what is going on there right now.");
    expect(prompt).toContain("world narration only");
    expect(prompt).toContain("Ana heads to Old Bridge.");
    expect(prompt).not.toContain("Reply only as Rook");
    expect(msgs.at(-1)).toMatchObject({ role: "assistant", content: "The scene moves." });
    expect(await leads("Rook")).toBe("false");
  });

  it("is disabled while a reply is running", async () => {
    hold = true;
    await mount([uniChat({ scene: { text: NOTE, lastId: "m2" } })]);
    const box = host.querySelector("textarea");
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value").set;
    await act(async () => { setter.call(box, "Hello?"); box.dispatchEvent(new Event("input", { bubbles: true })); });
    await click(host.querySelector('[aria-label="Send"]'));
    expect(replies()).toHaveLength(1);
    await openWorld();
    const go = place("Old Bridge").querySelector('[aria-label="Go to Old Bridge"]');
    expect(go.disabled).toBe(true);
    await click(go);
    expect(replies()).toHaveLength(1);
    expect(chat().messages.some((m) => m.content.includes("heads to"))).toBe(false);
    /* once the reply is in, it can be used */
    for (const g of held.splice(0)) g();
    await flush();
    expect(place("Old Bridge").querySelector('[aria-label="Go to Old Bridge"]').disabled).toBe(false);
  });
});

describe("The play area and the universe menu (in the + menu)", () => {
  it("the newest reply's choice waits above the message box, not in the menu, and taking it plays it", async () => {
    const choice = '<choice title="The door"><option>Knock again</option><option>Leave</option></choice>';
    await mount([uniChat({
      scene: { text: NOTE, lastId: "m2" },
      messages: [
        { id: "m0", role: "assistant", content: "Rain. <gain>5 Coins</gain>" },
        { id: "m1", role: "user", content: "I knock." },
        { id: "m2", role: "assistant", content: `Nobody answers. ${choice}` },
      ],
    })]);
    const dock = () => host.querySelector('[data-testid="play-dock"]');
    expect([...dock().querySelectorAll("[data-option]")].map((b) => b.textContent)).toEqual(["Knock again", "Leave"]);
    /* the reply's bubble holds only its prose */
    expect([...host.querySelectorAll(".nv-msg [data-option]")]).toEqual([]);
    await openHub();
    const hub = () => document.body.querySelector('[data-testid="universe-hub"]');
    expect(tab("moves")).toBeNull();
    expect(hub().querySelector("[data-option]")).toBeNull();
    /* what happened lately is on the World tab */
    await click(tab("world"));
    expect(hub().textContent).toContain("a lantern moves along the river path.");
    expect(hub().querySelector('[data-testid="hub-news"]').textContent).toContain("5 Coins");
    await click(document.body.querySelector('[role="dialog"] [aria-label="Close"]'));
    await click([...dock().querySelectorAll("[data-option]")][1]);
    /* the pick waits in the message box as a card, nothing sent yet */
    expect(host.querySelector('[data-testid="pick-card"]').textContent).toContain("Leave");
    expect(chat().messages.find((m) => m.id === "m2").played).toBeFalsy();
    await click(host.querySelector('button[aria-label="Send"]'));
    expect(chat().messages.find((m) => m.id === "m2").played).toBeTruthy();
    expect(chat().messages.some((m) => m.role === "user" && m.content === "Leave")).toBe(true);
    expect(dock()).toBeNull();
  });
  it("is only in universe chats", async () => {
    await mount([{ id: "cc", kind: "character", characterId: "c1", personaId: "", createdAt: 1, updatedAt: 1, messages: [] }], "cc");
    await click(host.querySelector('[aria-label="More options"]'));
    expect(document.body.textContent).not.toContain("Stats and world");
  });
});
