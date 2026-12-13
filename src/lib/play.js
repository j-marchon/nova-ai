/* ---------- Play: a universe played like a story game ----------

   With a universe's play on (universe.play, on unless turned off), the story
   model may put game elements into its reply as tags. Nova keeps the tags
   in the stored message (the model reads them back) and draws each one as
   a card (pages/chat/StoryText.jsx):

     <choice title="…" timer="10"><option remember="…">…</option>…</choice>
     <game verb="sway" title="…" stakes="…" win="…" lose="…"/>   (an attempt: played, rolled or left to the story)
     <qte time="5" taps="6">Break free!</qte>   (older replies; games replace it)
     <shop name="…" currency="Gold"><item price="15" note="…">Rope</item></shop>
     <gain>20 Gold</gain>   <lose>10 Health</lose>
     <popup title="…">…</popup>
     <actions><action>…</action>…</actions>
     <bar label="Fuse" value="30" max="100"/>   (a gauge the scene tracks)

   The state (currencies, stats, items) is never stored: playState folds the
   universe's starting numbers (read from its card once, playSetupRequest),
   every visible message's gains and losses (tags in replies, `who="Name"`
   for a character's; `m.play` effects on the persona's purchases and game
   results) and what the player set by hand (chat.playEdits), so a swipe,
   an edit, a deleted message or a branch is always right. The persona and
   every character each have their own.

   Pure: no React, no storage. */

import { parseModelJson } from "./json.js";
import { cardCastText } from "./scope.js";

export const PLAY_KINDS = ["choice", "game", "qte", "shop", "gain", "lose", "popup", "actions", "bar"];
/* every tag the story text may carry, phone.js's <phone> included */
/* a tag with a body, or one closed on itself (<bar … />) */
export const STORY_TAG = /<(phone|choice|game|qte|shop|gain|lose|popup|actions|bar)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1\s*>)/gi;

const str = (x) => (typeof x === "string" ? x : x == null ? "" : String(x));
const clean = (x, max = 200) => str(x).replace(/\s+/g, " ").trim().slice(0, max);
/* a missing attribute ("") takes the default, never 0 */
const num = (x, lo, hi, d) => { const n = x === "" || x == null ? NaN : Number(x); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };

/* attr="…" or attr='…' from a tag's attribute text */
export function attr(attrs, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(str(attrs));
  return m ? (m[1] ?? m[2] ?? "") : "";
}
const has = (attrs, name) => new RegExp(`\\b${name}\\b`, "i").test(str(attrs));
const inner = (body, tag) => [...str(body).matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}\\s*>`, "gi"))].map((m) => ({ attrs: m[1], text: clean(m[2], 300) })).filter((x) => x.text);

/* A short stable key for a tag (its own text), so a choice made stays made
   on that version of the reply and a new swipe starts fresh. */
export function tagKey(source) {
  let h = 5381;
  for (const ch of str(source)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `t${h.toString(36)}`;
}

/* "20 Gold" → { n: 20, thing: "Gold" }; "Rope" → { n: 1, thing: "Rope" };
   "Gold +20" and "-3 Torch" too. Null when there is no thing. */
export function amountOf(text) {
  const s = clean(text, 80).replace(/[×x](\d+)$/i, " $1");
  let m = /^([+-]?\d[\d,]*)\s+(.+)$/.exec(s);
  if (m) return { n: Math.abs(Number(m[1].replace(/,/g, ""))), thing: clean(m[2], 40) };
  m = /^(.+?)\s+([+-]?\d[\d,]*)$/.exec(s);
  if (m) return { n: Math.abs(Number(m[2].replace(/,/g, ""))), thing: clean(m[1], 40) };
  return s ? { n: 1, thing: clean(s, 40) } : null;
}

/* One tag read: what StoryText draws. Null for an empty or broken one. */
function readTag(kind, attrs, body) {
  switch (kind) {
    case "choice": {
      const options = inner(body, "option").slice(0, 5).map((o) => ({
        text: o.text,
        ...(attr(o.attrs, "remember") ? { remember: clean(attr(o.attrs, "remember"), 120) } : {}),
        ...(has(o.attrs, "default") ? { fallback: true } : {}),
      }));
      if (options.length < 2) return null;
      const timer = attr(attrs, "timer");
      return { kind, title: clean(attr(attrs, "title"), 120), options, ...(timer ? { timer: num(timer, 3, 60, 10) } : {}) };
    }
    case "qte": {
      const label = clean(body, 80);
      if (!label) return null;
      return { kind, label, time: num(attr(attrs, "time"), 2, 15, 5), taps: num(attr(attrs, "taps"), 1, 15, 5) };
    }
    case "shop": {
      const items = inner(body, "item").slice(0, 8).map((i) => ({ name: clean(i.text, 40), price: num(attr(i.attrs, "price"), 0, 1e9, 0), note: clean(attr(i.attrs, "note"), 80) }));
      if (!items.length) return null;
      return { kind, name: clean(attr(attrs, "name"), 60), currency: clean(attr(attrs, "currency"), 30), items };
    }
    case "gain":
    case "lose": {
      const a = amountOf(body);
      const who = clean(attr(attrs, "who"), 60);
      return a && a.n > 0 ? { kind, ...a, ...(who ? { who } : {}) } : null;
    }
    case "popup": {
      const text = clean(body, 200);
      return text ? { kind, title: clean(attr(attrs, "title"), 60), text } : null;
    }
    case "actions": {
      const list = inner(body, "action").slice(0, 5).map((a) => a.text);
      return list.length ? { kind, list } : null;
    }
    case "game":
      return readGame(attrs, body);
    case "bar": {
      const value = num(attr(attrs, "value"), -1e6, 1e6, NaN);
      const label = clean(attr(attrs, "label") || body, 40);
      return Number.isFinite(value) && label ? { kind, label, value, max: num(attr(attrs, "max"), 1, 1e6, 100) } : null;
    }
    default:
      return null;
  }
}

/* ---------- games ----------

   <game verb="sway" title="The key" stakes="Mira hands over the key, or calls the guard" win="1 Brass key" lose="10 Trust"/>

   The story model only marks the attempt: what kind it is (a verb), what it
   is about and what rides on it. The player chooses to play it, roll for it
   or let the story decide. To play, a second request (designRequest, the
   "game designer") writes a spec for this exact scene: the people, the
   place, facts from the story that a sharp player uses, one to three stages
   on the engines in public/game.html (N.play), and its endings. readSpec
   checks it (one repair round, then fallbackSpec), so every model's game is
   playable and the depth lives in the engines, not in model-written code.
   Capable models may add a custom stage (kit code) with an engine to fall
   back on. The spec is kept on the message (m.games[key]). */
export const GAME_VERBS = {
  clash: "a fight, a duel, a brawl, an argument fought like one",
  sway: "persuading, seducing, bluffing, interrogating, haggling, winning someone over",
  investigate: "searching, deducing, reading a room or a person, finding what is hidden",
  infiltrate: "sneaking past, a chase, an escape",
  craft: "mixing, cooking, brewing, repairing, a ritual: getting a recipe right by hand",
  gamble: "a bet, cards, dice, a wager on luck",
  crack: "a lock, a code, a puzzle, a riddle, a hack",
  endure: "resisting, holding on, keeping composure under pressure, surviving",
};
const VERB_WORDS = [
  ["clash", /fight|attack|duel|punch|strike|battle|brawl|kill|stab|shoot|wrestle/i],
  ["sway", /convinc|persuad|seduc|bluff|lie|charm|flirt|negotiat|haggl|interrogat|talk|plead|threat/i],
  ["investigate", /search|find|investigat|examin|clue|inspect|deduc|track/i],
  ["infiltrate", /sneak|hide|escape|chase|flee|slip past|run/i],
  ["craft", /mix|brew|cook|craft|repair|fix|potion|drink|recipe|forge|ritual/i],
  ["gamble", /bet|gambl|card|dice|wager|poker|roulette/i],
  ["crack", /lock|code|hack|puzzle|riddle|safe|cipher|password/i],
];
/* the attempt's verb, guessed from its words when the tag gave none */
export const verbOf = (part) => (GAME_VERBS[part?.verb] ? part.verb : VERB_WORDS.find(([, re]) => re.test(`${part?.title || ""} ${part?.stakes || ""}`))?.[0] || "endure");

/* A game written as code for the kit (older replies, or a custom stage): its body calls N. */
const KIT_CALL = /\bN\s*\.\s*[a-z_$]/i;

function readGame(attrs, body) {
  const v = attr(attrs, "verb").toLowerCase();
  /* an older reply's body was code or steps: only plain words are its stakes */
  const words = KIT_CALL.test(body) ? "" : clean(str(body).replace(/<[^>]*>/g, " "), 240);
  return {
    kind: "game", verb: GAME_VERBS[v] ? v : "", title: clean(attr(attrs, "title"), 80), stakes: clean(attr(attrs, "stakes"), 240) || words,
    win: listOf(attr(attrs, "win")), lose: listOf(attr(attrs, "lose")),
  };
}

/* A reply's games without their bodies: older replies carried code, which
   no request needs to read back. */
export const hideGameCode = (text) => str(text).replace(/(<game\b(?:[^>]*[^/>])?)\s*>[\s\S]*?<\/game\s*>/gi, "$1/>");
export const compactGames = (messages = []) => messages.map((m) => (m?.role === "assistant" && /<game\b/i.test(str(m.content)) ? { ...m, content: hideGameCode(m.content) } : m));

/* What a finished game gives or takes: its win or lose amounts (neither
   when it ended neither way: won null), and what the game itself changed
   as it went (N.change: [{ thing, n, who }]). [{ thing, n, who? }], n signed. */
export function gameEffects(part, won, changes = []) {
  const out = won === true ? part.win.map((e) => ({ thing: e.thing, n: e.n })) : won === false ? part.lose.map((e) => ({ thing: e.thing, n: -e.n })) : [];
  for (const c of Array.isArray(changes) ? changes.slice(0, 16) : []) {
    const thing = clean(c?.thing, 40), n = Math.round(Number(c?.n)), who = clean(c?.who, 60);
    if (thing && Number.isFinite(n) && n && Math.abs(n) <= 1e6) out.push({ thing, n, ...(who ? { who } : {}) });
  }
  return out;
}

/* ---------- the game spec ---------- */

export const GAME_THEMES = ["nova", "medieval", "rpg", "sensual", "romance", "cozy", "drama", "chic", "modern", "gaming", "pixel", "antique", "realistic", "noir", "horror", "cyberpunk", "scifi", "western", "pirate", "arcane", "ink", "school", "steampunk", "tropical", "military", "wasteland", "royal"];
const MODES = {
  infiltrate: ["sneak", "chase"],
  gamble: ["21", "higher", "duel", "target", "luck", "wheel"],
  crack: ["lock", "code", "pattern", "riddle", "puzzle", "words"],
  endure: ["timing", "ring", "mash", "hold", "choose"],
};
/* Models that write kit code well enough for a custom stage. */
export const canCustom = (model) => /claude|gemini|gpt-?[45]|(^|\/)o[1-9]\b|grok|deepseek|kimi|glm-?[45]|qwen3/i.test(str(model));

/* text from the model, made safe and tidy: no em dashes (natural-roleplay) */
const txt = (x, max = 200) => clean(str(x).replace(/\s*[—–]\s*/g, ", "), max);
const list = (x, max) => (Array.isArray(x) ? x : x == null || x === "" ? [] : [x]).slice(0, max);
const lines = (x, max = 4) => list(x, max).map((l) => (typeof l === "string" ? { who: "", text: txt(l) } : { who: txt(l?.who, 60), text: txt(l?.text) })).filter((l) => l.text);
const says = (x, max = 4) => list(x, max).map((l) => txt(l, 160)).filter(Boolean);
/* { Gold: 20 } or [{ thing, n, who }] → [{ thing, n, who? }] */
function changesOf(x) {
  const raw = Array.isArray(x) ? x : x && typeof x === "object" ? Object.entries(x).map(([thing, n]) => ({ thing, n })) : [];
  return raw.slice(0, 8).map((c) => ({ thing: txt(c?.thing, 40), n: Math.round(Number(c?.n)), who: txt(c?.who, 60) }))
    .filter((c) => c.thing && Number.isFinite(c.n) && c.n && Math.abs(c.n) <= 1e6).map(({ who, ...c }) => (who ? { ...c, who } : c));
}
const endingOf = (e) => (e && typeof e === "object" && txt(e.ending, 80) ? { ending: txt(e.ending, 80), said: txt(e.said), change: changesOf(e.change), ...(txt(e.note, 160) ? { note: txt(e.note, 160) } : {}) } : null);

/* One stage, made whole: its verb's fields clamped, or an error per
   problem (`at` is where it sits, for the repair request). */
function readStage(s, at, errs, { custom, nested = false }) {
  if (!s || typeof s !== "object") return errs.push(`${at}: not an object`), null;
  const verb = str(s.verb).toLowerCase();
  const head = {
    verb, title: txt(s.title, 60), level: num(s.level, 1, 5, 2), who: txt(s.who, 60), before: lines(s.before),
    good: says(s.good), bad: says(s.bad), ...(s.onLose === "continue" ? { onLose: "continue" } : {}),
  };
  const err = (m) => { errs.push(`${at} (${verb}): ${m}`); return null; };
  switch (verb) {
    case "clash": {
      const foes = list(s.foes, 3).map((f) => ({
        name: txt(f?.name, 40), hp: num(f?.hp, 10, 200, 40), icon: txt(f?.icon, 20),
        moves: list(f?.moves, 4).map((m) => ({ name: txt(m?.name, 30), ...(Number(m?.heal) > 0 ? { heal: num(m.heal, 1, 60, 8) } : { dmg: pair(m?.dmg, 1, 60, [4, 8]) }) })).filter((m) => m.name),
      })).filter((f) => f.name);
      if (!foes.length) return err("needs foes with names");
      const moves = list(s.moves, 4).map((m) => ({
        name: txt(m?.name, 30), ...(Number(m?.heal) > 0 ? { heal: num(m.heal, 1, 60, 10) } : Number(m?.guard) > 0 ? { guard: Math.min(0.9, Number(m.guard)) } : { dmg: pair(m?.dmg, 1, 80, [6, 10]) }),
        ...(Number(m?.uses) > 0 ? { uses: num(m.uses, 1, 9, 2) } : {}),
      })).filter((m) => m.name);
      return { ...head, foes, ...(moves.length >= 2 ? { moves } : {}), ...(txt(s.stat, 30) ? { stat: txt(s.stat, 30) } : {}) };
    }
    case "sway": {
      const rounds = list(s.rounds, 5).map((r) => ({
        they: txt(r?.they),
        options: list(r?.options, 4).map((o) => ({ text: txt(o?.text, 140), effect: num(o?.effect, -40, 40, 0), reply: txt(o?.reply) })).filter((o) => o.text),
      })).filter((r) => r.options.length >= 2);
      if (rounds.length < 2) return err("needs at least 2 rounds of 2 to 4 options");
      if (rounds.some((r) => !r.options.some((o) => o.effect > 0) || !r.options.some((o) => o.effect < 0))) return err("every round needs an option that helps (effect above 0) and one that hurts (below 0)");
      const start = num(s.start, 0, 90, 35);
      return { ...head, rounds, start, goal: num(s.goal, start + 10, 100, Math.min(100, start + 35)), patience: num(s.patience, 1, 5, 3) };
    }
    case "investigate": {
      const items = list(s.items, 9).map((i) => ({ name: txt(i?.name, 40), icon: txt(i?.icon, 20), look: txt(i?.look, 220), ...(i?.clue ? { clue: true } : {}) })).filter((i) => i.name && i.look);
      const answers = list(s.answers, 5).map((a) => ({ text: txt(a?.text, 120), ...(a?.right ? { right: true } : {}) })).filter((a) => a.text);
      if (items.length < 4) return err("needs at least 4 items, each with a name and what looking at it shows");
      if (items.filter((i) => i.clue).length < 2) return err("at least 2 items must be clues (clue: true)");
      if (answers.length < 2 || answers.filter((a) => a.right).length !== 1) return err("needs 2 to 5 answers with exactly one right: true");
      if (!txt(s.question)) return err("needs the question the player answers");
      return { ...head, prompt: txt(s.prompt), items, question: txt(s.question), answers, looks: num(s.looks, 2, items.length, Math.min(items.length, Math.max(3, items.filter((i) => i.clue).length + 1))) };
    }
    case "infiltrate":
      return { ...head, mode: MODES.infiltrate.includes(s.mode) ? s.mode : "sneak", watchers: says(s.watchers, 3).map((w) => w.slice(0, 40)), obstacles: says(s.obstacles, 6).map((w) => w.slice(0, 30)), chances: num(s.chances, 1, 5, 2) };
    case "craft": {
      const orders = list(s.orders, 3).map((o) => {
        const recipe = Object.fromEntries(Object.entries(o?.recipe && typeof o.recipe === "object" ? o.recipe : {}).slice(0, 5).map(([k, n]) => [txt(k, 24), num(n, 1, 6, 1)]).filter(([k]) => k));
        return { who: txt(o?.who, 40), make: txt(o?.make, 40), recipe, line: txt(o?.line), ...(o?.shake ? { shake: true } : {}) };
      }).filter((o) => o.make && Object.keys(o.recipe).length >= 2);
      if (!orders.length) return err("needs orders, each with make and a recipe of 2 to 5 ingredients");
      return { ...head, orders, shelf: says(s.shelf, 6).map((x) => x.slice(0, 24)) };
    }
    case "gamble":
      return { ...head, game: MODES.gamble.includes(str(s.game)) ? str(s.game) : "21", rounds: num(s.rounds, 1, 5, 3), segments: list(s.segments, 8).map((x) => ({ label: txt(x?.label, 30), ...(x?.good ? { good: true } : {}) })).filter((x) => x.label) };
    case "crack": {
      const mode = MODES.crack.includes(s.mode) ? s.mode : "lock";
      if (mode === "riddle" && (!txt(s.text) || !says(s.answers, 6).length)) return err("a riddle needs text and answers");
      if (mode === "words" && says(s.words, 8).length < 2) return err("words needs 2 to 8 words");
      return {
        ...head, mode, text: txt(s.text, 300), answers: says(s.answers, 6).map((a) => a.slice(0, 60)), hints: says(s.hints, 3), words: says(s.words, 8).map((w) => w.slice(0, 14)),
        answer: txt(s.answer, 12), symbols: says(s.symbols, 8).map((x) => x.slice(0, 4)), pins: num(s.pins, 2, 7, 4), pic: txt(s.pic, 60),
      };
    }
    case "endure": {
      const pressures = list(s.pressures, 6).map((p) => ({
        who: txt(p?.who, 40), text: txt(p?.text), test: MODES.endure.includes(p?.test) ? p.test : "timing", label: txt(p?.label, 30), hit: num(p?.hit, 3, 50, 15),
        options: list(p?.options, 4).map((o) => ({ text: txt(o?.text, 120), effect: num(o?.effect, -50, 30, 0) })).filter((o) => o.text),
      })).filter((p) => p.text && (p.test !== "choose" || p.options.length >= 2));
      if (pressures.length < 3) return err("needs 3 to 6 pressures, each with text (a choose pressure with 2 to 4 options)");
      return { ...head, meter: txt(s.meter, 24) || "Composure", start: num(s.start, 20, 100, 70), pressures };
    }
    case "choose": {
      if (nested) return err("a choose cannot sit inside another choose");
      const options = list(s.options, 4).map((o, i) => ({
        text: txt(o?.text, 140), ...(txt(o?.note, 160) ? { note: txt(o.note, 160) } : {}), change: changesOf(o?.change),
        stages: list(o?.stages, 2).map((x, k) => readStage(x, `${at}.options[${i}].stages[${k}]`, errs, { custom, nested: true })).filter(Boolean),
      })).filter((o) => o.text);
      if (options.length < 2) return err("needs 2 to 4 options");
      return { ...head, prompt: txt(s.prompt), options };
    }
    case "custom": {
      if (!custom) return err("custom is not available here; use an engine");
      const code = str(s.code).trim();
      if (!KIT_CALL.test(code) || code.length > 12000) return err("code must use the kit N and stay under 12000 characters");
      const fallback = readStage(s.fallback, `${at}.fallback`, errs, { custom: false, nested: true });
      if (!fallback || fallback.verb === "choose") return err("needs a fallback stage on an engine");
      return { ...head, code, fallback };
    }
    default:
      return err(`unknown verb; use one of ${[...Object.keys(GAME_VERBS), "choose"].join(", ")}`);
  }
}
/* [a, b] damage, or one number for both */
function pair(x, lo, hi, d) {
  const a = Array.isArray(x) ? x : Number.isFinite(Number(x)) && x !== "" && x != null ? [x, x] : null;
  if (!a) return d;
  const p = [num(a[0], lo, hi, d[0]), num(a[1] ?? a[0], lo, hi, d[1])];
  return p[0] <= p[1] ? p : [p[1], p[0]];
}

/* The designer's spec, checked: { spec, errors }. A spec with errors is
   not played; `errors` goes back to the model once (repairSpecRequest). */
export function readSpec(text, { custom = false } = {}) {
  let v;
  try { v = typeof text === "object" && text ? text : parseModelJson(text).value; } catch (e) { return { spec: null, errors: [`not valid JSON: ${e.message}`] }; }
  const errors = [];
  const stages = list(v.stages, 3).map((s, i) => readStage(s, `stages[${i}]`, errors, { custom })).filter(Boolean);
  const endings = Object.fromEntries(["won", "lost", "mixed"].map((k) => [k, endingOf(v.endings?.[k])]).filter(([, e]) => e));
  const facts = says(v.facts, 5);
  if (!txt(v.title, 80)) errors.push("title is missing");
  if (!txt(v.stakes)) errors.push("stakes is missing");
  if (!facts.length) errors.push("facts: name 1 to 5 things from the story that help here");
  if (!endings.won || !endings.lost) errors.push("endings needs won and lost, each with ending (a short name)");
  if (!stages.length || stages.every((s) => s.verb === "choose" && s.options.every((o) => !o.stages.length))) errors.push("stages: at least one stage on an engine");
  if (errors.length) return { spec: null, errors };
  return {
    spec: {
      title: txt(v.title, 80), theme: GAME_THEMES.includes(str(v.theme).toLowerCase()) ? str(v.theme).toLowerCase() : "nova", place: txt(v.place, 80),
      stakes: txt(v.stakes), facts, people: says(v.people, 4).map((p) => p.slice(0, 60)), intro: lines(v.intro), stages, endings,
    },
    errors: [],
  };
}

/* A plain game on the attempt's engine, for when the designer could not
   make one: the engines' own defaults, with the scene's names. */
export function fallbackSpec(part, { cast = [], theme = "nova" } = {}) {
  const verb = verbOf(part);
  const who = cast[0] || "";
  const stage = {
    clash: { foes: [{ name: who || "Foe", hp: 40 }] },
    sway: { rounds: [0, 1, 2].map(() => ({ options: [{ text: "Be honest", effect: 16 }, { text: "Flatter", effect: 6 }, { text: "Push harder", effect: -14 }, { text: "Offer something", effect: 10 }] })) },
    investigate: { items: ["Desk", "Shelf", "Floor", "Coat", "Window", "Drawer"].map((name, i) => ({ name, look: i < 2 ? "Something here doesn't fit." : "Nothing useful.", clue: i < 2 })), question: "What do you make of it?", answers: [{ text: "Follow the clue", right: true }, { text: "Let it go" }] },
    infiltrate: { watchers: who ? [who] : [] },
    craft: { orders: [{ who, make: part?.title || "The mix", recipe: { Base: 2, Spice: 1, Water: 2 } }] },
    gamble: { game: "21" },
    crack: { mode: "lock" },
    endure: { pressures: ["It starts.", "It gets worse.", "One last push."].map((text) => ({ text, test: "timing" })) },
  }[verb];
  return {
    ...readSpec({
      title: part?.title || "Your move", stakes: part?.stakes || part?.title || "It could go either way.", theme, facts: ["You know what's at stake."], people: who ? [who] : [],
      stages: [{ verb, who, ...stage }], endings: { won: { ending: "Pulled it off" }, lost: { ending: "It went wrong" }, mixed: { ending: "Half of it" } },
    }).spec,
    fallback: true,
  };
}

/* ---------- the designer request ---------- */

const SPEC_FORMAT = `{
  "title": "a few words",
  "theme": one of ${GAME_THEMES.join(", ")},
  "place": "where it happens",
  "stakes": "one line: what is on the line",
  "facts": ["1 to 5 things already said or shown in the story that help here"],
  "people": ["who is there, by their exact names"],
  "intro": [{"who": "Name, or empty to narrate", "text": "a line"}],
  "stages": [ 1 to 3 stages, played in order ],
  "endings": {"won": ENDING, "lost": ENDING, "mixed": ENDING}
}
ENDING: {"ending": "a short name for what happened", "said": "one line of it", "change": {"Gold": 20} or [{"thing": "Trust", "n": -10, "who": "Name"}], "note": "what the story must remember"}
Every stage may have: "title", "level" 1-5, "who" (the person it is against or with), "before": [lines said before it], "good": [their lines when it goes well], "bad": [their lines when it goes badly], "onLose": "continue" (losing it does not end the game; it ends by default).`;

const ENGINE_DOCS = {
  clash: `{"verb": "clash", "foes": [{"name", "hp" 10-200, "icon", "moves": [{"name", "dmg": [min, max]} or {"name", "heal"}]}], "moves": [the player's 2-4 moves: {"name", "dmg": [a, b]} or {"name", "guard": 0.6} or {"name", "heal": 10, "uses": 2}], "stat": "Health" (fight on the player's real stat: the damage stays)}. Timed strikes on the player's turn, blocks on theirs.`,
  sway: `{"verb": "sway", "who", "start" 0-90 (how open they are now), "goal" (where they give in), "patience" 1-5 (bad answers they forgive), "rounds": [2-5 of {"they": "what they say", "options": [3-4 of {"text": "what the player says or does", "effect": -40..40, "reply": "their answer"}]}]}. Options are shuffled. Effects stay hidden until picked, so the right one must be readable from who they are and the facts: the option that uses a fact lands hardest, the one that ignores their nature backfires. Never mark the good one by wording.`,
  investigate: `{"verb": "investigate", "prompt": "what the player is looking for", "items": [4-9 of {"name", "icon", "look": "what examining it shows", "clue": true or left out}], "looks" (how many items they may examine), "question": "what they must conclude", "answers": [2-5 of {"text", "right": true on exactly one}]}. Clues point at the right answer only together, and with the facts; red herrings are plausible.`,
  infiltrate: `{"verb": "infiltrate", "mode": "sneak" (move while watchers look away) or "chase" (dodge between lanes), "watchers": [names], "obstacles": [short words], "chances" 1-5}.`,
  craft: `{"verb": "craft", "orders": [1-3 of {"who", "make": "the thing", "recipe": {"Ingredient": parts, 2-5 ingredients}, "shake": true or left out, "line": "how they ask"}], "shelf": [decoy ingredients]}. The recipe should follow from the story (what they like, what the book said).`,
  gamble: `{"verb": "gamble", "game": "21", "higher" (cards), "duel", "target", "luck" (dice) or "wheel", "who", "rounds" 1-5, "segments": [{"label", "good": true} for a wheel]}.`,
  crack: `{"verb": "crack", "mode": "lock" (pins), "code" ({"answer": "4729" or symbols, "symbols": ["▲","●"]}: a combination the facts hint at), "pattern" (trace a pattern), "riddle" ({"text", "answers": [accepted answers], "hints": [..]}), "puzzle" (a picture in pieces, {"pic": "Name"}) or "words" (find {"words": [...]})}.`,
  endure: `{"verb": "endure", "meter": "Composure" (what is being worn down), "start" 20-100, "pressures": [3-6 of {"who", "text": "what bears down", "test": "timing", "ring", "mash", "hold" or "choose", "label", "hit" 3-50 (what a failure costs), "options": [for choose: {"text", "effect": -50..30}]}]}.`,
  choose: `{"verb": "choose", "who", "prompt", "options": [2-4 of {"text", "note": "what the story remembers", "change": {...}, "stages": [0-2 stages that follow from this option]}]}. A real decision inside the game: an approach, a risk, a side. Branches lead to different stages.`,
};

