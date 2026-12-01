/* ---------- Stories: a plain document the model writes into ----------

   KoboldAI's story mode, Nova's way. A story is a card that holds one
   document (`text`). The model continues it from exactly where it stops;
   the user edits anywhere. `premise` is the standing instruction (memory,
   style, what the story is), `authorsNote` a nudge sent just before the
   text; a blank story has neither and the model only sees the text.

   data.stories: [{ id, name, tagline, avatar, premise, opening, text,
   authorsNote, settings: { length, temperature, autoContinue, suggest },
   createdAt, updatedAt }]. Pure: no React, storage or requests. */

export const STORY_WINDOW = 12000;
export const STORY_LENGTHS = [
  { id: 80, label: "Short" },
  { id: 200, label: "Medium" },
  { id: 400, label: "Long" },
];
export const STORY_CREATIVITY = [
  { id: 0.6, label: "Focused" },
  { id: 0.9, label: "Balanced" },
  { id: 1.2, label: "Wild" },
];
export const STORY_AUTO = [
  { id: 0, label: "Off" },
  { id: 2, label: "2" },
  { id: 3, label: "3" },
  { id: 5, label: "5" },
];
export const DEFAULT_STORY_SETTINGS = Object.freeze({ length: 200, temperature: 0.9, autoContinue: 0, suggest: false, textSize: 16 });
export const STORY_TEXT_SIZE = Object.freeze({ min: 13, max: 26 });
/* a suggestion is a few words, never a paragraph */
export const SUGGEST_TOKENS = 30;

const str = (x) => (typeof x === "string" ? x : "");
const pick = (list, v, d) => (list.some((o) => o.id === v) ? v : d);

/* A story made whole: every field there, settings within their choices. */
export function normalizeStory(s = {}) {
  const st = s.settings && typeof s.settings === "object" ? s.settings : {};
  const now = Date.now();
  return {
    ...s,
    id: str(s.id) || `s${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    name: str(s.name),
    tagline: str(s.tagline),
    avatar: s.avatar || null,
    premise: str(s.premise),
    opening: str(s.opening),
    text: typeof s.text === "string" ? s.text : str(s.opening),
    authorsNote: str(s.authorsNote),
    settings: {
      length: pick(STORY_LENGTHS, st.length, DEFAULT_STORY_SETTINGS.length),
      temperature: pick(STORY_CREATIVITY, st.temperature, DEFAULT_STORY_SETTINGS.temperature),
      autoContinue: pick(STORY_AUTO, st.autoContinue, 0),
      suggest: st.suggest === true,
      textSize: Number.isFinite(st.textSize) ? Math.min(STORY_TEXT_SIZE.max, Math.max(STORY_TEXT_SIZE.min, Math.round(st.textSize))) : DEFAULT_STORY_SETTINGS.textSize,
    },
    createdAt: Number.isFinite(s.createdAt) ? s.createdAt : now,
    updatedAt: Number.isFinite(s.updatedAt) ? s.updatedAt : now,
  };
}

const RULES =
  "Continue the text exactly where it stops, mid-sentence or mid-word if that is where it ends. " +
  "Write only the continuation: no title, no preface, no commentary, no notes, and never repeat what is already written. " +
  "Keep the same tense, point of view, voice, formatting and language as the text. " +
  "Specific, grounded, natural writing; no melodrama, clichés or stock phrases; vary sentence length; never use em-dashes. " +
  "If the text is a conversation or a script, keep its format and the speakers' own ways of talking.";

/* The request for one continuation: { system, user, maxTokens, temperature }.
   `text`: the document as it stands (default story.text); only its last
   STORY_WINDOW characters are sent. `suggest`: a few words for the
   type-ahead line instead of a full chunk. */
export function storyRequest(story, { text, suggest = false } = {}) {
  const s = normalizeStory(story);
  const doc = str(text ?? s.text);
  const tail = doc.length > STORY_WINDOW ? doc.slice(doc.length - STORY_WINDOW) : doc;
  const premise = s.premise.trim();
  const note = s.authorsNote.trim();
  const system = [
    "You are a co-writer working in a plain text document with an author.",
    premise ? `[About this story, always true]\n${premise}` : "",
    RULES,
    suggest ? "Write only the next few words, at most one short sentence." : "",
  ].filter(Boolean).join("\n\n");
  const user = [
    tail ? `[The text so far${doc.length > tail.length ? ", its latest part" : ""}]\n${tail}` : "[The text is empty. Begin a story.]",
    note ? `[Author's note for what comes next: ${note}]` : "",
    "Continue from the last character of the text.",
  ].filter(Boolean).join("\n\n");
  return { system, user, maxTokens: suggest ? SUGGEST_TOKENS : s.settings.length, temperature: s.settings.temperature };
}

/* A streamed chunk cleaned the way the rules ask (no em or en dashes). */
export const cleanChunk = (t) => str(t).replace(/\s*[—–]\s*/g, ", ").replace(/,\s*,/g, ",");

/* The document with a chunk added. The stream keeps the model's own
   leading space (so a word cut mid-way can be finished); only a chunk that
   starts with a word straight after punctuation gets one ("ran." + "She"). */
export function joinChunk(doc, chunk) {
  const d = str(doc);
  const c = str(chunk);
  if (!d || !c || /\s$/.test(d) || /^\s/.test(c)) return d + c;
  return /[.,!?;:]$/.test(d) && /^[\p{L}\p{N}"'(]/u.test(c) ? `${d} ${c}` : d + c;
}

/* Words in the document, for the count under the editor. */
export const wordCount = (t) => (str(t).match(/\S+/g) || []).length;
