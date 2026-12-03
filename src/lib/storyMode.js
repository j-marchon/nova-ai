/* ---------- Stories: a plain document the model writes into ----------

   KoboldAI's story mode, Nova's way. A story is a card that holds one
   document (`text`). The model continues it from exactly where it stops;
   the user edits anywhere. `premise` is the standing instruction (memory,
   style, what the story is), `authorsNote` a nudge sent just before the
   text; a blank story has neither and the model only sees the text.

   data.stories: [{ id, name, tagline, avatar, premise, opening, text,
   authorsNote, lorebookIds, settings: { length, temperature, autoContinue,
   suggest }, createdAt, updatedAt }]. Pure: no React, storage or requests.

   The text is Markdown-light: **bold**, *italic*, "# " headings, "> "
   quotes and a scene break ("* * *", "***" or "---" on its own line). */

import { DEFAULT_LORE_BUDGET, bookFrom, selectLore } from "./lore.js";

export const STORY_WINDOW = 12000;
/* how much newly pushed-out text waits before it is summarised */
export const STORY_MEMORY_STEP = 3000;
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
    /* the older text, written down short (see storyMemoryStep) */
    summary: str(s.summary),
    summarizedTo: Number.isFinite(s.summarizedTo) && s.summarizedTo > 0 ? Math.floor(s.summarizedTo) : 0,
    lorebookIds: Array.isArray(s.lorebookIds) ? s.lorebookIds.filter((x) => typeof x === "string") : [],
    settings: {
      length: pick(STORY_LENGTHS, st.length, DEFAULT_STORY_SETTINGS.length),
      temperature: pick(STORY_CREATIVITY, st.temperature, DEFAULT_STORY_SETTINGS.temperature),
      autoContinue: pick(STORY_AUTO, st.autoContinue, 0),
      suggest: st.suggest === true,
      autoMemory: st.autoMemory !== false,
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

/* Which lore entries go with this text: the attached books scanned against
   the end of the document (a story has no messages, so no timed effects).
   `lore`: the app's settings (loreOn, loreBudget, loreRecursion). */
export const STORY_SCAN = 2000;
export function storyLore(books, text, lore = {}) {
  if (lore.loreOn === false || !books?.length) return { constant: [], triggered: [] };
  const doc = str(text);
  return selectLore(books, [{ content: doc.slice(-STORY_SCAN) }], { depth: 1, budget: lore.loreBudget || DEFAULT_LORE_BUDGET, recursion: lore.loreRecursion });
}

/* The request for one continuation: { system, user, maxTokens, temperature }.
   `text`: the document as it stands (default story.text); only its last
   STORY_WINDOW characters are sent. `suggest`: a few words for the
   type-ahead line instead of a full chunk. `books`: the attached lorebooks;
   always-on entries go in the instructions, keyword ones just before the
   text's end (as chats split them, for the cache). */
export function storyRequest(story, { text, suggest = false, books, lore } = {}) {
  const s = normalizeStory(story);
  const doc = str(text ?? s.text);
  /* the window, widened back over text the summary has not caught up with yet */
  const edge = Math.max(0, doc.length - STORY_WINDOW);
  const start = s.summary.trim() && s.summarizedTo > 0 && s.summarizedTo < edge ? Math.max(s.summarizedTo, edge - STORY_MEMORY_STEP) : edge;
  const tail = start > 0 ? doc.slice(start) : doc;
  const premise = s.premise.trim();
  const summary = s.summary.trim();
  const note = s.authorsNote.trim();
  const found = storyLore(books, doc, lore);
  const facts = (list) => list.map((e) => e.content.trim()).filter(Boolean).join("\n\n");
  const system = [
    "You are a co-writer working in a plain text document with an author.",
    premise ? `[About this story, always true]\n${premise}` : "",
    summary ? `[The story so far, before the text below]\n${summary}` : "",
    found.constant.length ? `[World info]\n${facts(found.constant)}` : "",
    RULES,
    suggest ? "Write only the next few words, at most one short sentence." : "",
  ].filter(Boolean).join("\n\n");
  const user = [
    found.triggered.length ? `[World info for what is happening now]\n${facts(found.triggered)}` : "",
    tail ? `[The text so far${doc.length > tail.length ? ", its latest part" : ""}]\n${tail}` : "[The text is empty. Begin a story.]",
    note ? `[Author's note for what comes next: ${note}]` : "",
    "Continue from the last character of the text.",
  ].filter(Boolean).join("\n\n");
  return { system, user, maxTokens: suggest ? SUGGEST_TOKENS : s.settings.length, temperature: s.settings.temperature };
}

/* What the summary should take in next: the text that has left the window
   and is not yet in it, { chunk, upTo } or null while it is under `min`.
   It ends at a paragraph or word break so a sentence is not cut. */
export function storyMemoryStep(story, text, min = STORY_MEMORY_STEP) {
  const s = normalizeStory(story);
  const doc = str(text ?? s.text);
  const edge = doc.length - STORY_WINDOW;
  const from = Math.min(s.summarizedTo, Math.max(0, edge));
  if (edge - from < min) return null;
  const raw = doc.slice(from, edge);
  const cut = Math.max(raw.lastIndexOf("\n\n"), raw.lastIndexOf("\n"), raw.lastIndexOf(" "));
  const chunk = cut > raw.length / 2 ? raw.slice(0, cut) : raw;
  return chunk.trim() ? { chunk, upTo: from + chunk.length } : null;
}

/* The request that folds `chunk` into the summary kept so far. */
export function storyMemoryRequest(previous, chunk) {
  return {
    system:
      "You keep the long-term memory of a story being written. You are given the memory so far and the next part of the text; return the updated memory.\n\n" +
      "Plain prose and short bullet points, no headings. Keep who is who, what has happened in order, decisions, promises, secrets, injuries, possessions, relationships, and the names of people and places. " +
      "Compress older events harder than new ones. Stay under 400 words. Write it in the language of the story. Never use em-dashes. No commentary and no preamble, only the memory itself.",
    user: `[Memory so far]\n${previous.trim() || "None yet. This is the beginning of the story."}\n\n[Next part of the text]\n${chunk}\n\nReturn the updated memory.`,
    maxTokens: 700,
    temperature: 0.3,
  };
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

/* ---------- formatting ----------

   The document as blocks, for the read view and the HTML export:
   { type: "h1" | "h2" | "h3" | "quote" | "break" | "p", text }. */
const BREAK = /^\s*(\*\s*\*\s*\*|-{3,}|_{3,}|⁂)\s*$/;
export function storyBlocks(text) {
  const out = [];
  for (const chunk of str(text).replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = chunk.split("\n");
    let para = [];
    const flush = () => { if (para.length) out.push({ type: "p", text: para.join("\n") }); para = []; };
    for (const line of lines) {
      const h = line.match(/^(#{1,3})\s+(.*)$/);
      if (BREAK.test(line)) { flush(); out.push({ type: "break", text: "" }); }
      else if (h) { flush(); out.push({ type: `h${h[1].length}`, text: h[2].trim() }); }
      else if (/^>\s?/.test(line)) { flush(); const last = out.at(-1); const t = line.replace(/^>\s?/, ""); if (last?.type === "quote") last.text += `\n${t}`; else out.push({ type: "quote", text: t }); }
      else para.push(line);
    }
    flush();
  }
  return out.filter((b) => b.type === "break" || b.text.trim());
}

/* The selection [from, to) made bold ("**") or italic ("*"), or plain again
   when it already is. Stars right around it are counted, so italic over
   bold text adds to it ("***") instead of taking the bold off. Returns
   { text, from, to }: the new selection. */
export function wrapSelection(text, from, to, mark) {
  const t = str(text);
  const n = mark.length;
  const run = Math.min(t.slice(0, from).match(/\**$/)[0].length, t.slice(to).match(/^\**/)[0].length);
  if (n === 1 ? run % 2 === 1 : run >= 2) {
    return { text: t.slice(0, from - n) + t.slice(from, to) + t.slice(to + n), from: from - n, to: to - n };
  }
  const inside = t.slice(from, to);
  if (!run && inside.length > 2 * n && inside.startsWith(mark) && inside.endsWith(mark) && (n === 2 || !inside.startsWith("**"))) {
    const bare = inside.slice(n, inside.length - n);
    return { text: t.slice(0, from) + bare + t.slice(to), from, to: from + bare.length };
  }
  return { text: t.slice(0, from) + mark + inside + mark + t.slice(to), from: from + n, to: to + n };
}

/* The line the caret is on made a heading, or a plain line again. */
export function toggleHeading(text, at) {
  const t = str(text);
  const start = t.lastIndexOf("\n", at - 1) + 1;
  const line = t.slice(start).split("\n")[0];
  const bare = line.replace(/^#{1,3}\s+/, "");
  const next = bare === line ? `# ${line}` : bare;
  return { text: t.slice(0, start) + next + t.slice(start + line.length), from: start + next.length, to: start + next.length };
}

/* A scene break at the caret, on its own line with a blank line around it. */
export function insertBreak(text, at) {
  const t = str(text);
  const head = t.slice(0, at).replace(/\s*$/, "");
  const tail = t.slice(at).replace(/^\s*/, "");
  const mid = `${head ? "\n\n" : ""}* * *\n\n`;
  return { text: head + mid + tail, from: head.length + mid.length, to: head.length + mid.length };
}

/* ---------- export and import ---------- */

const esc = (x) => str(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const inlineHtml = (t) => esc(t)
  .replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>")
  .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
  .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
  .replace(/\n/g, "<br>");
const fileBase = (s) => (str(s.name).trim() || "Untitled story").replace(/[\\/:*?"<>|]+/g, "").slice(0, 80);

export const STORY_EXPORTS = [
  { id: "txt", label: "Text", ext: "txt", mime: "text/plain" },
  { id: "md", label: "Markdown", ext: "md", mime: "text/markdown" },
  { id: "html", label: "Web page", ext: "html", mime: "text/html" },
  { id: "nova", label: "Nova story", ext: "nova-story.json", mime: "application/json" },
  { id: "kobold", label: "KoboldAI", ext: "kobold.json", mime: "application/json" },
];

/* One export: { name, data, mime }. `books`: the attached lorebooks, which
   the two JSON kinds carry along. */
export function exportStory(story, kind, books = []) {
  const s = normalizeStory(story);
  const f = STORY_EXPORTS.find((x) => x.id === kind) || STORY_EXPORTS[0];
  const name = `${fileBase(s)}.${f.ext}`;
  const title = str(s.name).trim() || "Untitled story";
  let data;
  if (kind === "md") data = `# ${title}\n\n${s.text.trim()}\n`;
  else if (kind === "html") {
    const body = storyBlocks(s.text).map((b) =>
      b.type === "break" ? '<p class="break">* * *</p>'
        : b.type === "quote" ? `<blockquote>${inlineHtml(b.text)}</blockquote>`
          : b.type === "p" ? `<p>${inlineHtml(b.text)}</p>` : `<${b.type}>${inlineHtml(b.text)}</${b.type}>`).join("\n");
    data = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{max-width:40rem;margin:3rem auto;padding:0 1.25rem;font:18px/1.7 Georgia,serif;color:#1f1f1f;background:#fafafa}h1,h2,h3{line-height:1.25}blockquote{margin:1em 0;padding-left:1em;border-left:3px solid #ccc;color:#555}.break{text-align:center;letter-spacing:.5em;color:#888}@media(prefers-color-scheme:dark){body{color:#e3e3e3;background:#131313}blockquote{border-color:#444;color:#aaa}}</style>
</head><body>\n<h1>${esc(title)}</h1>\n${body}\n</body></html>\n`;
  } else if (kind === "nova") {
    data = JSON.stringify({ nova: "story", version: 1, story: s, lorebooks: books }, null, 2);
  } else if (kind === "kobold") {
    data = JSON.stringify({
      gamestarted: true,
      prompt: s.text,
      memory: [s.premise, s.summary].map((x) => x.trim()).filter(Boolean).join("\n\n"),
      authorsnote: s.authorsNote,
      actions: [],
      worldinfo: books.flatMap((b) => b.entries.map((e) => ({
        key: e.keys.join(","), keysecondary: (e.secondaryKeys || []).join(","), content: e.content, comment: e.comment || "",
        constant: !!e.constant, selective: !!e.selective, folder: null,
      }))),
    }, null, 2);
  } else data = s.text;
  return { name, data, mime: f.mime };
}

/* A story from an imported file: Nova's own, a KoboldAI save (United or
   Lite), or plain text or Markdown. Returns { story, books }: the story with
   new ids, and any lorebooks it brought (to be added to the library and
   attached). Throws with a readable message. */
export function importStory(text, fileName = "") {
  const raw = str(text).replace(/^\uFEFF/, "");
  const base = fileName.replace(/\.(nova-story\.json|kobold\.json|json|txt|md|markdown)$/i, "").trim();
  const fresh = (patch) => normalizeStory({ ...patch, id: undefined, createdAt: undefined, updatedAt: undefined });
  if (/\.json$/i.test(fileName) || /^\s*[{[]/.test(raw)) {
    let j;
    try { j = JSON.parse(raw); } catch { throw new Error("That file is not valid JSON."); }
    if (j?.nova === "story" && j.story) {
      const books = (Array.isArray(j.lorebooks) ? j.lorebooks : []).map((b) => bookFrom(b, "Lorebook")).filter(Boolean);
      return { story: fresh({ ...j.story, lorebookIds: books.map((b) => b.id) }), books };
    }
    if (j && (Array.isArray(j.actions) || "gamestarted" in j || "prompt" in j)) {
      const acts = Array.isArray(j.actions) ? j.actions : j.actions && typeof j.actions === "object" ? Object.values(j.actions) : [];
      const body = str(j.prompt) + acts.map((a) => (typeof a === "string" ? a : str(a?.["Selected Text"] ?? a?.text))).join("");
      const wi = Array.isArray(j.worldinfo) ? j.worldinfo : [];
      const book = wi.length ? bookFrom({ name: `${base || "Story"} world info`, entries: wi }, "World info") : null;
      return {
        story: fresh({ name: base, premise: str(j.memory), authorsNote: str(j.authorsnote), opening: str(j.prompt), text: body, lorebookIds: book ? [book.id] : [] }),
        books: book ? [book] : [],
      };
    }
    throw new Error("Not a story file (Nova or KoboldAI).");
  }
  const h = raw.match(/^\s*#\s+(.+)\n+/);
  const body = h ? raw.slice(h[0].length) : raw;
  if (!body.trim() && !h) throw new Error("That file is empty.");
  return { story: fresh({ name: h ? h[1].trim() : base, text: body }), books: [] };
}
