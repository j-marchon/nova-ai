/* One upstream thread per Nova chat, for the services that keep a
   conversation on their side (Hoplite threads, Antigravity conversations,
   the Gemini app's chats).

   Nova sends the whole chat every time. Sent as is, each reply would start a
   new thread and pay for the agent's own prompt plus the whole history again.
   So the Bridge remembers, per thread, a fingerprint of what the thread has
   seen, and a request that continues it sends only what is new, which the
   service reads from its prompt cache.

   Nova names the chat (`nova_chat`, its id): a chat then keeps its one thread
   whatever happens in it. A reply Nova tidied before saving it (a preset's
   regex, a speaker label, story tags), a lorebook entry or a new memory
   summary, the window's start moving on: none of these start a new thread.
   A swipe or an edited message is told to the thread as a rewind. Without a
   chat id (another client, a background request) the match is by content
   alone and anything changed starts a new thread (the safe way to be wrong).

   Nothing of the chat is kept: only hashes, the ids and the model. */

import crypto from "node:crypto";
import { splitSystemAndTurns, toGeminiWebPrompt } from "../src/lib/subBridge.js";

const KEEP = 60;
const hash = (text) => crypto.createHash("sha256").update(String(text)).digest("base64url").slice(0, 22);
/* letters and digits only: a reply Nova trimmed or tidied still matches */
const turnHash = (t) => `${t.role[0]}${hash(String(t.content).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""))}`;
const isSystem = (m) => m?.role === "system" || m?.role === "developer";

const text = (m) => splitSystemAndTurns([m]).systemPrompt;
const MAX_SEEN = 400;

/* The chat as a thread sees it: `head` the system messages before the first
   turn (the character, the preset: a thread's identity when there is no chat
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

/* The thread to resume for this chat, or null: { thread, from, swipe, drop }.
   `from` is the first turn the thread has not seen; `drop` how many turns the
   thread saw that the chat no longer has (a swipe is one reply dropped).
   `busy` holds ids writing a reply right now; `chat` is Nova's chat id. */
export function findThread(threads = [], key, view, busy = new Set(), chat = null) {
  const hashes = view.turns.map(turnHash);
  if (!hashes.length) return null;
  if (chat) {
    const t = threads.find((x) => x.key === key && x.chat === chat);
    if (!t || busy.has(t.id)) return null;
    /* the newest turn of the chat the thread has seen, and where it saw it */
    let i = hashes.length - 1, j = -1;
    for (; i >= 0 && (j = t.turns.lastIndexOf(hashes[i])) < 0; i--);
    if (i < 0) return null;
    let from = i + 1, drop = t.turns.length - j - 1;
    /* the thread's reply, saved by Nova in another form (a preset's regex,
       tags taken out): the same reply */
    if (drop > 0 && hashes[from]?.startsWith("a") && t.turns[j + 1].startsWith("a")) { from++; drop--; }
    return { thread: t, from, drop, swipe: drop === 1 && t.turns.at(-1).startsWith("a") && from === hashes.length };
  }
  let best = null;
  for (const t of threads) {
    if (t.chat || t.key !== key || t.head !== view.head || busy.has(t.id)) continue;
    const n = t.turns.length;
    const same = (k) => t.turns.slice(0, k).every((h, i) => h === hashes[i]);
    if (n < hashes.length && same(n) && (!best || n > best.from)) best = { thread: t, from: n, drop: 0, swipe: false };
    else if (n === hashes.length + 1 && same(hashes.length) && t.turns[n - 1].startsWith("a") && (!best || hashes.length > best.from)) best = { thread: t, from: hashes.length, drop: 1, swipe: true };
  }
  return best;
}

/* the system texts a thread is sent: with a chat id the head's parts too,
   so a changed lorebook entry or summary reaches the thread it belongs to */
const sysOf = (view, chat) => (chat ? [...view.parts, ...view.notes] : view.notes);

/* What to send to a resumed thread: instructions and notes it has not seen,
   a word on discarded turns, the new turns and whose turn it is. */
export function resumePrompt(view, found, names = {}) {
  const seen = new Set(found.thread.notes || []);
  const notes = sysOf(view, found.thread.chat).filter((n) => !seen.has(hash(n)));
  if (found.swipe) notes.push("[Your last reply was discarded. Write a new, different reply in its place.]");
  else if (found.drop) notes.push(`[The last ${found.drop === 1 ? "message" : `${found.drop} messages`} of this conversation ${found.drop === 1 ? "was" : "were"} edited or removed. Disregard ${found.drop === 1 ? "it" : "them"}: the conversation continues from here as follows.]`);
  return toGeminiWebPrompt([...notes.map((content) => ({ role: "system", content })), ...view.turns.slice(found.from)], names);
}

/* Remember (or update) a thread after a reply: it has now seen the chat and
   `reply`. `extra` is the service's own (an archived flag, a conversation's
   latest reply ids). The most recently used are kept; a chat keeps one
   thread per model. */
export function keepThread(threads = [], { id, key, view, reply, chat = null, extra = {} }) {
  if (!id) return threads;
  const before = threads.find((t) => t.id === id);
  const seen = new Set(before?.notes || []);
  const entry = {
    ...before,
    ...extra,
    id,
    key,
    ...(chat ? { chat } : {}),
    head: view.head,
    notes: [...sysOf(view, chat).map(hash).filter((h) => !seen.has(h)), ...seen].slice(0, MAX_SEEN),
    turns: [...view.turns, { role: "assistant", content: reply }].map(turnHash).slice(-MAX_SEEN),
    at: Date.now(),
  };
  return [entry, ...threads.filter((t) => t.id !== id && !(chat && t.chat === chat && t.key === key))].slice(0, KEEP);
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
