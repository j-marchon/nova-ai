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
