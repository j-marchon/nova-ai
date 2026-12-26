import { estTokens, historyCut, msgTokens } from "./window.js";
import { anchorVisible } from "./anchor.js";
import { hideGameCode } from "./play.js";

/* ---------- long-term memory and the scene ----------

   Two notes a chat keeps about itself, each written by a short side request
   to the same model, in the background, after a reply has arrived.

   MEMORY — the story so far.
   The conversation window (Settings → Conversation memory) drops the oldest
   messages once a chat outgrows it. Before this, whatever fell off the front
   was simply gone: the character forgot the first night, the name of the
   town, the promise. Now those messages are summarised into a running
   account before they leave, and the account is sent in their place.

   It is tied to the same cut point trimHistory already uses, which only moves
   in steps (window.js historyCut) to keep the provider's prefix cache warm.
   The summary is updated exactly when the cut moves — the one moment the
   cached prefix is lost anyway — so memory costs one request per step (ten
   exchanges, or half a window of long ones) and no extra cache misses at all.

   Nothing is dropped before it has been summarised. trimHistory is told how
   far the summary reaches and never cuts past it, so a summary that is slow,
   failed, or switched off for a while just means a longer window until it
   catches up. (Past twice the budget the window trims anyway; a broken
   summariser must not grow the prompt without limit.)

     chat.memory = { summary, lastId, count, at, error? }

   `lastId` is the last message the summary covers. If that message stops
   existing — the chat was cut back to before it — the summary describes
   events that no longer happened, and it is discarded.

   SCENE — where things stand right now.
   Small models lose track of the physical scene fast: who is in the room,
   what they are wearing, that someone is bleeding, that it is night. Every
   few replies a side request rewrites a short fixed-shape note of it, which
   rides at the end of the prompt, next to the reply-style line. The end of
   the prompt changes every turn anyway, so this never touches the cache.

     chat.scene = { text, lastId, at, error? } */

/* Index of the message a note reaches, or -1 when it is gone. */
export const coveredIndex = (history, note) => (note?.lastId ? history.findIndex((m) => m.id === note.lastId) : -1);

/* How many leading messages the summary covers. */
export function memoryCovered(history, memory) {
  if (!memory?.summary?.trim()) return 0;
  return coveredIndex(history, memory) + 1;
}

/* The summary, only while the message it reaches still exists. */
export function activeSummary(history, memory) {
  return memoryCovered(history, memory) > 0 ? memory.summary.trim() : "";
}

/* What needs summarising before the next request: the messages between what
   the summary covers and where the window now starts. Null when nothing does. */
export function memoryDue(history, budget, memory) {
  const cut = historyCut(history, budget);
  const covered = memoryCovered(history, memory);
  if (cut <= covered) return null;
  return { from: covered, to: cut, previous: covered ? memory.summary.trim() : "" };
}

/* Where one summary request stops. A long chat with memory just switched on
   has more to cover than a small local context holds, and a part of a few
   messages keeps far more detail than fifty at once. */
export function memoryStep(history, from, to, budget) {
  let i = from, n = 0;
  while (i < to && (i === from || n + msgTokens(history[i]) <= budget)) n += msgTokens(history[i++]);
  return i;
}

/* After the chat has been cut back (messages deleted, or a reply regenerated
   further up), keep a note only if what it covers still exists. */
export function keepIfCovered(note, messages) {
  if (!note?.lastId) return note || null;
  return messages.some((m) => m.id === note.lastId) ? note : null;
}

/* After deleting one message: a note that ended on it now ends on the one
   before, which still covers everything else it described. */
export function afterDeleting(note, messages, id) {
  if (!note?.lastId || note.lastId !== id) return note || null;
  const i = messages.findIndex((m) => m.id === id);
  const prev = i > 0 ? messages[i - 1] : null;
  return prev ? { ...note, lastId: prev.id } : null;
}

/* ---------- the scene ---------- */

/* Replies since the scene note was written (all of them when there is none). */
export function repliesSince(history, scene) {
  const from = coveredIndex(history, scene) + 1;
  return history.slice(from).filter((m) => m.role === "assistant").length;
}

/* Due every `every` replies, and after the first exchange when there is no
   note yet — by then the opening has set a scene worth writing down. */
export function sceneDue(history, scene, every) {
  if (!every || every < 1) return false;
  if (!history.some((m) => m.role === "user")) return false;
  const n = repliesSince(history, scene);
  if (!scene?.text?.trim() || coveredIndex(history, scene) === -1) return n >= 1;
  return n >= every;
}

