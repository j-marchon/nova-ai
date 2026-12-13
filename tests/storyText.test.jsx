// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { tavernRegex } from "../src/lib/tavern.js";
import { PlayDock, PlayPart, SILENT, StoryText } from "../src/pages/chat/StoryText.jsx";
import { MessageRow } from "../src/pages/chat/MessageRow.jsx";
import { fallbackSpec, openPlays, storyParts } from "../src/lib/play.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const q = (s) => host.querySelector(s);
const qa = (s) => [...host.querySelectorAll(s)];
const click = async (el) => { expect(el, "element").toBeTruthy(); await act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true }))); };
const look = { display: null };
const actions = () => ({ picOf: vi.fn(() => null), openPhone: vi.fn(), playPick: vi.fn(), playQte: vi.fn(), playBuy: vi.fn() });
const draw = async (m, props) => { await act(async () => root.render(<StoryText m={{ id: "m", role: "assistant", ...m }} look={look} {...props} />)); };
/* the play area's cards for a message, as PlayDock draws them */
const MOVES = ["choice", "game", "qte", "shop", "actions"];
const play = async (m, { actions: a, live = true } = {}) => {
  const msg = { id: "m", role: "assistant", ...m };
  const parts = storyParts(msg.content).filter((p) => MOVES.includes(p.type));
  await act(async () => root.render(<>{parts.map((p) => <PlayPart key={p.key} m={msg} part={p} actions={a} live={live} />)}</>));
};
/* a whole message row, as a chat with voices draws it; any action not given does nothing */
const row = async (content, { acts = {}, rowLook = look, role = "assistant" } = {}) => {
  const proxy = new Proxy(acts, { get: (o, k) => o[k] || (() => null) });
  await act(async () => root.render(<MessageRow m={{ id: "m", role, content }} depth={0} look={rowLook} avSrc={null} avName="Harbour" label="Harbour" voiced actions={proxy} />));
};

beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe("stats under the turn", () => {
  it("each person who changed, the persona first, with every change and where it stands; a stat at its limit stands out", async () => {
    const openStats = vi.fn((name) => () => name);
    const turn = [
      { who: "Ana", you: true, changes: [{ thing: "Lust", n: -12, now: 38, stat: true }, { thing: "Rope", n: 1, now: 1 }] },
      { who: "Tom", changes: [{ thing: "Stress", n: 7, now: 100, stat: true, peak: true }] },
    ];
    const proxy = new Proxy({ openStats }, { get: (o, k) => o[k] || (() => null) });
    await act(async () => root.render(<MessageRow m={{ id: "m", role: "assistant", content: '**Tom:** "Enough!"\n<gain who="Tom">7 Stress</gain>' }} depth={0} look={look} avSrc={null} avName="Harbour" label="Harbour" voiced actions={proxy} turn={turn} />));
    expect(qa('[data-testid="turn-stats"] li').map((e) => e.dataset.who)).toEqual(["Ana", "Tom"]);
    expect(qa('[data-testid="play-effect"]').map((e) => e.textContent)).toEqual(["12 Lust→ 38", "Rope", "Stress 100, at its peak"]);
    expect(qa('[data-limit="peak"]').length).toBe(1);
    expect(q("[data-voice]").textContent).not.toContain("Stress");
    await click(q('[data-who="Ana"] button'));
    expect(openStats).toHaveBeenCalledWith("");
  });
});

