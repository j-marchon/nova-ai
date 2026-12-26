/* The game page (public/game.html): a reply's game code runs with the kit
   and its end is posted back to the chat once; an error is reported. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { GAME_VERBS, fallbackSpec, readSpec } from "../src/lib/play.js";

const html = readFileSync(new URL("../public/game.html", import.meta.url), "utf8");

function run(code, { motion } = {}) {
  /* jsdom has no canvas; the kit copes, so its "not implemented" notes are dropped */
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const { window } = dom;
  const sent = [];
  /* a top-level page is its own parent: what it posts lands here */
  window.addEventListener("message", (e) => { if (e.data?.nova === 1 && e.data.type !== "start") sent.push(e.data); });
  const start = () => window.dispatchEvent(new window.MessageEvent("message", { source: window, data: { nova: 1, type: "start", code, you: "Ana", cast: [{ name: "Mia" }], motion } }));
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  return { window, sent, start, settle };
}
const tap = (w, el) => el.dispatchEvent(new w.MouseEvent("pointerdown", { bubbles: true }));

describe("the game kit", () => {
  it("says it is ready, runs the code with the persona and cast, and posts the end once", async () => {
    const g = run('N.html("<p id=x>" + N.you + " and " + N.cast[0].name + "</p>"); N.win("picked it"); N.lose("too late");');
    await g.settle();
    expect(g.sent.map((m) => m.type)).toEqual(["ready"]);
    g.start();
    await g.settle();
    expect(g.window.document.getElementById("x").textContent).toBe("Ana and Mia");
    expect(g.sent.slice(1)).toEqual([{ nova: 1, type: "end", won: true, said: "picked it", ending: "", changes: [], notes: [] }]);
  });

  it("a start from anywhere but the chat is ignored", async () => {
    const g = run('N.win("x")');
    g.window.dispatchEvent(new g.window.MessageEvent("message", { source: null, data: { nova: 1, type: "start", code: 'N.win("x")' } }));
    await g.settle();
    expect(g.sent.map((m) => m.type)).toEqual(["ready"]);
  });

  it("reports a game that breaks", async () => {
    const g = run("await N.wait(1); nope();");
    g.start();
    await g.settle();
    expect(g.sent.at(-1)).toMatchObject({ type: "error" });
    expect(g.sent.at(-1).message).toMatch(/nope/);
  });

  it("follows the app's motion setting and starts in Nova's look", async () => {
    const g = run("", { motion: "off" });
    g.start();
    await g.settle();
    const root = g.window.document.documentElement;
    expect(root.getAttribute("data-motion")).toBe("off");
    expect(root.getAttribute("data-n-theme")).toBe("nova");
  });
});