const CUSTOM_DOC = (u) => `
"custom": a stage you write as code, only for a moment no engine can hold: {"verb": "custom", "code": "async JavaScript using the kit N", "fallback": an engine stage played if the code breaks}. The code runs as the body of an async function; return {won: true, false or null} to hand back to the next stage. The kit:
  Look: N.theme(name) is already set. N.texture(name, {color, a}, el?) paper, parchment, wood, leather, stone, marble, velvet, grain, scanlines, halftone, grid, blueprint, stars, vignette, spotlight. N.ambient("embers|motes|dust|petals|rain|snow|ash|sparkles|fog" or false).
  Parts: N.scene({place, people:[names]}) → {play, foot, status, people: {Name: portrait}} · N.portrait(name) .say(text) .hurt() .joy() .shy() · N.meter(label, value, max) .set(v) · N.lives(n) .set(n) · N.card({icon, title, text}) .flip() · N.die(v) await .roll() · N.shape(name, {size, fill}) · N.icon(shape or emoji, size) · N.button(label, fn)
  Mechanics: await N.timing({zone, label}) → {q: 0 miss, 1 hit, 2 perfect} · await N.ring({x, y}) → {q} · await N.mash({label, need, time}) → {q} · await N.charge({label}) → {q} · await N.pickCard([…], {prompt}) → index · await N.choose([…], prompt, {time}) → index · await N.ask(prompt) → text · await N.say(who, text) · N.tap, N.hold, N.drag(el, {move, drop}), N.keys, N.swipe, N.loop((dt, t) => …)
  Motion: N.anim(el, "pop|rise|slide|wobble|pulse|shake|hurt|shy|lunge|tada") · N.stagger(els, name) · await N.tween(el, {x, y, scale, rotate, opacity}, ms) · N.shake(el) · N.flash(color) · N.burst(x, y) · N.confetti(x, y) · N.float(text, x, y)
  Page: N.el(tag, {class, style, text, onclick}, ...children) · N.add(el, parent?) · N.css(text) · N.html(markup) · N.canvas() · N.sprite(rows, colors, px) · N.stage, N.w, N.h · N.rand, N.int, N.pick, N.shuffle, N.chance
  Results: N.change(thing, n, who?) a real change, shown as it happens · N.note(text) · N.stat(thing, who?) everyone's numbers now · N.you is ${u}.
  No comments, no libraries, no network, no storage, no alert.`;

