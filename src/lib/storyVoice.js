/* ---------- how the story speaks with several voices ----------

   The multi-character rules from the Shiro-Mixtape preset (see the
   natural-roleplay skill), for Nova Scope and universes: who speaks, how
   they play off each other, where a reply hands back. And the one reader of
   the speaker blocks those replies are written in (**Name:** on its own
   line), so the chat shows each voice apart. Pure, no imports. */

/* The lines scopeNote adds under "How the scene works". */
export const SCENE_VOICE = (u) => [
  `- Present characters with a reason to act or react get room to do it; one who would stay quiet stays quiet, and a look or a silence can be their whole beat. Never force a line, and never squash someone into one line when they have more to do.`,
  `- Let them play off each other: interruptions, side comments, two of them disagreeing, someone answering a question that was not meant for them.`,
  `- Hand-off: stop where ${u} would naturally answer. If another present person would naturally react first, let them before stopping. Never write past the hand-off to fill space.`,
  `- The people present live on their own: when they would naturally keep going among themselves (an argument, banter, plans, someone stepping in), let them, for several exchanges if it fits, all in this one reply. Hand back as soon as ${u} is spoken to or would naturally act.`,
  `- One question at a time, then wait, like real people.`,
  `- Length follows the moment: a quick exchange stays short; a new scene, action with several beats or several people reacting gets more.`,
  `- Each voice keeps its own way of talking: word choice, rhythm, what they notice. Two people never sound alike.`,
];

/* A speaker label at the start of a line: **Name:** or **Name**: */
const LABEL = /^[ \t]*\*\*([^*\n:]{1,40})(?::\*\*|\*\*:)[ \t]*/;

/* A reply split into its voices: [{ name, text }] in order; `name` is null
   for what comes before the first label (narration, or the only voice of
   a reply with no labels). A label repeated later starts a new block, so a
   conversation that goes back and forth stays in order. */
export function splitVoices(text) {
  const out = [];
  let cur = { name: null, lines: [] };
  for (const line of String(text || "").split("\n")) {
    const m = LABEL.exec(line);
    if (m) {
      if (cur.name || cur.lines.join("\n").trim()) out.push(cur);
      cur = { name: m[1].trim(), lines: [line.slice(m[0].length)] };
    } else cur.lines.push(line);
  }
  if (cur.name || cur.lines.join("\n").trim()) out.push(cur);
  return out.map((b) => ({ name: b.name, text: b.lines.join("\n").trim() })).filter((b) => b.name || b.text);
}

/* Whether a reply has at least two named voices (worth drawing apart). */
export const manyVoices = (text) => new Set(splitVoices(text).filter((b) => b.name).map((b) => b.name.toLowerCase())).size >= 2;

/* Story tags drawn as a card of their own between the voices, never inside
   a speaker's bubble (play.js, phone.js). Gains and losses stay inline. */
const CARD_TAG = /<(phone|choice|qte|shop|popup|actions|game|bar)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi;

/* A reply as a scene draws it: every voice its own bubble, every card its
   own row. [{ name, text } | { card: true, text }] in order, raw text (tags
   kept, labels gone). `name` is null for narration or the chat's own
   speaker. Text after a card that opens with no label is still whoever
   spoke before it; a label said twice in a row is one bubble. A tag still
   being written never matches, so it stays in the text for StoryText to
   hold back. */
export function voiceSegments(text) {
  const s = String(text || "");
  const out = [];
  let who = null;
  const voices = (chunk) => {
    for (const b of splitVoices(chunk)) {
      const name = b.name ?? who;
      who = name;
      const last = out.at(-1);
      if (last && !last.card && last.name === name) last.text += `\n\n${b.text}`;
      else out.push({ name, text: b.text });
    }
  };
  let at = 0;
  for (const m of s.matchAll(CARD_TAG)) {
    voices(s.slice(at, m.index));
    out.push({ card: true, text: m[0] });
    at = m.index + m[0].length;
  }
  voices(s.slice(at));
  return out.filter((x) => x.card || x.text.trim());
}