describe("consequences", () => {
  const withStats = (code, stats) => {
    const g = run(code, { motion: "off" });
    g.start = () => g.window.dispatchEvent(new g.window.MessageEvent("message", { source: g.window, data: { nova: 1, type: "start", code, you: "Ana", cast: [{ name: "Mia" }], motion: "off", stats } }));
    return g;
  };

  it("a game reads the story's numbers, changes them as it plays, and ends any of three ways with what happened", async () => {
    const g = withStats(`
      window.seen = [N.stat("health"), N.stat("Trust", "mia"), N.stat("Nope")];
      N.change("Health", -8); N.change("Health", -2); N.change("Trust", 5, "Mia"); N.change("Gold", 0);
      N.note("Mia saw the slip");
      N.end({won: null, ending: "The door, ajar", said: "half the runes", change: {Gold: 20}});
    `, { you: { Health: 90, Gold: 5 }, cast: { Mia: { Trust: 40 } } });
    g.start();
    await g.settle();
    expect(g.window.seen).toEqual([90, 40, 0]);
    expect(g.sent.at(-1)).toEqual({
      nova: 1, type: "end", won: null, said: "half the runes", ending: "The door, ajar", notes: ["Mia saw the slip"],
      changes: [{ thing: "Health", n: -10, who: "" }, { thing: "Trust", n: 5, who: "Mia" }, { thing: "Gold", n: 20, who: "" }],
    });
    expect(g.window.document.querySelectorAll(".n-toast").length).toBeGreaterThan(0);
  });

  it("a ready game's win can be a whole ending, and a fight on the real Health keeps its damage", async () => {
    const g = withStats('N.battle({foe: {name: "Mia", hp: 1}, you: {stat: "Health"}, moves: [{name: "Hit", dmg: [5, 5], zone: 3}], win: {said: "knocked her down", ending: "Mia yields", change: {Gold: 3}}});', { you: { Health: 70 } });
    g.start();
    await g.settle();
    const doc = g.window.document;
    expect(doc.querySelector(".n-fighter + * , .n-arena").textContent).toContain("70");
    /* the needle lands where it lands: fight on until it is over */
    for (let i = 0; i < 30 && g.sent.at(-1).type !== "end"; i++) {
      const move = doc.querySelector(".n-moves .n-btn");
      if (move && !move.disabled) move.click();
      await g.settle(120);
      tap(g.window, doc.getElementById("n-stage"));
      await g.settle(250);
    }
    await g.settle(1200);
    const end = g.sent.at(-1);
    expect(end).toMatchObject({ type: "end", won: true, said: "knocked her down", ending: "Mia yields" });
    expect(end.changes.find((c) => c.thing === "Gold")).toEqual({ thing: "Gold", n: 3, who: "" });
    /* whatever the blocks let through is taken off the real Health */
    const health = end.changes.find((c) => c.thing === "Health");
    expect(!health || health.n < 0).toBe(true);
  }, 30000);

  it("free-form parts: a scene with the people, cards to pick, a hold and a mash", async () => {
    const g = run(`
      const s = N.scene({place: "The cellar", people: ["Mia"]});
      window.s = s;
      window.pick = N.pickCard([{icon: "key", title: "Key"}, "Letter"], {prompt: "Show her"});
    `);
    g.start();
    await g.settle();
    const doc = g.window.document;
    expect(g.window.s.people.Mia).toBeTruthy();
    expect(doc.querySelector(".n-cast .n-plate").textContent).toBe("Mia");
    doc.querySelectorAll(".n-picks .n-card")[1].click();
    expect(await g.window.pick).toBe(1);
    expect(g.sent.filter((m) => m.type === "error")).toEqual([]);
  });
});

describe("themes", () => {
  it("every theme dresses the stage, names in other words find theirs, and an unknown one falls back to Nova", async () => {
    const g = run(`
      window.got = N.themes.map((t) => [t, N.theme(t), getComputedStyle(document.documentElement).getPropertyValue("--n-bg-img").length > 20]);
      window.alias = ["sexual", "slice of life", "chiq", "gaming", "vintage", "real", "no such world"].map((t) => N.theme(t));
    `);
    g.start();
    await g.settle();
    expect(g.sent.some((m) => m.type === "error")).toBe(false);
    expect(g.window.got.length).toBeGreaterThanOrEqual(25);
    /* "nova" is the app's own plain page; every other world has its textures */
    for (const [name, applied, textured] of g.window.got) { expect(applied).toBe(name); expect(textured).toBe(name !== "nova"); }
    expect(g.window.alias).toEqual(["sensual", "cozy", "chic", "gaming", "antique", "realistic", "nova"]);
  });

  it("an object still sets the colours directly, as older games wrote it", async () => {
    const g = run('N.theme({bg: "#210", ink: "#eee", radius: 4});');
    g.start();
    await g.settle();
    const s = g.window.document.documentElement.style;
    expect([s.getPropertyValue("--n-bg"), s.getPropertyValue("--n-on-bg"), s.getPropertyValue("--n-radius")]).toEqual(["#210", "#eee", "4px"]);
  });
});