/* ---------- the side requests ---------- */

/* a letter or phone screen drawn in HTML: its words matter to a note, its markup only costs tokens */
const PROP = /<!--\s*HTML_START[\s\S]*?HTML_END\s*-->/gi;

/* "Name: text" lines, the way a transcript reads. A message hidden from the
   AI is left out of every note written from it. */
export function transcript(messages, { userName, charName }) {
  return messages
    .filter((m) => !m.hidden)
    .map((m) => `${m.role === "user" ? userName : m.speaker || charName}: ${hideGameCode(m.content).replace(PROP, (x) => x.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")).trim()}`)
    .join("\n\n");
}

const LANGUAGE = "Write it in the language the story itself is written in.";

/* The memory is a log: how the story opened, then one line for each thing that
   happened, oldest first. A request returns only the new lines and mergeMemory
   adds them, so what is written stays word for word, and a later line settles
   whatever an earlier one says. When the log outgrows its room (prompt.js
   memoryRoom) the same request also shortens some of the older lines.

   It used to keep blocks for the present state too (looks, important facts,
   who knows what), written out again every time. They took four fifths of a
   note's time, went stale, and in a 60-turn test held no fact the log missed. */
export const MEMORY_MIN = 450; // tokens
const SEEN = 500; // tokens of the newest lines a request is shown, enough to carry on from

/* "[LABEL= text]" blocks by lowercase label, "" for text outside one; the last may miss its bracket when the answer was cut off */
function sections(text) {
  const out = new Map();
  for (const raw of String(text || "").trim().split(/\n(?=[ \t]*\[[^\]\n=:]{1,60}[=:])/)) {
    const m = /^\s*\[([^\]\n=:]{1,60})[=:]\s*([\s\S]*?)\]?\s*$/.exec(raw);
    if (m) out.set(m[1].trim().toLowerCase(), { label: m[1].trim(), body: m[2].trim(), raw: raw.trim().replace(/\]?$/, "]") });
    else if (raw.trim()) out.set("", { body: raw.trim() });
  }
  return out;
}
/* every line starts with "- ", or one dash more for each time it was shortened */
const lines = (text) => String(text || "").split("\n").map((l) => l.trim().replace(/\s*\u2014\s*/g, ", ")).filter((l) => /[^-\s\[\]]/.test(l)).map((l) => l.replace(/^(-*)\s*/, (_, d) => `${d || "-"} `));
const bare = (line) => line.replace(/^-+\s*/, "");

/* A saved memory as { head, events }. The head is never rewritten: how the
   story opened, and any block the user added. The state blocks of older
   versions become lines in front of the log, less what was only true then. */
const FACTS = new Set(["side characters", "important strings", "who knows what"]);
function readMemory(text) {
  const head = [], events = [], all = sections(text);
  for (const [key, { label, body, raw }] of all) {
    if (key === "recent" || key === "currently") continue;
    if (!key) events.push(...lines(body));
    else if (FACTS.has(key)) events.push(...lines(body).filter((l) => !/^- (none|nothing)\W*$/i.test(l)));
    else if (/^- *(Appearance|Demeanor):/i.test(body)) events.push(...lines(/^- *Demeanor:\s*(.+)/im.exec(body)?.[1]).map((l) => `- ${label}: ${bare(l)}`));
    else head.push(raw);
  }
  return { head, events: [...events, ...lines(all.get("recent")?.body)] };
}

/* The newest lines that fit in `max` characters, for a prompt that wants where the story is now. */
export function newestMemory(text, max) {
  if (text.length <= max) return text;
  const out = [];
  for (const l of readMemory(text).events.reverse()) {
    if ((max -= l.length + 1) < 0) break;
    out.unshift(l);
  }
  return out.join("\n");
}

/* The lines the next request shortens, as [from, to, level]. Lines still in
   their first words go first, then whichever level takes the most: shortening
   a line twice saves half as much as the first time and loses as many facts.
   A dozen at most, so the answer stays short. */