/* ---------- who says an untagged line ----------

   The Default preset asks for <side name> on every side character's line,
   and a small local model forgets it half the time, naming the speaker in
   the action before the quote instead. So a quote with no tag goes to the
   "Name said" right after it, or else to whoever the narration last named
   as acting: in its own paragraph, or in an action-only paragraph just
   before. One person keeps one colour. The lead (by full or first name),
   the user and lines with no named speaker stay the lead's, and a <side>
   naming the lead is unwrapped, and so is one around narration
   (`"Go," <side name="Dex">he says</side>`), which says whose the quote is. A
   paragraph where several people act names nobody. A name counts as a person only if it shows
   up mid-sentence somewhere (this reply, or `ctx.cast`: the card's text) or
   in a <side>, so "Rain hammers the roof" does not start a voice. With
   `ctx.voices` (chatVoices), each person's tag gets their colour in this chat. */
const NOT_NAMES = new Set("She He They It Its The A An I You We Her His Their Them Then But And As When After Before Now Just Not No Yes This That There What Who Why How If So For With Without In On At To Maybe Perhaps Still Only Even Somewhere Outside Inside Behind Above Below Across Something Someone Everyone Nobody Nothing One Another Every Each All Both Oh Ah Well Okay Hey Mr Mrs Ms Dr Sir Here Where Once Later Finally Instead Meanwhile Suddenly Slowly".split(" "));
const NAME = "[A-Z][a-z'’]+(?: [A-Z][a-z]+)?";
const TOKEN = new RegExp(`<!--\\s*HTML_START[\\s\\S]*?HTML_END\\s*-->|<side\\b([^>]*)>([\\s\\S]*?)<\\/side\\s*>|(["“])(?:[^"“”<>\\n]|<[^>]*>){1,500}?["”]|<[^>]*>|\\n\\s*\\n|(?<=^|[*.!?…]\\s*|\\n|>\\s*)(${NAME})(?=['’]s\\b|,? [a-z])`, "g");
const AFTER = new RegExp(`^(?:<\\/\\w+\\s*>)*[,.!?]?[ \\t]*\\*?[ \\t]*(${NAME})(?=['’]s\\b|[ \\t]+[a-z])`);
const MID = /(?<=[^\s.!?…*"“”>]\s+)[A-Z][a-z]+/g;
const first = (n) => String(n || "").trim().split(/\s+/)[0];

const SIDE_NAME = /\bname\s*=\s*["']([^"']+)["']/i;
const SAID_TAG = /^[ \t]*\*?[ \t]*<side\b([^>]*)>([^<]*)/i;
/* the words inside a <side> are narration about that person, not their speech */
const narrates = (name, body) => !/["“]/.test(body) && (/^[\s*]*(?:[Ss]he|[Hh]e|[Tt]hey|the|his|her)\s+[a-z]/.test(body)
  || name.split(/\s+/).includes(/^[\s*]*(\p{L}*)/u.exec(body)[1]));

/* "Pell" and "Old Pell" are one person; an exact name wins */
const wordsOf = (n) => n.toLowerCase().split(/\s+/);
const sameName = (list, n) => list.find((k) => k.toLowerCase() === n.toLowerCase())
  || list.find((k) => wordsOf(k).includes(n.toLowerCase()) || wordsOf(n).includes(k.toLowerCase()));

/* Side characters' colours (defaultPreset.js VOICE_HUES) in the order a chat's
   people take them, neighbours far apart, so no two of the first eight share one.
   shortcut: a ninth person falls back to the colour of their name's letters, which can repeat; add hues if casts that big are common. */
const HUE_ORDER = ["sky", "rose", "jade", "orchid", "lime", "iris", "coral", "teal"];

/* Everyone who speaks in a chat besides the lead and the user, in order of
   first line: what `ctx.voices` takes. Read once per message. */
const namesIn = new WeakMap();
export function chatVoices(messages, ctx = {}) {
  const list = [];
  const key = `${ctx.char}\n${ctx.user}\n${ctx.cast}`;
  for (const m of messages || []) {
    if (m?.role !== "assistant") continue;
    let hit = namesIn.get(m);
    if (hit?.key !== key) {
      const names = [...tagVoices(m.content, { ...ctx, voices: undefined }).matchAll(/<side\b[^>]*>/gi)].map((t) => SIDE_NAME.exec(t[0])?.[1].trim()).filter(Boolean);
      namesIn.set(m, (hit = { key, names: [...new Set(names)] }));
    }
    for (const n of hit.names) if (!sameName(list, n)) list.push(n);
  }
  return list;
}

/* A <side> with no </side> yet (still being written, or the model forgot) ends with its quote, or its paragraph */
const OPEN_SIDE = /(<side\b[^>]*>)(?!(?:(?!<side\b)[\s\S])*?<\/side\s*>)(\s*["“](?:[^"“”<>\n]|<[^>]*>)*["”]?|(?:(?!\n\s*\n|<side\b)[\s\S])*)/gi;

export function tagVoices(text, ctx = {}) {
  /* a small model often forgets the quote that closes the name */
  const s = String(text ?? "").replace(/(<side\b[^<>"']*?\bname\s*=\s*)(["'])([^"'<>\n]+)>/gi, "$1$2$3$2>").replace(OPEN_SIDE, "$1$2</side>");
  if (!/["“]|<side\b/i.test(s)) return s;
  const voices = ctx.voices ? [...ctx.voices] : null;
  const say = (name, body) => {
    if (voices && !voices.includes(name)) voices.push(name);
    const hue = voices && HUE_ORDER[voices.indexOf(name)];
    return `<side name="${name}"${hue ? ` hue="${hue}"` : ""}>${body}</side>`;
  };
  const lead = new Set([ctx.char, first(ctx.char)].filter(Boolean));
  const user = new Set([ctx.user, first(ctx.user)].filter(Boolean));
  const tagged = [...s.matchAll(/<side\b[^>]*?\bname\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1].trim());
  const known = new Set([...tagged.flatMap((n) => n.split(" ")), ...`${s}\n${ctx.cast || ""}`.match(MID) || []]);
  /* "LEAD", a name, or null when it is not a person */
  const who = (n, sure = false) => {
    if (!n) return null;
    if (lead.has(n) || user.has(n) || lead.has(first(n)) || user.has(first(n))) return "LEAD";
    if (NOT_NAMES.has(first(n))) return null;
    const hit = sameName(voices || [], n) || sameName(tagged, n);
    if (hit) return hit;
    return sure || n.split(" ").some((w) => known.has(w)) ? n : null;
  };
  /* `last`: who spoke before this paragraph, for one that opens on "She" */
  let current = "LEAD", last = "LEAD", spoke = false, fresh = true, out = "", at = 0;
  const acting = new Set(); // in this paragraph
  for (const m of s.matchAll(TOKEN)) {
    out += s.slice(at, m.index);
    at = m.index + m[0].length;
    let piece = m[0];
    if (m[2] !== undefined) {
      const given = SIDE_NAME.exec(m[1])?.[1].trim();
      const name = given ? who(given, true) || given : current === "LEAD" ? null : current;
      if (name === "LEAD" || (given && narrates(given, m[2]))) piece = m[2];
      else if (name && (voices || name !== given)) piece = say(name, m[2]);
      if (name) current = name;
      spoke = true;
    } else if (m[3]) {
      const rest = s.slice(at), tag = SAID_TAG.exec(rest), by = tag && SIDE_NAME.exec(tag[1])?.[1].trim();
      const said = by && narrates(by, tag[2]) ? who(by, true) || by : who((AFTER.exec(rest) || [])[1], true);
      const speaker = said || current;
      if (speaker !== "LEAD") piece = say(speaker, piece);
      current = speaker;
      spoke = true;
    } else if (m[4]) {
      const name = who(m[4]) || (fresh && /^(She|He|They)$/.test(m[4]) ? last : null);
      if (name) acting.add(current = name);
      fresh = false;
    } else if (/^\n\s*\n$/.test(piece)) {
      /* speech after an action-only paragraph is that action's person's */
      if (spoke) last = current;
      if (spoke || acting.size > 1) current = "LEAD";
      acting.clear();
      spoke = false;
      fresh = true;
    }
    if (m[2] !== undefined || m[3]) fresh = false;
    out += piece;
  }
  return out + s.slice(at);
}
