import { describe, expect, it } from "vitest";
import { PLAY_RULES, amountOf, movesWaiting, openPlays, playNews, playNote, playOf, playState, playTurnId, stateLine, storyParts, tagKey } from "../src/lib/play.js";
import { manyVoices, splitVoices } from "../src/lib/storyVoice.js";
import { replySpeakers, scopeNote, scopeOf } from "../src/lib/scope.js";
import { sceneRequest, worldSceneRequest } from "../src/lib/memory.js";

const uni = (play) => ({ id: "u", name: "Harbour", characters: [], ...(play === undefined ? {} : { play }) });
const reply = (content, extra = {}) => ({ id: Math.random().toString(36).slice(2), role: "assistant", content, ...extra });

describe("storyParts", () => {
  it("reads every kind of play tag, in order, around the prose", () => {
    const text = 'The guard blocks the door.\n<choice title="The guard" timer="8"><option>"Let me through."</option><option remember="Bo will remember that.">*Shove past him.*</option><option default>Wait.</option></choice>\n' +
      '<qte time="4" taps="6">Duck!</qte><shop name="Mara\'s stall" currency="Gold"><item price="15" note="hemp">Rope</item><item price="0">Map</item></shop>' +
      '<gain>20 Gold</gain><lose>Health 10</lose><popup title="New place">The docks</popup><actions><action>Look around</action><action>Leave</action></actions>';
    const p = storyParts(text);
    expect(p.map((x) => x.type)).toEqual(["text", "choice", "text", "qte", "shop", "gain", "lose", "popup", "actions"].filter((t, i) => !(t === "text" && i === 2)));
    const choice = p.find((x) => x.type === "choice");
    expect(choice).toMatchObject({ title: "The guard", timer: 8 });
    expect(choice.options).toEqual([{ text: '"Let me through."' }, { text: "*Shove past him.*", remember: "Bo will remember that." }, { text: "Wait.", fallback: true }]);
    expect(p.find((x) => x.type === "qte")).toMatchObject({ label: "Duck!", time: 4, taps: 6 });
    expect(p.find((x) => x.type === "shop").items).toEqual([{ name: "Rope", price: 15, note: "hemp" }, { name: "Map", price: 0, note: "" }]);
    expect(p.find((x) => x.type === "lose")).toMatchObject({ n: 10, thing: "Health" });
    expect(p.find((x) => x.type === "actions").list).toEqual(["Look around", "Leave"]);
    expect(choice.key).toBe(tagKey(text.match(/<choice[\s\S]*?<\/choice>/)[0]));
  });
  it("drops what cannot be read, and holds back a tag still being written", () => {
    expect(storyParts("<choice><option>only one</option></choice>Hi")).toEqual([{ type: "text", text: "Hi" }]);
    expect(storyParts('Run. <choice title="x"><option>A</option>', { streaming: true })).toEqual([{ type: "text", text: "Run. " }]);
    expect(storyParts("Run. <cho", { streaming: true })).toEqual([{ type: "text", text: "Run. " }]);
  });
  it("amountOf reads counts either side, and one by default", () => {
    expect(amountOf("20 Gold")).toEqual({ n: 20, thing: "Gold" });
    expect(amountOf("Gold +1,200")).toEqual({ n: 1200, thing: "Gold" });
    expect(amountOf("Rope")).toEqual({ n: 1, thing: "Rope" });
    expect(amountOf("Torch ×3")).toEqual({ n: 3, thing: "Torch" });
    expect(amountOf("")).toBeNull();
  });
});

describe("playState", () => {
  const play = { currency: "Gold", start: 50, stats: "Health 100", items: "Torch" };
  it("folds the start and every visible gain, loss and purchase; stats and money never go below zero", () => {
    const msgs = [
      reply("<gain>20 Gold</gain> <lose>30 Health</lose> <gain>Rope</gain>"),
      { id: "b", role: "system", content: "*Ana buys Map.*", play: [{ thing: "Gold", n: -15 }, { thing: "Map", n: 1 }] },
      reply("<lose>500 Health</lose>"),
      reply("<gain>99 Gold</gain>", { hidden: true }),
    ];
    const s = playState(uni(play), msgs);
    expect(s.currency).toEqual({ name: "Gold", n: 55 });
    expect(s.stats).toEqual([{ name: "Health", n: 0 }]);
    expect(s.items.map((i) => i.name)).toEqual(["Torch", "Rope", "Map"]);
    expect(stateLine(s)).toBe("55 Gold · Health 0 · Torch, Rope, Map");
  });
  it("a swipe or a deleted message changes the state with it (nothing is stored)", () => {
    expect(playState(uni(play), []).currency.n).toBe(50);
  });
  it("a shop's currency counts as money even when the universe names none", () => {
    const s = playState(uni({}), [reply('<shop currency="Credits"><item price="5">Chip</item></shop><gain>10 Credits</gain>')]);
    expect(s.currency).toEqual({ name: "Credits", n: 10 });
    expect(s.items).toEqual([]);
  });
  it("play is on unless turned off; the rules and the note follow it", () => {
    expect(playOf(uni()).on).toBe(true);
    expect(playOf(uni({ on: false })).on).toBe(false);
    expect(playOf(null).on).toBe(false);
    expect(PLAY_RULES("Ana", playOf(uni(play)))).toMatch(/<choice title=.*never pick for Ana/s);
    expect(playNote(uni(play), [], "Ana")).toBe("[Ana has: 50 Gold · Health 100 · Torch. Costs and rewards follow from this; Ana cannot spend what they do not have.]");
    expect(playNote(uni({ on: false }), [], "Ana")).toBe("");
  });
});

