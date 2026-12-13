import { describe, expect, it } from "vitest";
import { PLAY_RULES, amountOf, compactGames, hideGameCode, openPlays, playNews, playNote, playOf, playState, playTurnId, stateLine, storyParts, tagKey } from "../src/lib/play.js";
import { manyVoices, splitVoices, voiceSegments } from "../src/lib/storyVoice.js";
import { GAME_VERBS, canCustom, designRequest, fallbackSpec, gameEffects, gameStats, parsePlaySetup, playSetupRequest, readSpec, repairSpecRequest, stateOf, verbOf, withStat } from "../src/lib/play.js";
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

describe("games", () => {
  it("an attempt is a verb, a title, its stakes and what rides on it; a missing verb is guessed from its words", () => {
    const [t, g] = storyParts('Mira glares. <game verb="sway" title="The key" stakes="Mira hands it over" win="20 Gold, Brass key" lose="5 Health"/>');
    expect(t).toEqual({ type: "text", text: "Mira glares. " });
    expect(g).toMatchObject({ type: "game", verb: "sway", title: "The key", stakes: "Mira hands it over", win: [{ n: 20, thing: "Gold" }, { n: 1, thing: "Brass key" }], lose: [{ n: 5, thing: "Health" }] });
    expect(verbOf(storyParts('<game verb="nope" title="Pick the lock"/>')[0])).toBe("crack");
    expect(verbOf({ title: "Hold on" })).toBe("endure");
  });

  it("an older reply's game is still an attempt: its code is not its stakes, and no request reads the code back", () => {
    expect(storyParts('<game title="Runes">N.win("x")</game>')[0]).toMatchObject({ title: "Runes", stakes: "", verb: "" });
    expect(storyParts('<game title="x">You try the lock. <pick><option>A</option></pick></game>')[0].stakes).toBe("You try the lock. A");
    const a = reply('One.<game title="A">N.say("Mia","hi");N.win("a")</game> <game verb="crack" title="B"/>');
    const b = { id: "u", role: "user", content: "*Ana succeeds: A.*" };
    const out = compactGames([a, b]);
    expect(out[0].content).toBe('One.<game title="A"/> <game verb="crack" title="B"/>');
    expect(out[1]).toBe(b);
  });

  it("a missing number takes its default, never zero (an older quick-time event too)", () => {
    expect(storyParts("<qte>Duck!</qte>")[0]).toMatchObject({ time: 5, taps: 5 });
  });

  it("a finished game gives its win, and what it changed as it went, whichever way it ended", () => {
    const g = storyParts('<game verb="crack" title="Door" win="20 Gold" lose="5 Health"/>')[0];
    const moved = [{ thing: "Trust", n: 5, who: "Mira" }, { thing: "Health", n: -3, who: "" }, { thing: "", n: 2 }, { thing: "Gold", n: NaN }];
    expect(gameEffects(g, true)).toEqual([{ thing: "Gold", n: 20 }]);
    expect(gameEffects(g, false, moved)).toEqual([{ thing: "Health", n: -5 }, { thing: "Trust", n: 5, who: "Mira" }, { thing: "Health", n: -3 }]);
    expect(gameEffects(g, null, moved)).toEqual([{ thing: "Trust", n: 5, who: "Mira" }, { thing: "Health", n: -3 }]);
    const s = playState(uni({ currency: "Gold", start: 50, stats: "Health 100" }), [{ id: "1", role: "user", content: "*Ana succeeds.*", play: gameEffects(g, true, moved) }], { you: "Ana" });
    expect(gameStats(s)).toEqual({ you: { Gold: 70, Health: 97 }, cast: { Mira: { Trust: 5 } } });
  });

  it("waits in the hub until played; the rules ask for the tag, not for code", () => {
    const m = reply('Locked.\n<game verb="crack" title="Door"/>');
    const open = openPlays([m]);
    expect(open.parts.map((x) => x.type)).toEqual(["game"]);
    expect(openPlays([{ ...m, played: { [open.parts[0].key]: "story" } }])).toBeNull();
    const rules = PLAY_RULES("Ana", playOf(uni({ currency: "Gold" })));
    expect(rules).toContain('<game verb="…"');
    expect(rules).toContain("sway: persuading");
    expect(rules).not.toContain("N.say");
    expect(rules).not.toContain("<qte");
  });
});