const levelOf = (line) => /^-*/.exec(line)[0].length;
function toShorten({ head, events }, room) {
  const left = Math.max(room / 2, room - estTokens(head.join("\n")));
  if (estTokens(events.join("\n")) <= left) return [0, 0, 1];
  const size = {};
  for (const l of events) size[levelOf(l)] = (size[levelOf(l)] || 0) + estTokens(l);
  const level = size[1] > left / 16 ? 1 : Number(Object.keys(size).sort((a, b) => size[b] - size[a])[0]);
  const from = events.findIndex((l) => levelOf(l) === level);
  let to = from;
  const most = Math.min(12, Math.ceil(events.filter((l) => levelOf(l) === level).length / 2));
  while (to - from < most && events[to] && levelOf(events[to]) === level) to++;
  return [from, to, level];
}

export function summaryRequest({ previous, messages, userName, charName, room = MEMORY_MIN }) {
  const memory = readMemory(previous);
  const [first, end] = toShorten(memory, room);
  const older = memory.events.slice(first, end);
  const seen = [];
  for (const l of memory.events.slice(end).reverse()) if (estTokens(seen.join("\n")) < SEEN) seen.unshift(l);
  const story = transcript(messages, { userName, charName });
  const most = Math.min(20, Math.max(3, Math.ceil(estTokens(story) / 300)));
  const half = Math.ceil(older.length / 3);
  const system =
    "You keep the long-term memory of an ongoing roleplay: a list of what happened, oldest first. The next part of the story is about to leave the conversation, and the lines you write are all that will be remembered of it.\n\n" +
    "Answer in exactly this format and nothing else:\n" +
    (previous ? "" : "[BEGINNING= the situation the story opened with, in one or two sentences.]\n") +
    (older.length ? `[OLDER= the lines under "Lines to shorten" retold in half as many words: ${half} lines at most, each starting with "- " and covering several of the old ones. Keep names, numbers, promises, secrets, injuries, what someone cannot do or have, and where things are; drop the rest.]\n` : "") +
    `[RECENT= only what is new in the next part, in order: one to ${most} lines, each starting with "- " and under 25 words.]\n\n` +
    "Write facts, not mood: who did what to whom; what was decided, promised, owed or revealed; places, times, numbers and passwords; who has which object now; who was hurt and what someone cannot do; lasting changes in how someone looks, or in how two people stand with each other and why. " +
    "When only some of them know a thing, say who knows and who does not. Join small facts in one line rather than leave one out. " +
    "Skip small talk, description and what the memory already says. Use the names of people, places and things, never \"you\" or \"I\". Record only what the story shows. Never use em-dashes.\n\n" +
    `${LANGUAGE} Keep the bracketed labels as they are.`;
  const user =
    `[Memory so far]\n${[...memory.head, ...seen].join("\n") || "None yet. This is the beginning of the story."}\n\n` +
    (older.length ? `[Lines to shorten]\n${older.join("\n")}\n\n` : "") +
    `[Next part of the story]\n${story}\n\n` +
    /* said again at the end: a small model given only the format copied the old lines out as they were */
    `Return ${older.length ? `the ${older.length} lines to shorten retold in half as many words (${half} lines at most), then ` : previous ? "" : "the beginning, then "}the new lines.`;
  return { system, user };
}

/* The lines a shortening left out altogether: hardly a word of them is in what
   came back. A small model skips one line in six, whatever it was asked. They
   stay word for word while the whole is under three fifths of what it was. */
const wordsOf = (text) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).map((w) => w.slice(0, 5)));
function leftOut(given, back) {
  const there = wordsOf(back.join("\n"));
  let left = given.join("\n").length * 0.6 - back.join("\n").length;
  return given.filter((l) => {
    const words = [...wordsOf(l)];
    return words.length > 2 && words.filter((w) => there.has(w)).length < words.length / 4 && (left -= l.length) > 0;
  });
}

/* The answer to summaryRequest, joined to the memory it was asked about. An
   answer out of format is kept as new lines, so what came before is never lost. */
export function mergeMemory(previous, answer, room = MEMORY_MIN) {
  const memory = readMemory(previous);
  const { head, events } = memory;
  const got = sections(answer);
  const [first, end, level] = toShorten(memory, room);
  const given = events.slice(first, end);
  const older = end ? lines(got.get("older")?.body) : [];
  const again = [...older, ...leftOut(given, older)].map((l) => `${"-".repeat(level + 1)} ${bare(l)}`);
  /* no shorter than what it replaces: the model copied, sometimes every line it has, which would then be there twice */
  const kept = older.length && again.join("\n").length < given.join("\n").length ? [...events.slice(0, first), ...again, ...events.slice(end)]
    /* one that never manages it must not grow the prompt for ever */
    : estTokens(events.join("\n")) > room * 1.25 ? [...events.slice(0, first), ...events.slice(end)] : events;
  const had = new Set(kept.map(bare));
  const news = got.get("recent")?.body ?? [...got].filter(([k]) => k !== "older" && k !== "beginning").map(([, x]) => x.body).join("\n");
  const fresh = lines(news).map((l) => `- ${bare(l)}`).filter((l) => !had.has(bare(l)));
  if (!previous && got.has("beginning")) head.push(got.get("beginning").raw);
  return [...head, `[RECENT=\n${[...kept, ...fresh].join("\n")}]`].join("\n");
}