describe("ready games", () => {
  const calls = {
    battle: '{foe: {name: "Mia", hp: 20}}', cards: '{game: "21"}', higher: '{game: "higher"}', dice: '{game: "duel"}', luck: '{game: "luck"}', target: '{game: "target"}',
    lockpick: "{}", wordfind: '{words: ["ash", "raven"]}', puzzle: '{pic: "Mia"}', rotate: '{kind: "rotate"}', touch: '{who: "Mia"}',
    bartender: '{orders: [{drink: "Sour", recipe: {Gin: 2, Lime: 1}}]}', sneak: "{}", chase: "{}", qte: "{}", memory: '{items: "cast", pairs: 2}', code: '{answer: "142"}',
    aim: "{}", balance: "{}", haggle: '{item: "a locket"}', trace: "{}", search: "{}", riddle: '{text: "?", answers: ["x"]}', persuade: "{}", reflex: "{}", maze: "{}", wheel: "{}",
  };
  const fn = { higher: "cards", luck: "dice", target: "dice", rotate: "puzzle" };
  for (const [name, args] of Object.entries(calls)) {
    it(`${name} sets itself up on the stage without breaking`, async () => {
      const g = run(`N.theme("medieval"); N.${fn[name] || name}(${args});`);
      g.start();
      await g.settle(120);
      expect(g.sent.filter((m) => m.type === "error")).toEqual([]);
      expect(g.window.document.querySelector(".n-layer")).not.toBeNull();
    });
  }

  it("a riddle answered right ends the game with its win line", async () => {
    const g = run('await N.riddle({who: "Mia", text: "What has keys but opens no locks?", answers: ["a piano"], win: "named the piano"});', { motion: "off" });
    g.start();
    await g.settle();
    const doc = g.window.document;
    doc.querySelector(".n-field input").value = "Piano!";
    doc.querySelector(".n-field .n-btn").click();
    await g.settle(500);
    expect(g.sent.at(-1)).toEqual({ nova: 1, type: "end", won: true, said: "named the piano", ending: "", changes: [], notes: [] });
  });

  it("a battle turn runs through the strike and the block and hands the moves back", async () => {
    const g = run('window.r = N.battle({foe: {name: "Mia", hp: 300}, you: {hp: 300}, moves: [{name: "Hit", dmg: [1, 1]}]});', { motion: "off" });
    g.start();
    await g.settle();
    const doc = g.window.document, stage = doc.getElementById("n-stage"), move = doc.querySelector(".n-moves .n-btn");
    move.click();
    expect(move.disabled).toBe(true);
    await g.settle(150);
    expect(doc.querySelector(".n-tbar")).not.toBeNull();
    tap(g.window, stage);
    await g.settle(700);
    expect(doc.querySelector(".n-ring")).not.toBeNull();
    tap(g.window, stage);
    await g.settle(600);
    expect(g.sent.filter((m) => m.type === "error")).toEqual([]);
    expect(move.disabled).toBe(false);
  });
});