describe("the game designer", () => {
  const part = storyParts('<game verb="sway" title="The key" stakes="Mira hands it over" win="1 Brass key"/>')[0];
  const good = {
    title: "The key", theme: "noir", place: "The bar", stakes: "Mira hands it over — or not", facts: ["Mira hates her boss"], people: ["Mira"],
    intro: [{ who: "Mira", text: "What?" }, "Rain on the glass."],
    stages: [{ verb: "sway", who: "Mira", start: 30, goal: 70, level: 9, rounds: [
      { they: "Why?", options: [{ text: "He'd never risk it for you.", effect: 22, reply: "No." }, { text: "Or else.", effect: -25 }, { text: "Please.", effect: 2 }] },
      { they: "And?", options: [{ text: "Nine.", effect: 18 }, { text: "Trust me.", effect: -8 }] }] }],
    endings: { won: { ending: "The key", said: "she slid it over", change: { Trust: 10, Gold: "lots" } }, lost: { ending: "Thrown out", change: [{ thing: "Trust", n: -10, who: "Mira" }] } },
  };

  it("a good spec is kept, made safe and clamped: no em dashes, levels 1 to 5, bad numbers dropped", () => {
    const { spec, errors } = readSpec(JSON.stringify(good));
    expect(errors).toEqual([]);
    expect(spec.stakes).toBe("Mira hands it over, or not");
    expect(spec.intro).toEqual([{ who: "Mira", text: "What?" }, { who: "", text: "Rain on the glass." }]);
    expect(spec.stages[0]).toMatchObject({ verb: "sway", level: 5, start: 30, goal: 70, patience: 3 });
    expect(spec.endings.won.change).toEqual([{ thing: "Trust", n: 10 }]);
    expect(spec.endings.lost.change).toEqual([{ thing: "Trust", n: -10, who: "Mira" }]);
    expect(spec.endings.mixed).toBeUndefined();
  });

  it("a spec that cannot be played says why, so the model can fix it once", () => {
    const flat = { ...good, facts: [], stages: [{ verb: "sway", rounds: [{ options: [{ text: "a", effect: 5 }, { text: "b", effect: 3 }] }, { options: [{ text: "c", effect: 5 }, { text: "d", effect: -3 }] }] }, { verb: "dance" }] };
    const { spec, errors } = readSpec(flat);
    expect(spec).toBeNull();
    expect(errors.join("\n")).toMatch(/facts/);
    expect(errors.join("\n")).toMatch(/stages\[0\] \(sway\): every round needs an option that helps/);
    expect(errors.join("\n")).toMatch(/stages\[1\] \(dance\): unknown verb/);
    expect(readSpec("not json").errors[0]).toMatch(/not valid JSON/);
    const again = repairSpecRequest({ system: "S", user: "U" }, "{bad}", errors);
    expect(again.system).toBe("S");
    expect(again.user).toContain("{bad}");
    expect(again.user).toContain("could not be played");
  });

  it("a choose stage branches into its options' stages, never into another choose; custom code only for capable models, with a fallback", () => {
    const branch = { ...good, stages: [{ verb: "choose", prompt: "How?", options: [{ text: "Talk", stages: [good.stages[0]] }, { text: "Pick", note: "went for the lock", stages: [{ verb: "crack" }, { verb: "choose", options: [] }] }] }] };
    expect(readSpec(branch).errors).toEqual(["stages[0].options[1].stages[1] (choose): a choose cannot sit inside another choose"]);
    const custom = { ...good, stages: [{ verb: "custom", code: "N.win('x')", fallback: { verb: "crack", mode: "riddle", text: "?", answers: ["x"] } }] };
    expect(readSpec(custom).errors[0]).toMatch(/custom is not available/);
    expect(readSpec(custom, { custom: true }).spec.stages[0]).toMatchObject({ verb: "custom", code: "N.win('x')", fallback: { verb: "crack", mode: "riddle" } });
    expect(readSpec({ ...custom, stages: [{ verb: "custom", code: "alert(1)", fallback: { verb: "crack" } }] }, { custom: true }).errors[0]).toMatch(/kit N/);
    expect([canCustom("anthropic/claude-sonnet-5.5"), canCustom("gemini-3-pro"), canCustom("gpt-5"), canCustom("mythomax-l2-13b")]).toEqual([true, true, true, false]);
  });

  it("every engine has a plain game to fall back on, with the scene's names", () => {
    for (const verb of Object.keys(GAME_VERBS)) {
      const s = fallbackSpec({ verb, title: "x", win: [], lose: [] }, { cast: ["Mira"] });
      expect(s.fallback).toBe(true);
      expect(s.stages[0].verb).toBe(verb);
    }
    expect(fallbackSpec(part, { cast: ["Mira"] }).stages[0].who).toBe("Mira");
  });

  it("the request carries the scene, the attempt and its engine; the kit only for a custom-capable model", () => {
    const r = designRequest({ part, userName: "Ana", cast: ["Mira"], stats: "[Ana has: 5 Gold]", story: "Mira: The boss is a pig.", theme: "noir" });
    expect(r.system).toContain("Reply with only JSON");
    expect(r.system).not.toContain("N.timing");
    expect(r.user).toContain("Mira: The boss is a pig.");
    expect(r.user).toContain("On a win the app gives: 1 Brass key");
    expect(r.user).toContain("Its kind: sway");
    expect(r.user).toContain("noir");
    expect(designRequest({ part, custom: true }).system).toContain("N.timing");
  });
});

