/* ---------- Play: a universe played like a story game ----------

   With a universe's play on (universe.play, on unless turned off), the story
   model may put game elements into its reply as tags. Nova keeps the tags
   in the stored message (the model reads them back) and draws each one as
   a card (pages/chat/StoryText.jsx):

     <choice title="…" timer="10"><option remember="…">…</option>…</choice>
     <qte time="5" taps="6">Break free!</qte>
     <shop name="…" currency="Gold"><item price="15" note="…">Rope</item></shop>
     <gain>20 Gold</gain>   <lose>10 Health</lose>
     <popup title="…">…</popup>
     <actions><action>…</action>…</actions>

   The state (currencies, stats, items) is never stored: playState folds the
   universe's starting state and every visible message's gains and losses
   (tags in replies, `m.play` effects on the persona's purchases), so a
   swipe, an edit, a deleted message or a branch is always right.

   Pure: no React, no storage. */

export const PLAY_KINDS = ["choice", "qte", "shop", "gain", "lose", "popup", "actions"];
/* every tag the story text may carry, phone.js's <phone> included */
export const STORY_TAG = /<(phone|choice|qte|shop|gain|lose|popup|actions)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;

const str = (x) => (typeof x === "string" ? x : x == null ? "" : String(x));
const clean = (x, max = 200) => str(x).replace(/\s+/g, " ").trim().slice(0, max);
const num = (x, lo, hi, d) => { const n = Number(x); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };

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
      return a && a.n > 0 ? { kind, ...a } : null;
    }
    case "popup": {
      const text = clean(body, 200);
      return text ? { kind, title: clean(attr(attrs, "title"), 60), text } : null;
    }
    case "actions": {
      const list = inner(body, "action").slice(0, 5).map((a) => a.text);
      return list.length ? { kind, list } : null;
    }
    default:
      return null;
  }
}

/* The story text in order: [{ type: "text", text } | { type: "phone", attrs,
   body } | { type: <play kind>, key, …read }]. Text stays as written; a tag
   that cannot be read is dropped. `streaming`: a tag still being written
   at the end is held back, so half a tag never shows. */