describe("the universe hub", () => {
  const CHOICE = '<choice><option>A</option><option>B</option></choice>';
  it("the newest reply's open cards, past purchases; played ones drop out, a shop never waits", () => {
    const m = reply(`Go. ${CHOICE}<shop currency="Gold"><item price="5">Rope</item></shop>`);
    const buy = { id: "b", role: "system", content: "*buys*", play: [{ thing: "Gold", n: -5 }, { thing: "Rope", n: 1 }] };
    const msgs = [reply("old <actions><action>x</action><action>y</action></actions>"), m, buy];
    expect(playTurnId(msgs)).toBe(m.id);
    const open = openPlays(msgs);
    expect(open.parts.map((p) => p.type)).toEqual(["choice", "shop"]);
    expect(movesWaiting(open)).toBe(1);
    const key = open.parts[0].key;
    expect(movesWaiting(openPlays([{ ...m, played: { [key]: "A" } }]))).toBe(0);
    expect(openPlays([m, { id: "u", role: "user", content: "hi" }])).toBeNull();
  });
  it("news lists gains, losses, moments and purchases, newest first", () => {
    const msgs = [reply('<gain>20 Gold</gain><popup title="Found">A key</popup>'), { id: "b", role: "system", content: "", play: [{ thing: "Gold", n: -5 }, { thing: "Rope", n: 1 }] }];
    expect(playNews(msgs).map((n) => `${n.kind}:${n.text}`)).toEqual(["gain:Rope", "lose:5 Gold", "popup:A key", "gain:20 Gold"]);
    expect(playNews(msgs, 2)).toHaveLength(2);
  });
  it("a universe chat is a Scope chat unless Scope was turned off; its prompt carries the scene rules once", () => {
    expect(scopeOf({ kind: "universe" }).mode).toBe("auto");
    expect(scopeOf({ kind: "universe", scope: { mode: "off" } }).mode).toBe("off");
    expect(scopeOf({}).mode).toBe("off");
    const note = scopeNote({ scope: scopeOf({ kind: "universe" }), universe: { name: "Harbour" }, userName: "Ana" });
    expect(note).not.toContain("Hand-off");
    const { system } = worldSceneRequest({ messages: [], userName: "Ana", worldName: "Harbour", characters: [{ name: "Bo" }] });
    expect(system).toContain("[Name: appearance, clothing, state, what they want right now, what they know that others don't.]");
  });
});

describe("voices", () => {
  it("splitVoices keeps the order, takes both label styles and narration before the first label", () => {
    const text = "Rain on the glass.\n\n**Tom:** \"Here.\"\n*He waves.*\n\n**Aiko**: \"Coming!\"\n\n**Tom:** \"Hurry.\"";
    expect(splitVoices(text)).toEqual([
      { name: null, text: "Rain on the glass." },
      { name: "Tom", text: "\"Here.\"\n*He waves.*" },
      { name: "Aiko", text: "\"Coming!\"" },
      { name: "Tom", text: "\"Hurry.\"" },
    ]);
    expect(manyVoices(text)).toBe(true);
    expect(manyVoices("**Tom:** alone")).toBe(false);
    expect(replySpeakers(text)).toEqual(["Tom", "Aiko"]);
  });
  it("the scope note carries the preset's scene rules", () => {
    const note = scopeNote({ scope: scopeOf({ scope: { mode: "auto" } }), character: { name: "Mira" }, userName: "Ana" });
    expect(note).toContain("Hand-off: stop where Ana would naturally answer");
    expect(note).toContain("One question at a time");
    expect(note).toContain("Two people never sound alike.");
  });
  it("the tracker keeps one line per main character in a Scope chat", () => {
    const { system } = sceneRequest({ messages: [], userName: "Ana", charName: "Mira, Tom", people: ["Mira", "Tom"] });
    expect(system).toContain("[Mira: here or elsewhere (where)");
    expect(system).toContain("[Tom: here or elsewhere (where)");
    expect(sceneRequest({ messages: [], userName: "Ana", charName: "Mira" }).system).toContain("[Mira: current appearance, clothing, state.]");
  });
});
