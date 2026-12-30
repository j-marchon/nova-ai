// @vitest-environment jsdom
import React, { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeLore, loreReason } from "../src/pages/chat/ChatPanel.jsx";
import { findIn } from "../src/pages/chat/FindBar.jsx";
import { useOpening } from "../src/pages/chat/place.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe("find in chat", () => {
  const messages = [
    { id: "a", content: "She waits at the **café** door." },
    { id: "b", content: "Nothing here." },
    { id: "c", content: "The CAFE is *closed* now." },
    { id: "d" },
  ];
  it("ignores case, accents and the marks of the text", () => {
    expect(findIn(messages, "cafe")).toEqual(["a", "c"]);
    expect(findIn(messages, "the café door")).toEqual(["a"]);
    expect(findIn(messages, "is closed now")).toEqual(["c"]);
    expect(findIn(messages, "  ")).toEqual([]);
  });
});

describe("the entries active this turn", () => {
  const entry = (id, more) => ({ id, comment: id, keys: [], secondaryKeys: [], content: `${id} text.`, enabled: true, order: 100, ...more });
  const books = [{ id: "b", name: "World", entries: [entry("rules", { constant: true }), entry("vale", { keys: ["Vale"] }), entry("sea", { keys: ["harbour"] })] }];
  const chat = { id: "k", messages: [{ id: "m", role: "user", content: "Shall we go to the Vale?" }] };
  it("names each with its reason, and none while lorebooks are off", () => {
    const { active, dropped } = activeLore({ chat, people: { user: "Ana" }, settings: {}, books });
    expect(Object.fromEntries(active.map((e) => [e.label, loreReason(e)]))).toEqual({ rules: "On every turn", vale: 'Because of "Vale"' });
    expect(dropped).toBe(0);
    expect(activeLore({ chat, people: {}, settings: { loreOn: false }, books }).active).toEqual([]);
  });
});

const page = { height: 0 };
const Chat = ({ id = "k", streaming = false, last }) => {
  const ref = useRef(null);
  useOpening(ref, id, streaming);
  return <div ref={(n) => {
    ref.current = n;
    if (n) Object.defineProperty(n, "scrollHeight", { configurable: true, get: () => page.height });
  }}><div>{last && <p data-chat-message="1" data-role={last.role} ref={(n) => { if (n) n.getBoundingClientRect = () => ({ top: last.top }); }} />}</div></div>;
};

describe("opening a chat", () => {
  let host, root, el, grow;
  const show = async (props) => { await act(async () => root.render(<Chat {...props} />)); el = host.firstElementChild; };
  beforeEach(() => {
    page.height = 5000;
    vi.stubGlobal("ResizeObserver", class { constructor(f) { grow = (to) => { page.height = to; f(); }; } observe() {} disconnect() {} });
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it("lands on the last pixel and stays there while late rows and pictures change the height", async () => {
    await show();
    expect(el.scrollTop).toBe(5000);
    grow(5640);
    expect(el.scrollTop).toBe(5640);
  });
  it.each([["wheel", {}], ["streaming", { streaming: true }]])("lets go on %s", async (what, props) => {
    await show();
    if (what === "wheel") el.dispatchEvent(new Event("wheel")); else await show(props);
    grow(5640);
    expect(el.scrollTop).toBe(5000);
  });
  it.each([["assistant", 288], ["user", 5000]])("opens on the first line of a long last message, unless it is yours (%s)", async (role, at) => {
    await show({ last: { role, top: 300 } });
    expect(el.scrollTop).toBe(at);
  });
  it("holds the next chat too", async () => {
    await show();
    el.dispatchEvent(new Event("wheel"));
    page.height = 900;
    await show({ id: "other" });
    expect(el.scrollTop).toBe(900);
  });
});