/* The request that designs a game for an attempt: { system, user }.
   `story`: the story so far as a transcript; `custom`: the model may write a custom stage. */
export function designRequest({ part, world = "", userName = "You", cast = [], stats = "", scene = "", story = "", theme = "", custom = false }) {
  const verb = verbOf(part);
  const system =
    `You design one minigame for a moment in a roleplay story. ${userName}, the player, attempts something whose outcome is uncertain; you turn it into a short game set in this exact scene, played on the engines below. Reply with only JSON, no prose and no code fences.\n\n` +
    `What makes it good:\n` +
    `- It is this moment, never a generic minigame: these people, this place, these details, in the story's voice and language. What ${userName} does with their hands is what they do in the story.\n` +
    `- facts: things already said or shown in the story that matter here (a habit, a weakness, a clue, a name, a number). A player who paid attention wins by them: build them in as the option that lands, the clue that points the way, the code, the recipe.\n` +
    `- ${userName} decides things: options that differ in risk and tone, none obviously right; a choose stage when there is more than one way in.\n` +
    `- People react as themselves: their before, good and bad lines are how they would really talk.\n` +
    `- Real stakes: won, lost and mixed endings, each a short name, one line of what happened and what it changes (only stats, money and things this story has; losing costs something). The stakes the attempt already names are given by the app, so leave them out of change.\n` +
    `- Difficulty follows the numbers: hurt, tired or broke means harder (level 4-5), strong means easier. One stage for a small moment, up to three for a big one.\n` +
    `- No em dashes. Never write ${userName}'s feelings or thoughts.\n\n` +
    `The spec:\n${SPEC_FORMAT}\n\nStages (verb and its fields):\n${Object.values(ENGINE_DOCS).map((d) => `- ${d}`).join("\n")}${custom ? CUSTOM_DOC(userName) : ""}\n\n` +
    `For example (a different story): {"title": "The ledger", "theme": "noir", "place": "The Blue Lantern, back room", "stakes": "The ledger, or Mira calls the guard", "facts": ["Mira hates her boss", "The guard drinks at nine"], "people": ["Mira"], "intro": [{"who": "Mira", "text": "You've got till the guard's back."}], "stages": [{"verb": "choose", "who": "Mira", "prompt": "How do you get the drawer open?", "options": [{"text": "Pick it before nine", "stages": [{"verb": "crack", "mode": "lock", "level": 3, "bad": ["Quieter!"]}]}, {"text": "Ask Mira for the key", "note": "asked Mira to betray her boss", "stages": [{"verb": "sway", "who": "Mira", "start": 30, "goal": 70, "patience": 2, "rounds": [{"they": "Why would I risk it?", "options": [{"text": "He'd never risk it for you.", "effect": 22, "reply": "...No. He wouldn't."}, {"text": "I'll pay.", "effect": 6, "reply": "With what?"}, {"text": "Do it or else.", "effect": -25, "reply": "Get out."}]}, {"they": "And if he finds out?", "options": [{"text": "By nine he won't be in a state to.", "effect": 18, "reply": "Nine. Fine."}, {"text": "He won't.", "effect": -8, "reply": "You don't know him."}, {"text": "Then you come with me.", "effect": 10, "reply": "Bold."}]}]}]}]}], "endings": {"won": {"ending": "The ledger, quietly", "said": "out the back before nine", "change": [{"thing": "Trust", "n": 10, "who": "Mira"}]}, "lost": {"ending": "Caught at the drawer", "said": "the guard came back early", "change": {"Health": -10}, "note": "the guard saw ${userName}'s face"}, "mixed": {"ending": "Half the pages", "said": "tore what fit in a pocket"}}}`;
  const user = [
    world && `The world: ${world}`,
    `The player: ${userName}`,
    cast.length && `People in the story: ${cast.join(", ")}`,
    stats && `Everyone's numbers right now: ${stats}`,
    theme && `This world's game theme: ${theme} (use it).`,
    scene && `Scene notes: ${scene}`,
    `The story so far (newest last):\n${story}`,
    `The attempt: ${part.title || "(untitled)"}${part.stakes ? `. At stake: ${part.stakes}` : ""}.${part.win.length ? ` On a win the app gives: ${part.win.map((e) => `${e.n} ${e.thing}`).join(", ")}.` : ""}${part.lose.length ? ` On a loss it takes: ${part.lose.map((e) => `${e.n} ${e.thing}`).join(", ")}.` : ""}`,
    `Its kind: ${verb} (${GAME_VERBS[verb]}). Build the game on this engine unless another clearly fits the moment better; a choose stage can lead into others.`,
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

/* The second try: the same request, its answer and what was wrong with it. */
export function repairSpecRequest(req, answer, errors) {
  return { system: req.system, user: `${req.user}\n\nYour spec:\n${str(answer).slice(0, 12000)}\n\nIt could not be played: ${errors.slice(0, 8).join("; ")}. Reply with the whole spec fixed, JSON only.` };
}

/* Everyone's numbers for a game to read (N.stat): { you: { Gold: 50,
   Health: 90, Rope: 1 }, cast: { Mira: { Trust: 40 } } }. */
export function gameStats(state) {
  const flat = (x) => Object.fromEntries([x.currency, ...x.stats, ...x.items, ...(x.others || [])].filter(Boolean).map((v) => [v.name, v.n]));
  return state ? { you: flat(state), cast: Object.fromEntries(state.cast.map((c) => [c.name, flat(c)])) } : { you: {}, cast: {} };
}

/* The story text in order: [{ type: "text", text } | { type: "phone", attrs,
   body } | { type: <play kind>, key, …read }]. Text stays as written; a tag
   that cannot be read is dropped. `streaming`: a tag still being written
   at the end is held back, so half a tag never shows. */
export function storyParts(text, { streaming = false } = {}) {
  let s = str(text);
  if (streaming) {
    const open = s.search(/<(phone|choice|game|qte|shop|gain|lose|popup|actions|bar)\b(?![^>]*\/>)(?![\s\S]*<\/\1\s*>)[\s\S]*$/i);
    if (open >= 0) s = s.slice(0, open);
    s = s.replace(/<[a-z/][^>]*$/i, "");
  }
  const out = [];
  let last = 0;
  for (const m of s.matchAll(STORY_TAG)) {
    if (m.index > last) out.push({ type: "text", text: s.slice(last, m.index) });
    last = m.index + m[0].length;
    const kind = m[1].toLowerCase();
    if (kind === "phone") { out.push({ type: "phone", attrs: m[2], body: m[3] }); continue; }
    const t = readTag(kind, m[2], m[3]);
    if (t) out.push({ type: kind, key: tagKey(m[0]), ...t });
  }
  if (last < s.length) out.push({ type: "text", text: s.slice(last) });
  return out.filter((p) => p.type !== "text" || p.text.trim());
}

/* Whether a text has any story tag (cheap check before storyParts). */
export const hasStoryTags = (text) => /<(phone|choice|game|qte|shop|gain|lose|popup|actions|bar)\b/i.test(str(text));

/* ---------- the universe's play settings ---------- */

/* universe.play made whole: { on, made, currency, start, stats, items, cast }
   where stats and items are "Health 100, Sanity 50" lines and cast holds
   each character's line ({ Tom: "120 Gold, Health 80" }). On unless turned
   off; `made` once its numbers were read from the card or typed in. */
export function playOf(universe) {
  const p = universe?.play && typeof universe.play === "object" ? universe.play : {};
  const cast = p.cast && typeof p.cast === "object" && !Array.isArray(p.cast)
    ? Object.fromEntries(Object.entries(p.cast).map(([k, v]) => [clean(k, 60), clean(v, 300)]).filter(([k, v]) => k && v))
    : {};
  return {
    on: !!universe && p.on !== false,
    made: !!(p.made || p.currency || p.stats || p.items),
    currency: clean(p.currency, 30),
    start: num(p.start, 0, 1e9, 0),
    stats: clean(p.stats, 300),
    items: clean(p.items, 300),
    cast,
    /* the look its games share, kept once the designer picks one (replyJob designGame) */
    theme: GAME_THEMES.includes(p.theme) ? p.theme : "",
  };
}

const listOf = (line) => str(line).split(/[,;\n]/).map(amountOf).filter(Boolean);

/* ---------- the state ---------- */

/* The effects one message carries: the gains and losses in its tags, and
   any `m.play` effects (a purchase: [{ thing, n }], n signed). */
export function effectsOf(m) {
  const out = [];
  if (m?.role === "assistant" && hasStoryTags(m.content)) {
    for (const p of storyParts(m.content)) if (p.type === "gain" || p.type === "lose") out.push({ thing: p.thing, n: p.type === "gain" ? p.n : -p.n, ...(p.who ? { who: p.who } : {}) });
  }
  if (Array.isArray(m?.play)) for (const e of m.play) if (e && clean(e.thing) && Number.isFinite(e.n)) out.push({ thing: clean(e.thing, 40), n: e.n, ...(clean(e.who) ? { who: clean(e.who, 60) } : {}) });
  return out;
}

/* A stat runs 0 to 100 (or up to where the world starts it, when higher). */
export const STAT_MAX = 100;

/* Everyone's state now. The persona's at the top: { currency: { name, n }
   | null, stats: [{ name, n }], items: [{ name, n }], others }, and each
   character's the same way in `cast` ([{ name, … }]). A thing counts as the
   currency when it is the universe's currency or a shop's; as a stat when
   the universe or a character's line lists it; anything else is an item
   (shown while above zero). Stats run 0 to STAT_MAX, money never goes below
   zero. `edits`: what the player set by hand ([{ who, thing, n, at }],
   added like a gain right after message `at`, or last; no `who` is the
   persona); `you`: the persona's name, so a tag naming them counts as
   theirs. `turns`: what each message moved, person by person (turnOf). */
export function playState(universe, messages = [], { edits = [], you = "" } = {}) {
  const p = playOf(universe);
  /* numbers kept for a character the universe no longer has are dropped */
  const here = Array.isArray(universe?.characters) ? new Set(universe.characters.map((c) => clean(c?.name, 60).toLowerCase())) : null;
  const castLines = Object.entries(p.cast).filter(([name]) => !here || here.has(clean(name, 60).toLowerCase())).map(([name, line]) => [name, listOf(line)]);
  const currencies = new Set(p.currency ? [p.currency.toLowerCase()] : []);
  const statNames = new Set([...listOf(p.stats), ...castLines.flatMap(([, l]) => l)].map((x) => x.thing.toLowerCase()).filter((k) => !currencies.has(k)));
  const me = clean(you).toLowerCase();
  const people = new Map();
  /* each person's ceiling per stat, "who\nstat" */
  const tops = new Map();
  /* a tag may name a character short ("Karina" for "Karina (Yu Jimin)"): it is that character, not a new person */
  const names = (universe?.characters || []).map((c) => clean(c?.name, 60)).filter(Boolean);
  const base = (n) => n.toLowerCase().replace(/\s*\(.*?\)\s*/g, " ").trim();
  const alias = new Map();
  for (const n of names) { alias.set(n.toLowerCase(), n); if (!alias.has(base(n))) alias.set(base(n), n); }
  const firsts = new Map();
  for (const n of names) { const f = base(n).split(/\s+/)[0]; firsts.set(f, firsts.has(f) ? null : n); }
  const canon = (w) => { const x = clean(w, 60); return alias.get(x.toLowerCase()) || alias.get(base(x)) || firsts.get(base(x)) || x; };
  const add = (who, thing, n, start = false) => {
    who = canon(who);
    let k = clean(who, 60).toLowerCase();
    if (k === me) k = "";
    if (!people.has(k)) people.set(k, { name: clean(who, 60), counts: new Map() });
    const counts = people.get(k).counts;
    const t = thing.toLowerCase();
    const cur = counts.get(t) || { name: thing, n: 0 };
    const stat = statNames.has(t);
    let next = cur.n + n;
    const top = Math.max(tops.get(`${k}\n${t}`) || STAT_MAX, start ? next : 0);
    if (stat) { tops.set(`${k}\n${t}`, top); next = Math.min(next, top); }
    if (next < 0 && (stat || currencies.has(t))) next = 0;
    counts.set(t, { name: cur.name, n: next });
    return { k, who: k ? people.get(k).name : clean(you, 60), thing: cur.name, before: cur.n, after: next, stat, top };
  };
  const edit = (e) => add(e.who || "", clean(e.thing, 40), e.n);
  const okEdit = (e) => e && clean(e.thing) && Number.isFinite(e.n);
  const ids = new Set(messages.map((m) => m?.id).filter(Boolean));
  const editsAt = new Map();
  const late = [];
  for (const e of (Array.isArray(edits) ? edits : []).filter(okEdit)) {
    if (e.at && ids.has(e.at)) editsAt.set(e.at, [...(editsAt.get(e.at) || []), e]);
    else late.push(e);
  }
  people.set("", { name: "", counts: new Map() });
  if (p.currency) add("", p.currency, p.start, true);
  for (const x of listOf(p.stats)) add("", x.thing, x.n, true);
  for (const x of listOf(p.items)) add("", x.thing, x.n, true);
  for (const [name, line] of castLines) for (const x of line) add(name, x.thing, x.n, true);
  const turns = new Map();
  for (const m of messages) {
    if (!m) continue;
    if (!m.hidden) {
      if (m.role === "assistant" && hasStoryTags(m.content)) {
        for (const part of storyParts(m.content)) if (part.type === "shop" && part.currency) currencies.add(part.currency.toLowerCase());
      }
      const moved = turnOf(effectsOf(m).map((e) => add(e.who || "", e.thing, e.n)));
      if (moved.length) turns.set(m.id, moved);
    }
    for (const e of editsAt.get(m.id) || []) edit(e);
  }
  for (const e of late) edit(e);
  const view = (counts) => {
    const all = [...counts.entries()];
    const cur = all.find(([k]) => currencies.has(k) && (!p.currency || k === p.currency.toLowerCase())) || all.find(([k]) => currencies.has(k));
    return {
      currency: cur ? cur[1] : null,
      stats: all.filter(([k]) => statNames.has(k)).map(([, v]) => v),
      items: all.filter(([k, v]) => !statNames.has(k) && !currencies.has(k) && v.n > 0).map(([, v]) => v),
      others: all.filter(([k]) => currencies.has(k) && cur && k !== cur[0]).map(([, v]) => v),
    };
  };
  return {
    ...view(people.get("").counts),
    cast: [...people.entries()].filter(([k]) => k).map(([, x]) => ({ name: x.name, ...view(x.counts) })),
    turns,
  };
}

/* One message's moves, person by person, the persona first:
   [{ who, you?, changes: [{ thing, n, now, stat?, peak?, bottom? }] }].
   `n` is what really moved (a stat already at 100 gains nothing); `peak`
   a stat that reached its ceiling, `bottom` one that hit zero. */
function turnOf(moves) {
  const by = new Map();
  for (const c of moves) {
    const key = `${c.k}\n${c.thing.toLowerCase()}`;
    by.set(key, by.has(key) ? { ...by.get(key), after: c.after } : c);
  }
  const out = [];
  for (const c of by.values()) {
    const n = c.after - c.before;
    if (!n) continue;
    let person = out.find((x) => x.k === c.k);
    if (!person) out.push((person = { k: c.k, who: c.who, ...(c.k ? {} : { you: true }), changes: [] }));
    person.changes.push({
      thing: c.thing, n, now: c.after,
      ...(c.stat ? { stat: true } : {}),
      ...(c.stat && c.before < c.top && c.after >= c.top ? { peak: true } : {}),
      ...(c.stat && c.before > 0 && c.after <= 0 ? { bottom: true } : {}),
    });
  }
  return out.sort((a, b) => !!b.you - !!a.you).map(({ k, ...x }) => x);
}

/* universe.play with one more stat, for the persona and every character
   named (their own lines), all starting at `value`. Unchanged when they
   already have it. */
export function withStat(play, name, value, names = []) {
  const p = play && typeof play === "object" ? play : {};
  const stat = clean(name, 30);
  if (!stat) return p;
  const n = num(value, 0, 1e9, 0);
  const add = (line) => (listOf(line).some((x) => x.thing.toLowerCase() === stat.toLowerCase()) ? clean(line, 300) : [clean(line, 300), `${stat} ${n}`].filter(Boolean).join(", "));
  const cast = { ...(p.cast && typeof p.cast === "object" ? p.cast : {}) };
  for (const c of names.map((x) => clean(x, 60)).filter(Boolean)) cast[c] = add(cast[c]);
  return { ...p, made: true, stats: add(p.stats), cast };
}

/* One person's state: the persona's ("" or their name) or a character's. */
export function stateOf(state, name, you = "") {
  const k = clean(name).toLowerCase();
  if (!state || !k || k === clean(you).toLowerCase()) return state;
  return state.cast.find((c) => c.name.toLowerCase() === k) || null;
}

/* How much of a thing the persona has now (0 when none). */
export function haveOf(state, thing) {
  const k = str(thing).toLowerCase();
  return [state.currency, ...state.stats, ...state.items, ...(state.others || [])].find((x) => x && x.name.toLowerCase() === k)?.n || 0;
}

/* "35 Gold · Health 90 · Rope, Torch ×2": the state in one line, or "". */
export function stateLine(state) {
  const parts = [];
  if (state.currency) parts.push(`${state.currency.n} ${state.currency.name}`);
  for (const o of state.others || []) parts.push(`${o.n} ${o.name}`);
  for (const s of state.stats) parts.push(`${s.name} ${s.n}`);
  if (state.items.length) parts.push(state.items.map((i) => (i.n > 1 ? `${i.name} ×${i.n}` : i.name)).join(", "));
  return parts.join(" · ");
}

/* ---------- the prompt ---------- */

/* The rules, in the universe's fixed system block (cached: never changes
   turn to turn). The state rides at the end (playNote). */
export const PLAY_RULES = (u, p) =>
  `[Play]\nThis world is played like a story game, and the player came to play: besides prose, a reply carries these elements whenever the moment fits one. Never narrate past a decision or an attempt that could be played. At most two in a reply, and never a moment invented just to have one:\n` +
  `- A decision that matters: <choice title="what is at stake"><option>what ${u} could say or do</option>…</choice>, always exactly 4 short options in ${u}'s voice, none obviously right. Add timer="10" when there is no time to think, and remember="Name will remember that." on an option with lasting consequences. End the reply right after it; never pick for ${u}.\n` +
  `- When ${u} tries something whose outcome is uncertain (${Object.entries(GAME_VERBS).map(([v, d]) => `${v}: ${d}`).join("; ")}), never narrate the result: end the reply on the attempt with <game verb="…" title="a few words" stakes="one line: what is on the line" win="20 ${p.currency || "Gold"}" lose="7 ${listOf(p.stats)[0]?.thing || "Health"}"/>. verb is the kind of attempt from that list; win and lose are what a win gives and a loss takes (either may be left out). Only for a real attempt the story has reached, never one invented to have a game. ${u} chooses to play it (a game is built for this scene), roll for it or let the story decide; you will be told exactly how it went, what changed and what happened in it, and the next reply opens on that.\n` +
  `- A gauge for something the scene tracks over several replies (a ritual, a fuse, a chase, trust, an alarm): <bar label="Fuse" value="30" max="100"/>, moved in later replies.\n` +
  `- Something ${u} can buy here: <shop name="…" currency="${p.currency || "the local money"}"><item price="15" note="what it is">Rope</item>…</shop>, prices that fit the world.\n` +
  `- When someone really gets or loses something: <gain>20 ${p.currency || "Gold"}</gain>, <lose>1 Rope</lose> for ${u}; for anyone else add who="Name": <lose who="Name">3 ${listOf(p.stats)[0]?.thing || "Health"}</lose>. Only what the story shows. An amount is what that moment is worth, with no usual step: 1 or 2 for a flicker, 40 or more for a real blow, the whole stat when something breaks.` +
  (p.stats
    ? ` The stats (${listOf(p.stats).map((x) => x.thing).join(", ")}) run 0 to ${STAT_MAX} and move with what happens to each person, ${u} and the others alike. They are how each person is right now, so play them: everyone's numbers are at the end of the prompt, and they shape what each character says and does (someone near the top or bottom of a stat shows it). A stat that reaches ${STAT_MAX} or 0 is a turning point: the story changes there, with something drastic.\n`
    : "\n") +
  `- A notable moment (a discovery, a new place, a consequence): <popup title="…">one line</popup>.\n` +
  `- When the way forward is open: <actions><action>…</action>…</actions>, always exactly 4 things ${u} could do next.\n` +
  `Elements follow the world's tone and rules. Never put them inside dialogue, and never write ${u}'s choice, action or result.`;

/* Everyone's numbers, for the end of the prompt: the persona's, then one
   short line for every character that has any, then any stat that hit its
   limit since the newest reply (that reply's own tags, and what the
   persona did after it), which the reply being written must play out. */
export function playNote(universe, messages, userName = "You", edits = []) {
  const p = playOf(universe);
  if (!p.on) return "";
  const s = playState(universe, messages, { edits, you: userName });
  const mine = stateLine(s);
  const others = s.cast.map((c) => [c.name, stateLine(c)]).filter(([, l]) => l).map(([n, l]) => `${n}: ${l}`);
  const since = Math.max(0, messages.findLastIndex((m) => m?.role === "assistant" && !m.hidden));
  const hit = messages.slice(since).flatMap((m) => s.turns.get(m?.id) || [])
    .flatMap((x) => x.changes.filter((c) => c.peak || c.bottom).map((c) => `${x.who || userName}'s ${c.thing} hit ${c.now}`));
  return [
    mine && `[${userName} has: ${mine}. Costs and rewards follow from this; ${userName} cannot spend what they do not have.]`,
    others.length && `[The others, as they are right now (their numbers drive what each of them says and does): ${others.join("; ")}.]`,
    hit.length && `[Just now: ${[...new Set(hit)].join("; ")}. A stat at its limit is a turning point: this reply plays it out with something drastic that changes the story (an outburst, a confession, a collapse, a fight, leaving, giving in, a breakthrough), never just a mention. For ${userName}, the world and the people present react to it; never write ${userName}'s actions.]`,
    `[Play: when ${userName} attempts something uncertain, end on it with a <game verb title stakes/> tag; at a real decision, a <choice>. Move stats by what the moment is worth.]`,
  ].filter(Boolean).join("\n");
}

/* ---------- the numbers, read from the card ----------

   With play on and nothing set yet, the story model reads the universe
   once (replyJob setupPlay, or the editor's Read the card) and picks what
   this world counts: its money, the stats its stories turn on, a few
   starting things, and every character's own values. */
export function playSetupRequest(universe) {
  const names = (universe?.characters || []).map((c) => clean(c?.name, 60)).filter(Boolean);
  const system =
    "You set up the numbers a story game would track for a roleplay world. " +
    "Read the world and pick what its stories turn on: the local money (an empty string if money means nothing there), and 2 to 5 stats that fit its genre and tone, such as health, mana, stamina, sanity, fame, reputation, pride, lust, stress or loyalty. " +
    "Stats run 0 to 100 unless the world says otherwise; money fits its economy. " +
    "Give the player a fair start and up to 4 things they carry, and every character listed their own values on the same stats (and money when they would carry some), from who they are. " +
    'Reply with only JSON, no prose and no code fences: {"currency": "Gold", "start": 50, "stats": {"Health": 100, "Mana": 40}, "items": ["Torch", "2 Bandage"], "characters": {"Name": {"Health": 80, "Mana": 90, "Gold": 120}}}';
  const user = `The world of ${clean(universe?.name, 120) || "this story"}:\n\n${cardCastText(universe, { limit: 9000 })}${names.length ? `\n\nCharacters: ${names.join(", ")}` : ""}`;
  return { system, user };
}

/* The model's setup as universe.play fields ({ made, currency, start,
   stats, items, cast }), or null when it gave nothing usable. Only the
   universe's own characters get a line. */
export function parsePlaySetup(text, universe) {
  let v;
  try { v = parseModelJson(text).value; } catch { return null; }
  const pairs = (o) => (Array.isArray(o) ? o.map((x) => [x?.name, x?.value]) : o && typeof o === "object" ? Object.entries(o) : [])
    .map(([k, n]) => [clean(k, 30), num(n, 0, 1e9, NaN)])
    .filter(([k, n]) => k && Number.isFinite(n));
  const line = (list) => list.map(([k, n]) => `${k} ${n}`).join(", ");
  const currency = clean(v.currency, 30);
  const stats = pairs(v.stats).filter(([k]) => k.toLowerCase() !== currency.toLowerCase()).slice(0, 6);
  if (!stats.length && !currency) return null;
  const known = new Map((universe?.characters || []).map((c) => [clean(c?.name, 60).toLowerCase(), clean(c?.name, 60)]).filter(([k]) => k));
  const cast = {};
  for (const [name, o] of Object.entries(v.characters && typeof v.characters === "object" ? v.characters : {})) {
    const real = known.get(clean(name, 60).toLowerCase());
    const l = real && line(pairs(o).slice(0, 8));
    if (l) cast[real] = l;
  }
  return {
    made: true,
    currency,
    start: currency ? num(v.start, 0, 1e9, 0) : 0,
    stats: line(stats),
    items: (Array.isArray(v.items) ? v.items : []).map((x) => clean(x, 40)).filter(Boolean).slice(0, 6).join(", "),
    cast,
  };
}

/* ---------- the play area above the message box (StoryText.jsx PlayDock) ---------- */

const MOVES = new Set(["choice", "game", "qte", "shop", "actions"]);
/* a card the play area draws, never its message (storyVoice.js voiceSegments' card text) */
export const isMoveCard = (text) => /^<(choice|game|qte|shop|actions)\b/i.test(str(text).trim());
/* a purchase line (ChatPage playBuy): the story has not moved on */
const purchase = (m) => m?.role === "system" && Array.isArray(m.play);

/* The id of the message whose game cards can still be played: the newest
   visible message, past any purchases made since. */
export function playTurnId(messages = []) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.hidden || purchase(m)) continue;
    return m.id;
  }
  return null;
}