/* The tracker: where the scene stands right now, in a fixed bracketed
   shape. It is written by a side request every few replies rather than
   appended to each reply, so it costs nothing in the reply itself and never
   shows up in the chat. */
export function sceneRequest({ previous, messages, userName, charName, people = [] }) {
  /* Nova Scope with several main characters: one line each, so who is where,
     wants what and knows what never blurs between them */
  const each = people.length > 1
    ? people.map((n) => `[${n}: here or elsewhere (where), appearance, clothing, state, what they want right now, what they know that others don't.]\n`).join("")
    : `[${charName}: current appearance, clothing, state.]\n`;
  const system =
    "You keep the tracker for an ongoing roleplay: a short record of where the scene stands right now, so the next reply does not contradict it.\n\n" +
    "Answer in exactly this format and nothing else:\n" +
    "[day, date | time (morning, noon, afternoon, evening, night) | location | weather, temp°C]\n\n" +
    each +
    `[${userName}: current appearance, clothing, state.]\n\n` +
    "[Present side characters: name, role, objective right now, mood toward " + userName + " (if any).]\n\n" +
    "[IMPORTANT STRINGS: possible threats, unresolved important threads, objects or details that matter to the story, and anything else that remains relevant.]\n\n" +
    "Keep it factual and concise, under 400 tokens. Estimates are allowed for day, date, time and weather; never invent anything else the story has not established. Never use em-dashes. " +
    `${LANGUAGE}`;
  const user =
    (previous ? `[Tracker so far]\n${previous}\n\n` : "") +
    `[Latest part of the story]\n${transcript(messages, { userName, charName })}\n\n` +
    "Return the updated tracker.";
  return { system, user };
}

/* The messages a scene update reads: everything since the last note, capped
   to the most recent dozen — the scene is about now, not the whole chat. */
export function sceneWindow(history, scene) {
  const from = Math.max(0, coveredIndex(history, scene) + 1);
  const since = history.slice(from);
  return (since.length ? since : history).slice(-12);
}

/* Model output tidied: think blocks, fences and a stray heading dropped. */
export function cleanNote(text) {
  return String(text || "")
    .replace(/<(think|thinking|thought)>[\s\S]*?<\/\1>/gi, "")
    /* cut off while still thinking: all of it is thinking */
    .replace(/<(think|thinking|thought)>[\s\S]*$/i, "")
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/^\s*#+\s*(updated )?(memory|notes|scene|tracker)[^\n]*\n/i, "")
    /* the tracker as it would appear in a reply: wrapper and label dropped */
    .replace(/<\/?details>/gi, "")
    .replace(/^\s*Tracker\s*=\s*\n/i, "")
    .trim();
}

/* ---------- the world tracker (universe chats) ----------

   A universe is a world, not a room: the people in it go on with their own
   lives while the scene is elsewhere. Its tracker is the scene tracker with
   three more lines (who is here and what they are doing, where everyone
   else is, and one thing going on off-screen), written by the same side
   request, so the world moves on without an extra model call. It runs every
   two replies in every universe chat (replyJob.js runNotes).

   The off-screen line is also kept as a short world log on the chat
   (`chat.world.log`, see addHappening), anchored to the message it was
   written after, so a swipe or a branch takes it back out of the story. */

const NO_EM_DASH = "Never use em-dashes.";