describe("voices apart", () => {
  it("a reply with several speakers is one bubble per voice, each with its name", async () => {
    const picOf = vi.fn(() => null);
    await row("The bar is loud.\n\n**Tom:** \"Here.\"\n\n**Aiko:** \"Coming!\"", { acts: { picOf } });
    expect(qa("[data-voice]").map((e) => e.dataset.voice)).toEqual(["", "Tom", "Aiko"]);
    expect(qa(".nv-voice .nv-msg-label").map((e) => e.textContent)).toEqual(["Tom", "Aiko"]);
    expect(host.textContent).not.toContain("**");
    expect(picOf).toHaveBeenCalledWith("Tom");
  });
  it("one person speaking alone still gets their own bubble and name", async () => {
    await row("**Tom:** \"Just me.\"");
    expect(qa("[data-voice]").map((e) => e.dataset.voice)).toEqual(["Tom"]);
  });
  it("a preset that draws HTML still gets one bubble per voice", async () => {
    const display = tavernRegex([{ scriptName: "Tint", findRegex: "/Here/g", replaceString: "<b>Here</b>", placement: [2], markdownOnly: true }], "display");
    await row("The set is quiet.\n\n**Tom:** \"Here.\"\n\n**Aiko:** \"Coming!\"", { rowLook: { display } });
    expect(qa("[data-voice]").map((e) => e.dataset.voice)).toEqual(["", "Tom", "Aiko"]);
    expect(q("[data-voice='Tom'] b")?.textContent).toBe("Here");
  });
  it("in a played universe a voice's picture and name open their stats", async () => {
    const open = vi.fn();
    const openStats = vi.fn((name) => () => open(name));
    await row("**Tom:** \"Here.\"", { acts: { openStats } });
    await click(q("[data-voice='Tom'] [data-testid='voice-stats']"));
    expect(open).toHaveBeenCalledWith("Tom");
  });
  it("a plain reply stays plain", async () => {
    await draw({ content: "Just one voice." }, { actions: actions() });
    expect(q("[data-voice]")).toBeNull();
  });
});

describe("the play area", () => {
  const CHOICE = '<choice title="The guard"><option>Talk</option><option remember="Bo will remember that.">Run</option></choice>';
  it("a choice can be taken once; older ones say the moment passed", async () => {
    const a = actions();
    await play({ content: `He waits. ${CHOICE}` }, { actions: a });
    const opts = qa("[data-option]");
    expect(opts.map((b) => b.textContent)).toEqual(["Talk", "Run"]);
    await click(opts[1]);
    expect(a.playPick).toHaveBeenCalledWith(expect.objectContaining({ id: "m" }), expect.any(String), { text: "Run", remember: "Bo will remember that." }, expect.objectContaining({ kind: "choice" }));
    const key = a.playPick.mock.calls[0][1];
    await play({ content: `He waits. ${CHOICE}`, played: { [key]: "Run" } }, { actions: a });
    expect(qa("[data-option]").every((b) => b.disabled)).toBe(true);
    expect(q('[data-testid="play-remember"]').textContent).toBe("Bo will remember that.");
    await play({ content: CHOICE }, { actions: a, live: false });
    expect(host.textContent).toContain("The moment passed.");
  });
  it("a timed choice takes the default (or silence) when the bar runs out", async () => {
    vi.useFakeTimers();
    const a = actions();
    await play({ content: '<choice timer="3"><option>A</option><option>B</option></choice>' }, { actions: a });
    await act(async () => { vi.advanceTimersByTime(3200); });
    expect(a.playPick).toHaveBeenCalledWith(expect.anything(), expect.any(String), { text: SILENT, silent: true }, expect.anything(), true);
  });
  it("a quick-time event is won by tapping enough times, lost when time runs out", async () => {
    vi.useFakeTimers();
    const a = actions();
    await play({ content: '<qte time="5" taps="3">Duck!</qte>' }, { actions: a });
    for (let i = 0; i < 3; i++) await click(q('[data-testid="play-qte-tap"]'));
    expect(a.playQte).toHaveBeenCalledWith(expect.anything(), expect.any(String), true, expect.objectContaining({ label: "Duck!" }));
    const b = actions();
    await play({ content: '<qte time="2" taps="9">Jump!</qte>' }, { actions: b });
    await act(async () => { vi.advanceTimersByTime(2300); });
    expect(b.playQte).toHaveBeenCalledWith(expect.anything(), expect.any(String), false, expect.anything());
  });
  it("a shop's Buy and next actions are in the play area; pop-ups stay in the story, gains and losses go under the turn", async () => {
    const a = actions();
    const content = '<shop name="Stall" currency="Gold"><item price="5">Rope</item></shop><gain>20 Gold</gain><lose>10 Health</lose><popup title="Found">A key</popup><actions><action>Leave</action></actions>';
    await draw({ content }, { actions: a });
    expect(q('[data-testid="play-popup"]').textContent).toContain("A key");
    expect(q('[data-testid="play-shop"]')).toBeNull();
    expect(qa('[data-testid="play-effect"]')).toEqual([]);
    await play({ content }, { actions: a });
    await click(q('[data-testid="play-buy"]'));
    expect(a.playBuy).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: "Stall", currency: "Gold" }), { name: "Rope", price: 5, note: "" });
    await click(q('[data-testid="play-actions"] button'));
    expect(a.playPick).toHaveBeenCalledWith(expect.anything(), expect.any(String), { text: "Leave" }, expect.objectContaining({ kind: "actions" }));
  });
  it("while streaming nothing can be played and half a tag never shows", async () => {
    await draw({ content: 'Run! <choice title="x"><option>A</opt' }, { actions: actions(), streaming: true });
    expect(host.textContent).toBe("Run!");
    await draw({ content: 'Run! <game verb="crack" title="x' }, { actions: actions(), streaming: true });
    expect(host.textContent).toBe("Run!");
  });
  it("the dock holds the newest reply's moves and folds away to read", async () => {
    const m = { id: "m", role: "assistant", content: `Go. ${CHOICE}` };
    await act(async () => root.render(<PlayDock open={openPlays([m])} actions={actions()} busy={false} />));
    expect(q('[data-testid="play-dock"]').textContent).toContain("The guard");
    expect(qa("[data-option]")).toHaveLength(2);
    await click(q('[data-testid="play-dock-fold"]'));
    expect(q('[data-testid="play-dock"] > div').hidden).toBe(true);
    await act(async () => root.render(<PlayDock open={null} actions={actions()} busy={false} />));
    expect(q('[data-testid="play-dock"]')).toBeNull();
  });
  it("a reply's moves are never in its bubble; a reply that is only a move has no bubble", async () => {
    await row(`**Tom:** "Well?"\n${CHOICE}`);
    expect(qa("[data-option]")).toEqual([]);
    expect(qa("[data-voice]").map((e) => e.dataset.voice)).toEqual(["Tom"]);
    await row('<game verb="crack" title="Door"/>', { acts: {} });
    expect(q(".nv-msg")).toBeNull();
  });
});

