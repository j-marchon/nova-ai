// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { tavernRegex } from "../src/lib/tavern.js";
import { SILENT, StoryText } from "../src/pages/chat/StoryText.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const q = (s) => host.querySelector(s);
const qa = (s) => [...host.querySelectorAll(s)];
const click = async (el) => { expect(el, "element").toBeTruthy(); await act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true }))); };
const look = { display: null };
const actions = () => ({ picOf: vi.fn(() => null), openPhone: vi.fn(), playPick: vi.fn(), playQte: vi.fn(), playBuy: vi.fn() });
const draw = async (m, props) => { await act(async () => root.render(<StoryText m={{ id: "m", role: "assistant", ...m }} look={look} {...props} />)); };

beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe("voices apart", () => {
  it("a reply with several speakers shows one block per voice, each with its name", async () => {
    const a = actions();
    await draw({ content: "The bar is loud.\n\n**Tom:** \"Here.\"\n\n**Aiko:** \"Coming!\"" }, { actions: a });
    expect(qa("[data-voice]").map((e) => e.dataset.voice)).toEqual(["", "Tom", "Aiko"]);
    expect(qa("[data-voice-name]").map((e) => e.textContent)).toEqual(["Tom", "Aiko"]);
    expect(host.textContent).not.toContain("**");
    expect(a.picOf).toHaveBeenCalledWith("Tom");
  });
  it("a preset that draws HTML still gets one block per voice", async () => {
    const display = tavernRegex([{ scriptName: "Tint", findRegex: "/Here/g", replaceString: "<b>Here</b>", placement: [2], markdownOnly: true }], "display");
    await draw({ content: "The set is quiet.\n\n**Tom:** \"Here.\"\n\n**Aiko:** \"Coming!\"" }, { actions: actions(), look: { display } });
    expect(qa("[data-voice-name]").map((e) => e.textContent)).toEqual(["Tom", "Aiko"]);
  });
  it("a plain reply stays plain", async () => {
    await draw({ content: "Just one voice." }, { actions: actions() });
    expect(q("[data-voice]")).toBeNull();
  });
});

describe("game cards", () => {
  const CHOICE = '<choice title="The guard"><option>Talk</option><option remember="Bo will remember that.">Run</option></choice>';
  it("a choice on the newest message can be taken once; older ones say the moment passed", async () => {
    const a = actions();
    await draw({ content: `He waits. ${CHOICE}` }, { actions: a, live: true });
    const opts = qa("[data-option]");
    expect(opts.map((b) => b.textContent)).toEqual(["Talk", "Run"]);
    await click(opts[1]);
    expect(a.playPick).toHaveBeenCalledWith(expect.objectContaining({ id: "m" }), expect.any(String), { text: "Run", remember: "Bo will remember that." }, expect.objectContaining({ kind: "choice" }));
    const key = a.playPick.mock.calls[0][1];
    await draw({ content: `He waits. ${CHOICE}`, played: { [key]: "Run" } }, { actions: a, live: true });
    expect(qa("[data-option]").every((b) => b.disabled)).toBe(true);
    expect(q('[data-testid="play-remember"]').textContent).toBe("Bo will remember that.");
    await draw({ content: CHOICE }, { actions: a, live: false });
    expect(host.textContent).toContain("The moment passed.");
  });
  it("a timed choice takes the default (or silence) when the bar runs out", async () => {
    vi.useFakeTimers();
    const a = actions();
    await draw({ content: '<choice timer="3"><option>A</option><option>B</option></choice>' }, { actions: a, live: true });
    await act(async () => { vi.advanceTimersByTime(3200); });
    expect(a.playPick).toHaveBeenCalledWith(expect.anything(), expect.any(String), { text: SILENT, silent: true }, expect.anything());
  });
  it("a quick-time event is won by tapping enough times, lost when time runs out", async () => {
    vi.useFakeTimers();
    const a = actions();
    await draw({ content: '<qte time="5" taps="3">Duck!</qte>' }, { actions: a, live: true });
    for (let i = 0; i < 3; i++) await click(q('[data-testid="play-qte-tap"]'));
    expect(a.playQte).toHaveBeenCalledWith(expect.anything(), expect.any(String), true, expect.objectContaining({ label: "Duck!" }));
    const b = actions();
    await draw({ content: '<qte time="2" taps="9">Jump!</qte>' }, { actions: b, live: true });
    await act(async () => { vi.advanceTimersByTime(2300); });
    expect(b.playQte).toHaveBeenCalledWith(expect.anything(), expect.any(String), false, expect.anything());
  });
  it("a shop's Buy, gains and losses, pop-ups and next actions", async () => {
    const a = actions();
    await draw({ content: '<shop name="Stall" currency="Gold"><item price="5">Rope</item></shop><gain>20 Gold</gain><lose>10 Health</lose><popup title="Found">A key</popup><actions><action>Leave</action></actions>' }, { actions: a, live: true });
    await click(q('[data-testid="play-buy"]'));
    expect(a.playBuy).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "Stall", currency: "Gold" }), { name: "Rope", price: 5, note: "" });
    expect(qa('[data-testid="play-effect"]').map((e) => e.textContent)).toEqual(["20 Gold", "10 Health"]);
    expect(q('[data-testid="play-popup"]').textContent).toContain("A key");
    await click(q('[data-testid="play-actions"] button'));
    expect(a.playPick).toHaveBeenCalledWith(expect.anything(), expect.any(String), { text: "Leave" }, expect.objectContaining({ kind: "actions" }));
  });
  it("while streaming nothing can be played and half a tag never shows", async () => {
    await draw({ content: 'Run! <choice title="x"><option>A</opt' }, { actions: actions(), streaming: true });
    expect(host.textContent).toBe("Run!");
  });
});