export function worldSceneRequest({ previous, messages, userName, worldName, characters = [], locations = [] }) {
  const names = (list) => (list || []).map((x) => (typeof x === "string" ? x : x?.name)).map((s) => String(s || "").trim()).filter(Boolean);
  const people = names(characters);
  const places = names(locations);
  const world = worldName || "the world";
  const system =
    `You keep the tracker for an ongoing roleplay set in the world of "${world}": a short record of where the scene stands right now and what the rest of the world is doing, so the next reply does not contradict it and the world keeps moving.\n\n` +
    "Answer in exactly this format and nothing else:\n" +
    "[day, date | time (morning, noon, afternoon, evening, night) | location | weather, temp°C]\n\n" +
    "[Here: everyone present in the scene, and what each of them is doing right now.]\n" +
    /* one line per character present, as in a Scope chat (sceneRequest), so
       who wants and knows what never blurs between them */
    "[Name: appearance, clothing, state, what they want right now, what they know that others don't.]\n(one block for each character of the world who is present)\n" +
    `[${userName}: current appearance, clothing, state.]\n\n` +
    `[Elsewhere:\n- Name: where they are, what they are up to and why\n(one line for every character of the world who is not present)]\n\n` +
    '[Happening: one thing going on off-screen right now that could reach this scene, or "quiet".]\n\n' +
    "[IMPORTANT STRINGS: possible threats, unresolved important threads, objects or details that matter to the story, and anything else that remains relevant.]\n\n" +
    (people.length ? `The characters of this world: ${people.join(", ")}.\n` : "") +
    (places.length ? `Its places: ${places.join(", ")}.\n` : "") +
    "Characters move only in ways the story and the time that has passed allow, each following their own goals, plans and routine; someone who just left cannot be across the world a minute later. " +
    "Keep what the story has established; where it has not said where someone is, give them a plausible place and activity that fits who they are. " +
    `The Happening line is small and concrete (a visitor on the way, news spreading, weather turning, a plan going ahead), not a twist; write "quiet" when nothing would. ` +
    `Keep it factual and concise, under 450 tokens. Estimates are allowed for day, date, time and weather. ${NO_EM_DASH} ${LANGUAGE}`;
  const user =
    (previous ? `[Tracker so far]\n${previous}\n\n` : "") +
    `[Latest part of the story]\n${transcript(messages, { userName, charName: world })}\n\n` +
    "Return the updated tracker.";
  return { system, user };
}

/* The bracketed blocks of a tracker note, as [label, body] pairs. A block
   runs from its opening bracket to the first closing one, across lines. */
function noteBlocks(text) {
  const out = [];
  const s = String(text || "");
  let i = 0;
  while ((i = s.indexOf("[", i)) !== -1) {
    const end = s.indexOf("]", i + 1);
    if (end === -1) { out.push(s.slice(i + 1).trim()); break; }
    out.push(s.slice(i + 1, end).trim());
    i = end + 1;
  }
  return out;
}

const labelled = (blocks, label) => {
  const re = new RegExp(`^\\**${label}\\**\\s*[:=]\\s*`, "i");
  const hit = blocks.find((b) => re.test(b));
  return hit == null ? null : hit.replace(re, "").trim();
};

/* Time, place and weather from a tracker's first line: the first block
   with `|` in it ("day, date | time | location | weather"). */
export function sceneHead(text) {
  const head = noteBlocks(text).find((b) => b.split("|").length >= 3);
  if (!head) return { when: "", place: "", weather: "" };
  const parts = head.split("|").map((p) => p.trim());
  return { when: parts.slice(0, 2).filter(Boolean).join(", "), place: parts[2] || "", weather: parts.slice(3).filter(Boolean).join(", ") };
}

const QUIET = /^(quiet|none|nothing|n\/a|-)?[.!]?$/i;