describe("engines: a designed game plays from its spec", () => {
  const start = (spec, stats) => {
    const g = run("", { motion: "off" });
    g.start = () => g.window.dispatchEvent(new g.window.MessageEvent("message", { source: g.window, data: { nova: 1, type: "start", spec, you: "Ana", cast: [{ name: "Mira" }], motion: "off", stats } }));
    return g;
  };
  const begin = async (g) => { g.start(); await g.settle(); g.window.document.querySelector(".n-intro .n-go").click(); await g.settle(300); };
  const btn = (g, text) => [...g.window.document.querySelectorAll(".n-btn")].find((b) => b.textContent.includes(text));

  for (const verb of Object.keys(GAME_VERBS)) {
    it(`${verb} opens on its title card, then sets up its stage without breaking`, async () => {
      const g = start(fallbackSpec({ verb, title: "The door", stakes: "Out, or caught", win: [], lose: [] }, { cast: ["Mira"], theme: "noir" }));
      await begin(g);
      expect(g.window.document.documentElement.getAttribute("data-n-theme")).toBe("noir");
      expect(g.sent.filter((m) => m.type === "error")).toEqual([]);
      expect(g.window.document.querySelector(".n-layer")).not.toBeNull();
    });
  }

  it("a choose stage leads into its option's stages; the ending reached comes back with its changes and the choice's note", async () => {
    const { spec } = readSpec({
      title: "The ledger", stakes: "The ledger", facts: ["Mira hates her boss"], theme: "noir", people: ["Mira"],
      stages: [{ verb: "choose", who: "Mira", prompt: "How?", options: [
        { text: "Ask Mira", note: "asked Mira to betray her boss", stages: [{ verb: "sway", who: "Mira", start: 40, goal: 60, rounds: [
          { they: "Why?", options: [{ text: "He'd never risk it for you.", effect: 25 }, { text: "Or else.", effect: -20 }] },
          { they: "Sure?", options: [{ text: "Yes.", effect: 5 }, { text: "No.", effect: -5 }] }] }] },
        { text: "Pick it", stages: [{ verb: "crack", mode: "lock" }] }] }],
      endings: { won: { ending: "The ledger, quietly", said: "out the back", change: [{ thing: "Trust", n: 10, who: "Mira" }] }, lost: { ending: "Caught" } },
    });
    const g = start(spec, { you: {}, cast: { Mira: { Trust: 20 } } });
    await begin(g);
    btn(g, "Ask Mira").click();
    await g.settle(300);
    btn(g, "never risk it").click();
    await g.settle(1500);
    expect(g.sent.at(-1)).toEqual({ nova: 1, type: "end", won: true, said: "out the back", ending: "The ledger, quietly", changes: [{ thing: "Trust", n: 10, who: "Mira" }], notes: ["asked Mira to betray her boss"] });
  });

  it("an investigation spends looks on items, then the right conclusion wins", async () => {
    const { spec } = readSpec({
      title: "The study", stakes: "Who took it", facts: ["Tom limps"], endings: { won: { ending: "Named him" }, lost: { ending: "Wrong man" } },
      stages: [{ verb: "investigate", looks: 2, question: "Who was here?", items: ["Rug", "Desk", "Window", "Cane"].map((name, i) => ({ name, look: `${name} looks odd`, clue: i < 2 })), answers: [{ text: "Tom", right: true }, { text: "Mira" }] }],
    });
    const g = start(spec);
    await begin(g);
    const doc = g.window.document;
    btn(g, "Rug").click(); btn(g, "Desk").click();
    expect(doc.querySelector(".n-notes").textContent).toContain("Desk looks odd");
    expect(btn(g, "Window").disabled).toBe(true);
    await g.settle(300);
    btn(g, "Tom").click();
    await g.settle(1500);
    expect(g.sent.at(-1)).toMatchObject({ type: "end", won: true, ending: "Named him" });
  });

  it("a custom stage that breaks plays its fallback engine instead of breaking the game", async () => {
    const { spec } = readSpec({
      title: "Odd", stakes: "x", facts: ["y"], endings: { won: { ending: "W" }, lost: { ending: "L" } },
      stages: [{ verb: "custom", code: "await N.wait(1); N.nope();", fallback: { verb: "crack", mode: "lock" } }],
    }, { custom: true });
    const g = start(spec);
    await begin(g);
    await g.settle(200);
    expect(g.sent.filter((m) => m.type === "error")).toEqual([]);
    expect(g.window.document.querySelector(".n-layer")).not.toBeNull();
  });

  it("a custom stage hands its result to the ending", async () => {
    const { spec } = readSpec({
      title: "Odd", stakes: "x", facts: ["y"], endings: { won: { ending: "W" }, lost: { ending: "L" } },
      stages: [{ verb: "custom", code: "N.change('Health', -3); return {won: false};", fallback: { verb: "crack" } }],
    }, { custom: true });
    const g = start(spec);
    await begin(g);
    await g.settle(200);
    expect(g.sent.at(-1)).toMatchObject({ type: "end", won: false, ending: "L", changes: [{ thing: "Health", n: -3, who: "" }] });
  });
});