export function storyParts(text, { streaming = false } = {}) {
  let s = str(text);
  if (streaming) {
    const open = s.search(/<(phone|choice|qte|shop|gain|lose|popup|actions)\b(?![\s\S]*<\/\1\s*>)[\s\S]*$/i);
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
export const hasStoryTags = (text) => /<(phone|choice|qte|shop|gain|lose|popup|actions)\b/i.test(str(text));

/* ---------- the universe's play settings ---------- */

/* universe.play made whole: { on, currency, start, stats, items } where
   stats and items are "Health 100, Sanity 50" lines. On unless turned off. */
export function playOf(universe) {
  const p = universe?.play && typeof universe.play === "object" ? universe.play : {};
  return {
    on: !!universe && p.on !== false,
    currency: clean(p.currency, 30),
    start: num(p.start, 0, 1e9, 0),
    stats: clean(p.stats, 300),
    items: clean(p.items, 300),
  };
}

const listOf = (line) => str(line).split(/[,;\n]/).map(amountOf).filter(Boolean);

/* ---------- the state ---------- */

/* The effects one message carries: the gains and losses in its tags, and
   any `m.play` effects (a purchase: [{ thing, n }], n signed). */
export function effectsOf(m) {
  const out = [];
  if (m?.role === "assistant" && hasStoryTags(m.content)) {
    for (const p of storyParts(m.content)) if (p.type === "gain" || p.type === "lose") out.push({ thing: p.thing, n: p.type === "gain" ? p.n : -p.n });
  }
  if (Array.isArray(m?.play)) for (const e of m.play) if (e && clean(e.thing) && Number.isFinite(e.n)) out.push({ thing: clean(e.thing, 40), n: e.n });
  return out;
}

/* The persona's state now: { currency: { name, n } | null, stats: [{ name, n }],
   items: [{ name, n }] }. A thing counts as the currency when it is the
   universe's currency or a shop's; as a stat when the universe lists it;
   anything else is an item (shown while above zero). Stats and currency
   never go below zero. */
export function playState(universe, messages = []) {
  const p = playOf(universe);
  const counts = new Map();
  const add = (thing, n) => {
    const k = thing.toLowerCase();
    const cur = counts.get(k) || { name: thing, n: 0 };
    counts.set(k, { name: cur.name, n: cur.n + n });
  };
  const statNames = new Set(listOf(p.stats).map((s) => s.thing.toLowerCase()));
  const currencies = new Set(p.currency ? [p.currency.toLowerCase()] : []);
  if (p.currency) add(p.currency, p.start);
  for (const s of listOf(p.stats)) add(s.thing, s.n);
  for (const i of listOf(p.items)) add(i.thing, i.n);
  for (const m of messages) {
    if (!m || m.hidden) continue;
    if (m.role === "assistant" && hasStoryTags(m.content)) {
      for (const part of storyParts(m.content)) if (part.type === "shop" && part.currency) currencies.add(part.currency.toLowerCase());
    }
    for (const e of effectsOf(m)) {
      add(e.thing, e.n);
      const k = e.thing.toLowerCase();
      if (statNames.has(k) || currencies.has(k)) { const c = counts.get(k); if (c.n < 0) counts.set(k, { ...c, n: 0 }); }
    }
  }
  const all = [...counts.entries()];
  const cur = all.find(([k]) => currencies.has(k) && (!p.currency || k === p.currency.toLowerCase())) || all.find(([k]) => currencies.has(k));
  return {
    currency: cur ? cur[1] : null,
    stats: all.filter(([k]) => statNames.has(k)).map(([, v]) => v),
    items: all.filter(([k]) => !statNames.has(k) && !currencies.has(k) && counts.get(k).n > 0).map(([, v]) => v),
    others: all.filter(([k]) => currencies.has(k) && cur && k !== cur[0]).map(([, v]) => v),
  };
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
  `[Play]\nThis world is played like a story game. Besides prose, a reply may carry these elements, only when the moment calls for one (most replies have none, never more than two):\n` +
  `- A decision that matters: <choice title="what is at stake"><option>what ${u} could say or do</option>…</choice>, 2 to 4 short options in ${u}'s voice, none obviously right. Add timer="10" when there is no time to think, and remember="Name will remember that." on an option with lasting consequences. End the reply right after it; never pick for ${u}.\n` +
  `- A sudden physical moment ${u} must react to: <qte time="5" taps="6">Break free!</qte>. End the reply right after it.\n` +
  `- Something ${u} can buy here: <shop name="…" currency="${p.currency || "the local money"}"><item price="15" note="what it is">Rope</item>…</shop>, prices that fit the world.\n` +
  `- When ${u} really gets or loses something: <gain>20 ${p.currency || "Gold"}</gain>, <lose>1 Rope</lose>${p.stats ? `, and for stats <lose>10 ${listOf(p.stats)[0]?.thing || "Health"}</lose>` : ""}. Only what the story shows.\n` +
  `- A notable moment (a discovery, a new place, a consequence): <popup title="…">one line</popup>.\n` +
  `- When the way forward is open: <actions><action>…</action>…</actions>, 2 to 4 things ${u} could do next.\n` +
  `Elements follow the world's tone and rules. Never put them inside dialogue, and never write ${u}'s choice, action or result.`;

/* The persona's state and what they just did, for the end of the prompt. */
export function playNote(universe, messages, userName = "You") {
  if (!playOf(universe).on) return "";
  const line = stateLine(playState(universe, messages));
  return line ? `[${userName} has: ${line}. Costs and rewards follow from this; ${userName} cannot spend what they do not have.]` : "";
}

/* ---------- the universe hub (UniverseHub.jsx) ---------- */

const MOVES = new Set(["choice", "qte", "shop", "actions"]);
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

/* How many of them wait for a move (a shop never waits). */
export const movesWaiting = (open) => (open ? open.parts.filter((p) => p.type !== "shop").length : 0);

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
    if (purchase(m)) for (const e of m.play) here.push({ kind: e.n < 0 ? "lose" : "gain", text: `${Math.abs(e.n) !== 1 ? `${Math.abs(e.n)} ` : ""}${e.thing}` });
    for (let k = here.length - 1; k >= 0 && out.length < max; k--) out.push({ id: `${m.id}:${k}`, ...here[k] });
  }
  return out;
}
