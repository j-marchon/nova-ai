/* One upstream thread per Nova chat, for the services that keep a
   conversation on their side (Hoplite threads, Antigravity conversations,
   the Gemini app's chats).

   Nova sends the whole chat every time. Sent as is, each reply would start a
   new thread and pay for the agent's own prompt plus the whole history again.
   So the Bridge remembers, per thread, a fingerprint of what the thread has
   seen, and a request that continues it sends only what is new, which the
   service reads from its prompt cache.

   Nova names the chat (`nova_chat`, its id) and a chat has exactly one
   thread, whatever model it uses: a reply Nova tidied before saving it (a
   preset's regex, a speaker label, story tags), a lorebook entry or a new
   memory summary, the window's start moving on: none of these start a new
   thread. A swipe is told to the thread as a rewind. A message edited or
   removed starts the chat's thread over with the chat as it now is, and the
   old thread is deleted (or archived) on the service, so the service never
   keeps what Nova no longer has. A request without a chat id (memory, scene
   notes, the phone, another client) is never kept or tracked.

   Nothing of the chat is kept: only hashes, the ids and the model. */

import crypto from "node:crypto";
import { splitSystemAndTurns, toGeminiWebPrompt } from "../src/lib/subBridge.js";

const KEEP = 60;
const STUBS = 1000;
const hash = (text) => crypto.createHash("sha256").update(String(text)).digest("base64url").slice(0, 22);
/* letters and digits only: a reply Nova trimmed or tidied still matches */
const letters = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/* an older drawn prop is sent as its words alone (defaultPreset.js PROPS) */
const plain = (t) => String(t.content)
  .replace(/<!--\s*HTML_START[\s\S]*?HTML_END\s*-->/gi, (p) => p.replace(/<style\b[\s\S]*?<\/style\s*>|<[^>]*>/gi, " "))
  .replace(/\[prop:/g, "");
const turnHash = (t) => `${t.role[0]}${hash(letters(plain(t)) + (t.images || []).map((p) => `\n${p?.url || p}`).join(""))}`;
/* a short mark for each line of a turn, one after the other */
const MARK = 5;
const lineMarks = (t) => plain(t).split("\n").map(letters).filter(Boolean).map((l) => hash(l).slice(0, MARK));
const splitMarks = (s) => String(s || "").match(/.{5}/g) || [];
const isSystem = (m) => m?.role === "system" || m?.role === "developer";

const text = (m) => splitSystemAndTurns([m]).systemPrompt;
const MAX_SEEN = 400;

/* The chat as a thread sees it: `head` the system messages before the first
   turn (the character, the preset: the cache key when there is no chat
   id), `parts` those same messages one by one, `notes` the system messages
   among the turns (trackers, author's notes: they change from turn to turn),
   `turns` the user and assistant turns. */
export function threadView(messages = []) {
  const first = messages.findIndex((m) => !isSystem(m));
  const head = first < 0 ? messages : messages.slice(0, first);
  const rest = first < 0 ? [] : messages.slice(first);
  return {
    head: hash(splitSystemAndTurns(head).systemPrompt),
    parts: head.map(text).filter(Boolean),
    notes: rest.filter(isSystem).map(text).filter(Boolean),
    turns: splitSystemAndTurns(rest.filter((m) => !isSystem(m))).turns,
  };
}

/* The thread to resume for this chat, or null: { thread, from, swipe, drop,
   edited }. `from` is the first turn the thread has not seen; `drop` how many
   turns the thread saw that the chat no longer has (a swipe is one reply
   dropped); `edited` the turn that is the thread's last reply in other words.
   An older turn that changed or went gives null: the chat starts over.
   `busy` holds ids writing a reply right now; `chat` is Nova's chat id. */
export function findThread(threads = [], key, view, busy = new Set(), chat = null) {
  const hashes = view.turns.map(turnHash);
  if (!hashes.length || !chat) return null;
  const t = threads.find((x) => x.key === key && x.chat === chat);
  if (!t || busy.has(t.id)) return null;
  /* the newest turn of the chat the thread has seen, and where it saw it */
  let i = hashes.length - 1, j = -1;
  for (; i >= 0 && (j = t.turns.lastIndexOf(hashes[i])) < 0; i--);
  if (i < 0 || !sameBefore(t, view.turns, hashes, i, j)) return null;
  let from = i + 1, drop = t.turns.length - j - 1, edited = -1;
  /* the thread's reply, saved by Nova in another form (a preset's regex,
     tags taken out), or seen in pieces and saved whole (Continue) */
  if (drop > 0 && hashes[from]?.startsWith("a") && t.turns[j + 1].startsWith("a")) {
    let k = j + 1;
    while (t.turns[k + 1]?.startsWith("a")) k++;
    edited = from++;
    drop = t.turns.length - k - 1;
  }
  return { thread: t, from, drop, edited, swipe: drop === 1 && t.turns.at(-1).startsWith("a") && from === hashes.length };
}

/* Are the turns before the match (i in the chat, j in the thread) the ones the
   thread saw? Nova puts its own text around the newest messages (a reply
   style, a note at its depth) and takes it off again, so a turn also counts
   as the same when the thread saw all its lines, one of them in that turn.
   shortcut: a line only taken out of an older turn is not noticed, until Nova
   sends that text to the Bridge as system messages (prompt.js attach). */
function sameBefore(t, turns, hashes, i, j) {
  let said = null;
  while (--i >= 0 && --j >= 0) {
    if (hashes[i] === t.turns[j]) continue;
    if (hashes[i][0] !== t.turns[j][0] || turns[i].images) return false;
    said ||= new Set((t.lines || []).flatMap(splitMarks));
    const here = new Set(splitMarks(t.lines?.[j]));
    const now = lineMarks(turns[i]);
    if (!now.every((m) => said.has(m)) || !now.some((m) => here.has(m))) return false;
  }
  return true;
}

/* the system texts a thread is sent: the head's parts too, so a changed
   lorebook entry or summary reaches the thread it belongs to */
const sysOf = (view) => [...view.parts, ...view.notes];

/* What to send to a resumed thread: instructions and notes that were not in
   the request before, which of the earlier ones still count, a word on a
   discarded or edited reply, the new turns and whose turn it is. */
export function resumePrompt(view, found, names = {}) {
  const seen = new Set(found.thread.notes || []);
  const all = sysOf(view);
  const now = new Set(all.map(hash));
  const notes = all.filter((n) => !seen.has(hash(n)));
  const gone = [...seen].filter((h) => !now.has(h)).length;
  if (gone > notes.length) {
    /* one was taken away, not replaced: name those that stay by their opening */
    const stay = all.filter((n) => seen.has(hash(n))).map((n) => `"${n.split("\n")[0].slice(0, 40)}"`);
    notes.push(`[Some earlier instructions or notes no longer apply. Of those sent before, ${stay.length ? `only the ones that start like this still count: ${stay.join(", ")}` : "none still count"}.]`);
  } else if (gone) {
    notes.push("[The instructions and notes above replace earlier ones that no longer apply.]");
  }
  if (found.edited >= 0) notes.push(`[Your last reply now reads:\n${view.turns[found.edited].content}]`);
  if (found.swipe) notes.push("[Your last reply was discarded. Write a new, different reply in its place.]");
  return toGeminiWebPrompt([...notes.map((content) => ({ role: "system", content })), ...view.turns.slice(found.from)], names);
}

/* Remember (or update) a thread after a reply: it has now seen the chat and
   `reply`. `extra` is the service's own (an archived flag, a conversation's
   latest reply ids). A chat keeps one thread: any other it had is let go
   of. The most recently used keep their hashes; older chats keep only their
   thread's id (so deleting the chat still reaches it), up to STUBS. */
export function keepThread(threads = [], { id, key, view, reply, chat, extra = {} }) {
  if (!id || !chat) return threads;
  const before = threads.find((t) => t.id === id);
  const turns = [...view.turns, { role: "assistant", content: reply }].slice(-MAX_SEEN);
  const entry = {
    ...before,
    ...extra,
    id,
    key,
    chat,
    notes: sysOf(view).map(hash).slice(0, MAX_SEEN),
    turns: turns.map(turnHash),
    lines: turns.map((t) => lineMarks(t).join("")),
    at: Date.now(),
  };
  const rest = threads.filter((t) => t.chat && t.id !== id && t.chat !== chat);
  return [entry, ...rest.slice(0, KEEP - 1), ...rest.slice(KEEP - 1, STUBS).map(({ id, key, chat, archived }) => ({ id, key, chat, archived, turns: [], notes: [] }))];
}

/* For the services that cache a prompt's opening (ChatGPT, Claude): the
   system messages among the turns become user text where they stand, so the
   system prompt is only the head and stays the same from turn to turn.
   Merged into it, a tracker that changes every turn made every request a
   cache miss from its first token. */
export function notesInline(messages = []) {
  const first = messages.findIndex((m) => !isSystem(m));
  return first < 0 ? messages : messages.map((m, i) => (i > first && isSystem(m) ? { ...m, role: "user" } : m));
}

/* a stable id for a chat (its Nova id, else its opening) and model, for a
   service that routes requests with the same one to the same cache */
export const cacheKey = (model, messages = [], chat = null) => hash(`${model}\n${chat ? `chat:${chat}` : threadView(messages).head}`);