describe("games", () => {
  const GAME = '<game verb="crack" title="Cellar door" stakes="Down before the guard turns" win="20 Gold"/>';
  const SPEC = fallbackSpec(storyParts(GAME)[0], { cast: ["Mia"] });
  const withSpec = (content, spec = SPEC) => ({ content, games: { [storyParts(content).find((p) => p.type === "game").key]: spec } });

  it("an attempt asks for its game as soon as it shows, and plays it in the sandboxed game page once designed", async () => {
    const a = { ...actions(), designGame: vi.fn(), gameCast: () => [], you: () => "Ana" };
    await play({ content: `It is locked. ${GAME}` }, { actions: a });
    expect(q('[data-testid="play-game"]').textContent).toContain("Down before the guard turns");
    expect(a.designGame).toHaveBeenCalledWith(expect.objectContaining({ id: "m" }), storyParts(GAME)[0].key, false);
    expect(q('[data-testid="play-game-start"]').disabled).toBe(true);
    expect(q('[data-testid="play-game-start"]').textContent).toBe("Building the game…");
    await play(withSpec(`It is locked. ${GAME}`), { actions: a });
    expect(a.designGame).toHaveBeenCalledTimes(1);
    expect(q('[data-testid="play-redesign"]')).toBeTruthy();
    await click(q('[data-testid="play-redesign"]'));
    expect(a.designGame).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), true);
    await click(q('[data-testid="play-game-start"]'));
    const f = q('[data-testid="play-kit"]');
    expect(f.getAttribute("src")).toBe("/game.html");
    expect(f.getAttribute("sandbox")).toBe("allow-scripts");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
  it("it can be rolled for or left to the story instead", async () => {
    const a = { ...actions(), designGame: vi.fn(), playGame: vi.fn(), playStory: vi.fn() };
    await play(withSpec(GAME), { actions: a });
    await click(q('[data-testid="play-roll-for-it"]'));
    expect(a.playGame).toHaveBeenCalledWith(expect.anything(), expect.any(String), expect.any(Boolean), expect.objectContaining({ title: "Cellar door" }), { said: "left it to chance" });
    await click(q('[data-testid="play-story"]'));
    expect(a.playStory).toHaveBeenCalledWith(expect.objectContaining({ id: "m" }), expect.any(String), expect.objectContaining({ verb: "crack" }));
  });
  it("a played or past game leaves the play area; its result is the persona's turn, a check or a cross", async () => {
    await play({ content: GAME, played: { [storyParts(GAME)[0].key]: "won" } }, { actions: actions() });
    expect(q('[data-testid="play-game"]')).toBeNull();
    await play({ content: GAME }, { actions: actions(), live: false });
    expect(q('[data-testid="play-game"]')).toBeNull();
    await act(async () => root.render(<MessageRow m={{ id: "u", role: "user", content: "*Ana fails: Cellar door (picked the wrong pin).*", outcome: { won: false, title: "Cellar door", said: "picked the wrong pin" } }} depth={0} look={look} avSrc={null} avName="Ana" label="Ana" actions={new Proxy({}, { get: () => () => null })} />));
    const o = q('[data-testid="play-outcome"]');
    expect(o.dataset.won).toBe("0");
    expect(o.textContent).toBe("Cellar doorFailedpicked the wrong pin");
    expect(o.querySelector('[aria-label="Failed"]')).toBeTruthy();
    expect(q(".nv-msg")).toBeNull();
  });
  it("a game's ending, changes and moments come back checked, and show on the stage before the turn goes", async () => {
    vi.useFakeTimers();
    const a = { ...actions(), designGame: vi.fn(), playGame: vi.fn(), gameCast: () => [], you: () => "Ana" };
    await play(withSpec(GAME), { actions: a });
    await click(q('[data-testid="play-game-start"]'));
    const f = q('[data-testid="play-kit"]');
    const data = { nova: 1, type: "end", won: null, said: "half of them", ending: "The door, ajar", notes: ["Mia saw the slip", 4],
      changes: [{ thing: "Health", n: -6 }, { thing: "Trust", n: 5, who: "Mia" }, { thing: "", n: 3 }, { thing: "Gold", n: "lots" }] };
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { source: f.contentWindow, data })); });
    const stamp = q('[data-testid="play-stamp"]');
    expect(stamp.dataset.won).toBe("mixed");
    expect(stamp.textContent).toContain("The door, ajar");
    expect(stamp.textContent).toContain("Mia +5 Trust");
    expect(a.playGame).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(2500); });
    expect(a.playGame.mock.calls[0][2]).toBe(null);
    expect(a.playGame.mock.calls[0][4]).toEqual({ said: ["half of them"], ending: "The door, ajar", changes: [{ thing: "Health", n: -6, who: "" }, { thing: "Trust", n: 5, who: "Mia" }], notes: ["Mia saw the slip"] });
  });
  it("a finished game stays in the chat with its ending and moments, and can be played again for nothing", async () => {
    const part = { ...storyParts('<game verb="crack" title="Runes"/>')[0], spec: fallbackSpec({ verb: "crack", title: "Runes", win: [], lose: [] }) };
    const acts = { gamePart: () => part, gameCast: () => [], you: () => "Ana", gameStats: () => null };
    await act(async () => root.render(<MessageRow m={{ id: "u", role: "user", content: "*Ana succeeds.*", outcome: { won: true, title: "Runes", ending: "The seal breaks", said: "traced all five", notes: ["Mia gasped"], mid: "a", key: part.key } }} depth={0} look={look} avSrc={null} avName="Ana" label="Ana" actions={new Proxy(acts, { get: (t, k) => t[k] || (() => null) })} />));
    const o = q('[data-testid="play-outcome"]');
    expect(o.dataset.won).toBe("1");
    expect(o.textContent).toContain("The seal breaks");
    expect(o.textContent).toContain("Mia gasped");
    expect(q('[data-testid="play-kit"]')).toBeNull();
    await click(q('[data-testid="play-again"]'));
    expect(q('[data-testid="play-kit"]')).toBeTruthy();
    expect(o.textContent).toContain("nothing changes");
  });
  it("a gauge is drawn as a meter", async () => {
    await draw({ content: 'The fuse burns. <bar label="Fuse" value="30" max="120"/>' }, { actions: actions() });
    const bar = q('[data-testid="play-bar"]');
    expect(bar.getAttribute("role")).toBe("meter");
    expect(bar.getAttribute("aria-valuenow")).toBe("30");
    expect(bar.textContent).toContain("30 / 120");
  });
});