/* A world tracker note, read: tolerant of missing or reordered lines. */
export function parseWorldNote(text) {
  const blocks = noteBlocks(text);
  const { when, place, weather } = sceneHead(text);
  const here = labelled(blocks, "Here") || "";
  const rawElse = labelled(blocks, "Elsewhere") || "";
  const elsewhere = [];
  for (const line of rawElse.split(/\n|;\s*(?=[^;]*[:,])/)) {
    const l = line.replace(/^\s*[-*•]\s*/, "").trim();
    if (!l || /^\(.*\)$/.test(l)) continue;
    const m = l.match(/^\**([^:,]{1,60}?)\**\s*[:,]\s*(.+)$/);
    if (m) elsewhere.push({ name: m[1].trim(), text: m[2].trim() });
  }
  const h = (labelled(blocks, "Happening") || "").trim();
  const happening = QUIET.test(h.replace(/^["']|["']$/g, "")) ? "" : h;
  return { when, place, weather, here, elsewhere, happening };
}

/* lower case letters and digits only, without a leading "the" */
export const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim().replace(/^the /, "");
export const firstName = (name) => norm(name).split(" ")[0] || "";

/* a note names someone, by the full name or the first */
export const mentions = (text, name) => {
  const t = ` ${norm(text)} `;
  const full = norm(name);
  const first = firstName(name);
  return !!full && (t.includes(` ${full} `) || (first.length > 2 && t.includes(` ${first} `)));
};

/* ---------- the world log ---------- */

export const WORLD_LOG_CAP = 12;

const wordSet = (t) => new Set(String(t || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2));
/* the same thing said twice in a row, more or less */
export function nearDuplicate(a, b) {
  const x = wordSet(a), y = wordSet(b);
  if (!x.size || !y.size) return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  let same = 0;
  for (const w of x) if (y.has(w)) same++;
  return same / Math.min(x.size, y.size) >= 0.7;
}

/* The chat's world after the tracker wrote `happening` after `anchor`:
   appended unless it is empty or repeats the newest entry, oldest dropped
   past the cap. Returns the same world when nothing changes. */
export function addHappening(world, happening, anchor, id, messages) {
  const log = Array.isArray(world?.log) ? world.log : [];
  const text = String(happening || "").trim().slice(0, 300);
  if (!text || !anchor?.id) return world;
  /* compared with the newest line still part of the story, not one hidden
     on another swipe (when the messages are given) */
  const shown = Array.isArray(messages) ? log.filter((e) => anchorVisible(e?.anchor, messages)) : log;
  if (shown.length && nearDuplicate(shown[shown.length - 1].text, text)) return world;
  return { ...(world || {}), log: [...log, { id, text, anchor }].slice(-WORLD_LOG_CAP) };
}

/* The log entries still part of the story (anchor.js). */
export function visibleLog(chat) {
  const log = Array.isArray(chat?.world?.log) ? chat.world.log : [];
  return log.filter((e) => e && typeof e.text === "string" && anchorVisible(e.anchor, chat?.messages));
}


/* ---------- when a reply style brings its own memory ----------

   Some presets ask the model to write a tracker or a running summary itself.
   Nova keeps one too, so both would be sent and both kept up to date. A chat
   can switch Nova's off for itself (chat.memoryOff), without touching the
   settings other chats use. */
export const MEMORY_PARTS = {
  scene: { label: "Scene tracker", off: (s) => ({ ...s, sceneEvery: 0 }) },
  summary: { label: "Story summary", off: (s) => ({ ...s, memoryOn: false }) },
  recall: { label: "Recall", off: (s) => ({ ...s, ragOn: false }) },
};

/* The settings as this chat sees them: its own switches applied */
export function withChatMemory(settings, chat) {
  const off = chat?.memoryOff;
  if (!off) return settings;
  return Object.keys(MEMORY_PARTS).reduce((s, k) => (off[k] ? MEMORY_PARTS[k].off(s) : s), settings);
}

/* The app's settings with Nova's own `parts` switched off, for every chat */
export function memoryOffEverywhere(settings, parts) {
  return (parts || []).reduce((s, k) => (MEMORY_PARTS[k] ? MEMORY_PARTS[k].off(s) : s), settings);
}

/* What in the active reply style does the job of something Nova keeps:
   [{ part, why }]. `style` is genParams(settings); `settings` says which of
   Nova's own are on. Looked for in the prompt text and its display scripts. */
export function memoryConflicts(style, settings, chat) {
  if (!style?.custom) return [];
  const text = [style.prompt, style.post, ...(style.inject || []).map((x) => x.text), ...(style.modes ? Object.values(style.modes) : [])].filter(Boolean).join("\n");
  const shown = (style.display || []).map((r) => r.name).join("\n");
  const found = [];
  const seen = (part) => !chat?.memoryOff?.[part];
  if (seen("scene") && settings.sceneEvery > 0 && (/\btracker\b|<scene>|current(ly)? (state|appearance)|present side characters/i.test(text) || /tracker/i.test(shown))) {
    found.push({ part: "scene", why: "Writes its own tracker" });
  }
  if (seen("summary") && settings.memoryOn !== false && /story so far|running summary|\[\s*(beginning|recent)\s*=|summari[sz]e (the|what|everything)|memory (block|summary)|<summary>/i.test(text)) {
    found.push({ part: "summary", why: "Keeps its own summary" });
  }
  if (seen("recall") && settings.ragOn && /relevant (past|previous) (messages|events)|recall|vector/i.test(text)) {
    found.push({ part: "recall", why: "Brings back older messages itself" });
  }
  return found;
}