/* That message's open cards: { m, parts } (choices, quick-time events and
   next actions not yet played, and shops), or null. */
export function openPlays(messages = []) {
  const id = playTurnId(messages);
  const m = id && messages.find((x) => x.id === id);
  if (!m || m.role !== "assistant" || !hasStoryTags(m.content)) return null;
  const parts = storyParts(m.content).filter((p) => MOVES.has(p.type) && (p.type === "shop" || m.played?.[p.key] == null));
  return parts.length ? { m, parts } : null;
}

/* What the story gave, took and marked lately, newest first:
   [{ id, kind: "gain"|"lose"|"popup", text, title? }], at most `max`. */
export function playNews(messages = [], max = 8) {
  const out = [];
  for (let i = messages.length - 1; i >= 0 && out.length < max; i--) {
    const m = messages[i];
    if (!m || m.hidden) continue;
    const here = [];
    if (m.role === "assistant" && hasStoryTags(m.content)) {
      for (const p of storyParts(m.content)) {
        if (p.type === "gain" || p.type === "lose") here.push({ kind: p.type, text: `${p.n !== 1 || /^\d/.test(p.thing) ? `${p.n} ` : ""}${p.thing}` });
        else if (p.type === "popup") here.push({ kind: "popup", title: p.title, text: p.text });
      }
    }
    if (Array.isArray(m.play)) for (const e of m.play) here.push({ kind: e.n < 0 ? "lose" : "gain", text: `${Math.abs(e.n) !== 1 ? `${Math.abs(e.n)} ` : ""}${e.thing}` });
    for (let k = here.length - 1; k >= 0 && out.length < max; k--) out.push({ id: `${m.id}:${k}`, ...here[k] });
  }
  return out;
}