describe("everyone's numbers", () => {
  const harbour = (play = {}) => ({ id: "u", name: "Harbour", story: "A port town.", characters: [{ name: "Tom" }, { name: "Mira" }], play: { currency: "Gold", start: 50, stats: "Health 100, Mana 40", cast: { Tom: "120 Gold, Health 80, Mana 10", Mira: "Health 60, Mana 90" }, ...play } });

  it("each character has their own, moved by tags that name them; the persona's tags need no name", () => {
    const msgs = [reply('<lose who="Tom">30 Health</lose><gain>5 Gold</gain><lose who="Ana">10 Mana</lose><gain who="Guard">Key</gain>')];
    const s = playState(harbour(), msgs, { you: "Ana" });
    expect(stateLine(s)).toBe("55 Gold · Health 100 · Mana 30");
    expect(s.cast.map((c) => `${c.name}: ${stateLine(c)}`)).toEqual(["Tom: 120 Gold · Health 50 · Mana 10", "Mira: Health 60 · Mana 90", "Guard: Key"]);
    expect(stateOf(s, "tom").stats).toEqual([{ name: "Health", n: 50 }, { name: "Mana", n: 10 }]);
    expect(stateOf(s, "Ana", "Ana")).toBe(s);
    expect(stateOf(s, "")).toBe(s);
    expect(stateOf(s, "Nobody")).toBeNull();
  });

  it("a change made by hand adds the difference, so later gains still count; stats stop at zero and 100", () => {
    const edits = [{ thing: "Health", n: -40 }, { who: "Mira", thing: "Mana", n: -200 }];
    const s = playState(harbour(), [reply("<gain>10 Health</gain>")], { edits });
    /* 100 + 10 stays 100, then the edit */
    expect(s.stats.find((x) => x.name === "Health").n).toBe(60);
    expect(stateOf(s, "Mira").stats.find((x) => x.name === "Mana").n).toBe(0);
  });

  it("the prompt carries everyone's numbers, and the rules say how to move a character's", () => {
    const note = playNote(harbour(), [], "Ana", [{ who: "Tom", thing: "Gold", n: -20 }]);
    expect(note).toBe("[Ana has: 50 Gold · Health 100 · Mana 40. Costs and rewards follow from this; Ana cannot spend what they do not have.]\n[The others, as they are right now (their numbers drive what each of them says and does): Tom: 100 Gold · Health 80 · Mana 10; Mira: Health 60 · Mana 90.]\n[Play: when Ana attempts something uncertain, end on it with a <game verb title stakes/> tag; at a real decision, a <choice>. Move stats by what the moment is worth.]");
    const rules = PLAY_RULES("Ana", playOf(harbour()));
    expect(rules).toContain('<lose who="Name">3 Health</lose>');
    expect(rules).toContain("The stats (Health, Mana) run 0 to 100 and move with what happens to each person");
    expect(rules).toContain("no usual step");
  });

  it("stats stop at 100 (or a higher start); each message keeps what it moved, person by person, the persona first", () => {
    const u = harbour({ cast: { Tom: "120 Gold, Health 80, Mana 10", Mira: "Health 160, Mana 90" } });
    const a = reply('<gain who="Tom">35 Health</gain><lose>2 Mana</lose><gain who="Tom">4 Gold</gain><gain who="Mira">20 Health</gain><gain>Rope</gain>');
    const b = reply('<lose who="Tom">100 Mana</lose><lose who="Tom">5 Health</lose>');
    const s = playState(u, [a, b], { you: "Ana" });
    expect(stateOf(s, "Tom").stats).toEqual([{ name: "Health", n: 95 }, { name: "Mana", n: 0 }]);
    expect(stateOf(s, "Mira").stats.find((x) => x.name === "Health").n).toBe(160);
    expect(s.turns.get(a.id)).toEqual([
      { who: "Ana", you: true, changes: [{ thing: "Mana", n: -2, now: 38, stat: true }, { thing: "Rope", n: 1, now: 1 }] },
      { who: "Tom", changes: [{ thing: "Health", n: 20, now: 100, stat: true, peak: true }, { thing: "Gold", n: 4, now: 124 }] },
    ]);
    expect(s.turns.get(b.id)).toEqual([{ who: "Tom", changes: [{ thing: "Mana", n: -10, now: 0, stat: true, bottom: true }, { thing: "Health", n: -5, now: 95, stat: true }] }]);
  });

  it("a hand edit counts from where the story stood, so the turns after it read right", () => {
    const a = reply("<lose>10 Health</lose>");
    const b = reply("<gain>15 Health</gain>");
    const s = playState(harbour(), [a, b], { edits: [{ thing: "Health", n: -60, at: a.id }] });
    expect(s.stats.find((x) => x.name === "Health").n).toBe(45);
    expect(s.turns.get(b.id)[0].changes).toEqual([{ thing: "Health", n: 15, now: 45, stat: true }]);
  });

  it("a stat that hit its limit since the newest reply tells the next reply to play it out", () => {
    const hot = reply('<gain who="Tom">50 Health</gain>');
    const note = playNote(harbour(), [hot, { id: "u1", role: "user", content: "Hi" }], "Ana");
    expect(note).toContain("[Just now: Tom's Health hit 100. A stat at its limit is a turning point");
    expect(playNote(harbour(), [hot, { id: "u1", role: "user", content: "Hi" }, reply("Later."), { id: "u2", role: "user", content: "Yo" }], "Ana")).not.toContain("Just now");
  });

  it("a universe with play on and nothing set is read from its card; typed numbers count as set", () => {
    expect(playOf({ play: {} }).made).toBe(false);
    expect(playOf({ play: { stats: "Health 100" } }).made).toBe(true);
    const req = playSetupRequest(harbour());
    expect(req.user).toContain("A port town.");
    expect(req.user).toContain("Characters: Tom, Mira");
    expect(req.system).toContain("Reply with only JSON");
  });

  it("reads the model's setup leniently and keeps only the universe's own characters", () => {
    const text = '```json\n{"currency":"Credits","start":200,"stats":{"Health":100,"Fame":5,"Credits":3},"items":["Datapad","2 Stim"],"characters":{"tom":{"Health":90,"Fame":70},"Nobody":{"Health":1}}}\n```';
    expect(parsePlaySetup(text, harbour())).toEqual({ made: true, currency: "Credits", start: 200, stats: "Health 100, Fame 5", items: "Datapad, 2 Stim", cast: { Tom: "Health 90, Fame 70" } });
    expect(parsePlaySetup('{"currency":"","stats":[{"name":"Sanity","value":50}]}', harbour())).toMatchObject({ currency: "", start: 0, stats: "Sanity 50" });
    expect(parsePlaySetup("I cannot do that.", harbour())).toBeNull();
    expect(parsePlaySetup('{"stats":{}}', harbour())).toBeNull();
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
    expect(playNote(uni(play), [], "Ana")).toBe("[Ana has: 50 Gold · Health 100 · Torch. Costs and rewards follow from this; Ana cannot spend what they do not have.]\n[Play: when Ana attempts something uncertain, end on it with a <game verb title stakes/> tag; at a real decision, a <choice>. Move stats by what the moment is worth.]");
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
    const key = open.parts[0].key;
    expect(openPlays([{ ...m, played: { [key]: "A" } }]).parts.map((p) => p.type)).toEqual(["shop"]);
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
  it("voiceSegments: a bubble per voice, a row per card, and text after a card stays with whoever spoke", () => {
    const text = 'Wind.\n\n**Tom:** "Here."\n<gain>5 Gold</gain>\n**Tom:** "Take it."\n<choice title="Now"><option>Yes</option><option>No</option></choice>\nHe waits.\n**Aiko:** "Well?"';
    const segs = voiceSegments(text);
    expect(segs.map((x) => (x.card ? "card" : x.name))).toEqual([null, "Tom", "card", "Tom", "Aiko"]);
    expect(segs[2].text).toMatch(/^<choice[\s\S]*<\/choice>$/);
    expect(segs[3].text).toBe("He waits.");
    expect(voiceSegments("")).toEqual([]);
  });
  it("the tracker keeps one line per main character in a Scope chat", () => {
    const { system } = sceneRequest({ messages: [], userName: "Ana", charName: "Mira, Tom", people: ["Mira", "Tom"] });
    expect(system).toContain("[Mira: here or elsewhere (where)");
    expect(system).toContain("[Tom: here or elsewhere (where)");
    expect(sceneRequest({ messages: [], userName: "Ana", charName: "Mira" }).system).toContain("[Mira: current appearance, clothing, state.]");
  });
});

describe("a stat for everyone", () => {
  it("adds it to the persona and every character, once", () => {
    const p = withStat({ made: true, stats: "Health 100", cast: { Elder: "Health 70" } }, "Luck", "5", ["Elder", "Mira"]);
    expect(p).toMatchObject({ made: true, stats: "Health 100, Luck 5", cast: { Elder: "Health 70, Luck 5", Mira: "Luck 5" } });
    expect(withStat(p, "luck", 9, ["Elder", "Mira"])).toEqual(p);
    expect(withStat(undefined, "Fame", 0, [])).toMatchObject({ made: true, stats: "Fame 0" });
    expect(withStat(p, "  ", 3, ["Elder"])).toBe(p);
  });
});

describe("a short name is the character, not a new person", () => {
  it("<gain who=\"Karina\"> lands on 'Karina (Yu Jimin)'", () => {
    const universe = { characters: [{ name: "Karina (Yu Jimin)" }, { name: "Sana" }], play: { on: true, stats: "Lust 0" } };
    const s = playState(universe, [{ id: "a", role: "assistant", content: 'Ok. <gain who="Karina">5 Lust</gain>' }]);
    expect(s.cast.map((c) => c.name)).toEqual(["Karina (Yu Jimin)"]);
  });
});
