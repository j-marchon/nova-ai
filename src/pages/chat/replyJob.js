import { activeModel, canReadAhead, completeText, hasKey, readAhead, readLocalServer, servedElsewhere, sourceOf, streamChat } from "../../lib/api.js";
import { userNameOf } from "../../lib/data.js";
import { addHappening, cleanNote, transcript, withChatMemory, memoryCovered, memoryDue, memoryStep, mergeMemory, parseWorldNote, repliesSince, sceneDue, sceneRequest, sceneWindow, summaryRequest, visibleLog, worldSceneRequest } from "../../lib/memory.js";
import { anchorOf } from "../../lib/anchor.js";
import { phoneAccounts, phoneNote } from "../../lib/phone.js";
import { messageStamp } from "../../lib/phoneClock.js";
import { canCustom, designRequest, fallbackSpec, hasStoryTags, parsePlaySetup, playNote, playOf, playSetupRequest, readSpec, repairSpecRequest, storyParts } from "../../lib/play.js";
import { showToast } from "../../lib/toast.js";
import { phoneAfterReply, phoneInlineReply, phoneReplyStarting, requestPhone } from "./phoneJob.js";
import { bannedHits, bannedList, buildApiMessages, historyBudget, historyCeiling, memoryRoom, withPromptRoom } from "../../lib/prompt.js";
import { chatBooks } from "../../lib/lore.js";
import { NOT_A_PERSON, cardCastText, cardScanRequest, castMember, describeRequest, ensembleOf, ensembleTitle, newFromCard, parseCardCast, scopeCandidates, scopeNote, scopeOf } from "../../lib/scope.js";
import { dropReply, keepReply, keptReplies, onLeaving } from "../../lib/drafts.js";
import { addSwipe, editMessage, swipeList } from "../../lib/swipes.js";
import { dropHalfTag, hideNotes, joinContinuation, stripTracker, trimToSentence } from "../../lib/text.js";
import { uid } from "../../lib/util.js";
import { genParams } from "../../lib/styles.js";
import { applyRegex, chatRegex } from "../../lib/tavern.js";
import { msgTokens } from "../../lib/window.js";
import { activity, activityModelLabel, cancelWhere, dismissActivity, runActivity, startActivity } from "../../lib/activity.js";
import { addUsage, noteRequest, noteUsage, replyUsage, tracer, varDiff } from "../../lib/trace.js";
import { withPin } from "../../lib/pins.js";
import { createStreamStore } from "./streamStore.js";

const replies = new Map();
export const waitForReply = chatId => replies.get(chatId) || Promise.resolve();

const running = (key) => activity.get().find(j => j.status === "running" && j.dedupeKey === key);
/* the in-chat phone, unless switched off for every chat in Settings */
const phoneAllowed = (data) => data?.settings?.phoneOn !== false;
const sideLabels = { memory: "Memory Summary", scene: "Scene Notes", describe: "Scope · Describe", scan: "Scope · Card Scan", play: "Play · Read the Card", game: "Play · Game Designer", phone: "Phone", warm: "Reading Ahead" };

/* A local server does one request at a time, so a reply never queues behind
   the notes written after the last one: they stop, and are due again after
   it. Only notes on hold (asked for with "Update now", or the ones without
   which this reply would lose part of the story) are waited for. */
const YIELDS = ["memory", "scene", "warm"];
const notesRuns = new Map();   /* chat id -> its notes, until they are done */
const waiting = new Set();     /* chats with a reply waiting for its notes */
/* the app's data with every update so far in it; getData can be a paint behind */
const newest = update => new Promise(resolve => update(d => { resolve(d); return d; }));
async function makeRoom({ getData, update, chatId, stream, signal }) {
  cancelWhere(j => YIELDS.includes(j.kind) && !j.owner.hold);
  if (!activity.get().some(j => j.status === "running" && j.owner.hold && j.owner.chatId === chatId)) return;
  waiting.add(chatId);
  stream.set({ status: "Updating memory" });
  try {
    await Promise.race([notesRuns.get(chatId), new Promise(stop => signal.addEventListener("abort", stop, { once: true }))]);
    const memoryIn = d => d.chats.find(c => c.id === chatId)?.memory;
    const memory = memoryIn(await newest(update));
    for (let i = 0; i < 20 && memoryIn(getData()) !== memory; i++) await new Promise(r => setTimeout(r, 16));
  } finally {
    waiting.delete(chatId);
  }
}

/* the island's words for the chat's pre-flight error codes */
const FAIL_TEXT = { "no-key": "Add a provider key in Settings", "no-model": "Choose a model in Settings" };

/* A failed request in the user's words: every browser names a dropped
   connection its own way. `kept`: part of the reply had arrived and was saved. */
const DROPPED = /failed to fetch|network ?error|load failed|network request failed|error in input stream/i;
const failure = (e, kept) => {
  const said = DROPPED.test(e.message || "") ? "The connection dropped. Check it and try again." : e.message || "The reply failed.";
  return kept ? `${said.replace(/[^.!?…]$/, "$&.")} The part that had arrived was kept.` : said;
};
/* stopped by the token cap; providers spell this finish reason at least three ways */
const hitCap = (res) => /length|max_?tokens/i.test(res?.finishReason || "");
/* a note as the model wrote it; one stopped by the cap loses its unfinished
   last line. "" when nothing but section headings is left. */
const noteOf = (res) => {
  const text = String(res?.text || "");
  if (!hitCap(res)) return cleanNote(text);
  const note = cleanNote(text.slice(0, text.lastIndexOf("\n") + 1));
  return note.replace(/\[[A-Z ]+[:=]?|\]/g, "").trim() ? note : "";
};
const noNote = (res, what) => new Error(hitCap(res) ? `The model ran out of room before it had written ${what}.` : `The model returned nothing for ${what}.`);
const emptyReply = (res) =>
  /content_filter|safety/i.test(res?.finishReason || "")
    ? "The provider's safety filter blocked this reply. Try again, or steer the scene another way."
    : res?.sawThinking
    ? "The model spent its whole reply on thinking and wrote nothing. Turn Model thinking off in Reply style, or pick another model."
    : "The model returned an empty reply. Try again, or pick another model.";

/* A reply in its place: a further version of `swipeOf` (an id), or a message
   after the one it answers. A chat that no longer has that spot is left as
   it is. */
function placeReply(c, { reply, after, swipeOf }) {
  if (swipeOf) return c.messages.some(m => m.id === swipeOf)
    ? { ...c, updatedAt: Date.now(), messages: c.messages.map(m => m.id === swipeOf ? addSwipe(m, reply.content, reply.via, reply) : m) }
    : c;
  const at = after ? c.messages.findIndex(m => m.id === after) : -1;
  if (after && at < 0) return c;
  /* the in-world minute on the phone's clock, once the phone is set up */
  const wt = messageStamp(c, "assistant");
  const saved = wt === null ? reply : { ...reply, wt };
  return { ...c, updatedAt: Date.now(), messages: [...c.messages.slice(0, at + 1), saved, ...c.messages.slice(at + 1)] };
}

/* What has arrived so far is noted on this device as it comes, so an app
   closed in the middle of a reply still has it. The note goes once the
   finished reply has had time to reach the disk. */
function noteReply(chatId, read) {
  const id = uid();
  const note = () => { const kept = read(); if (kept) keepReply(chatId, { id, ...kept }); };
  const timer = setInterval(note, 2000);
  const off = onLeaving(note);
  return () => { clearInterval(timer); off(); setTimeout(() => dropReply(chatId, id), 2000); };
}

/* A noted reply back in its chat, unless the chat already has it. */
function putBack(c, kept) {
  if (kept.edit) return c.messages.some(m => m.id === kept.edit && m.content === kept.from)
    ? { ...c, updatedAt: Date.now(), messages: c.messages.map(m => m.id === kept.edit ? { ...editMessage(m, kept.text), editedAt: Date.now() } : m) }
    : c;
  const old = c.messages.find(m => m.id === kept.swipeOf);
  if (c.messages.some(m => m.id === kept.reply.id) || (old && swipeList(old).some(v => v.text.startsWith(kept.reply.content)))) return c;
  return placeReply(c, kept);
}

/* On start: the replies the app was closed in the middle of. */
export async function putBackReplies(update) {
  const left = new Map(keptReplies().filter(([chatId]) => !replies.has(chatId)));
  await update(d => ({ ...d, chats: d.chats.map(c => left.has(c.id) ? putBack(c, left.get(c.id)) : c) }), { durable: true });
  for (const [chatId, kept] of left) dropReply(chatId, kept.id);
}

/* What "Try again" keeps on the chat: the history as an anchor (the id of
   its last message and its length) and messages in opts by id, never a copy
   of the chat, since the record is saved and backed up. */
const MESSAGE_OPTS = ["message", "swipeOf"];
export function retryRecord({ kind, opts, history } = {}) {
  const kept = {};
  for (const [k, v] of Object.entries(opts || {})) kept[k] = MESSAGE_OPTS.includes(k) && v?.id ? { id: v.id } : v;
  return { kind, opts: kept, ...(Array.isArray(history) ? { anchorId: history.at(-1)?.id ?? null, length: history.length } : {}) };
}

/* A record (saved, from an older build with a full history, or the failed
   job's live stream) read against the chat as it is now. `fresh` is false
   when the messages it answered are no longer the chat's. */
export function retryRun(record, messages = []) {
  if (!record) return null;
  if (Array.isArray(record.history)) {
    return { kind: record.kind, opts: record.opts || {}, history: record.history, fresh: record.history.every((m, i) => messages[i]?.id === m.id) };
  }
  const opts = { ...(record.opts || {}) };
  for (const k of MESSAGE_OPTS) if (opts[k]?.id) opts[k] = messages.find(m => m.id === opts[k].id) || opts[k];
  /* the reply it was a version of is gone: a reply of its own instead */
  if (opts.swipeOf && !messages.some(m => m.id === opts.swipeOf.id)) delete opts.swipeOf;
  if (typeof record.length !== "number") return { kind: record.kind, opts, history: undefined, fresh: true };
  const history = messages.slice(0, record.length);
  const fresh = history.length === record.length && (history.at(-1)?.id ?? null) === (record.anchorId ?? null);
  return { kind: record.kind, opts, history, fresh };
}

export function startReply({ getData, update, chatId, kind = "generate", history, opts = {} }) {
  if (replies.has(chatId)) return replies.get(chatId);
  const chat = getData().chats.find(c => c.id === chatId);
  if (!chat) return Promise.resolve();
  /* a new attempt replaces this chat's earlier failed replies on the island */
  for (const j of activity.get()) if (j.kind === "reply" && j.status === "error" && j.owner?.chatId === chatId) dismissActivity(j.id);
  /* the phone never holds a reply up: on a local endpoint its batch steps
     aside and runs again after (phoneJob.js) */
  /* the character's own model, where it has one (pins.js) */
  const settings = withPin(getData(), chatId).settings;
  if (phoneAllowed(getData())) phoneReplyStarting(chatId, settings);
  const lastBefore = chat.messages.at(-1)?.id;
  const stream = createStreamStore();
  stream.set({ kind, opts, history });
  const label = kind === "continue" ? "Continue" : kind === "impersonate" ? "Impersonate" : chat.kind === "universe" ? "Universe Reply" : "Character Reply";
  const promise = runActivity({ kind: "reply", label, owner: { chatId }, dedupeKey: `reply:${chatId}`, stream, model: activityModelLabel(settings) }, async handle => {
    if (sourceOf(settings) === "local") await makeRoom({ getData, update, chatId, stream, signal: handle.signal });
    if (handle.signal.aborted) return;
    const job = chatWork({ getData, update, chatId, stream, handle });
    if (kind === "continue") await job.continueMessage(opts.message);
    else if (kind === "impersonate") {
      await job.impersonateUser(opts.guidance);
      const result = { draft: stream.get().draft || "" };
      // Cancel removes its activity immediately; retain the partial draft for a remount.
      if (handle.signal.aborted && result.draft) startActivity({ kind: "reply", label, owner: { chatId }, stream }).done(result);
      else if (!handle.signal.aborted) return result;
    }
    else await job.generate(history || chat.messages, opts);
  }).catch(() => {}).finally(() => {
    replies.delete(chatId);
    /* a new story reply moves the phone on by itself (a swipe does not) */
    const after = getData().chats.find(c => c.id === chatId)?.messages.at(-1);
    const failed = activity.get().some(j => j.stream === stream && j.status === "error");
    if (!failed && kind === "generate" && !opts.swipeOf && after?.role === "assistant" && after.id !== lastBefore && phoneAllowed(getData())) phoneAfterReply(chatId, { getData, update });
  });
  replies.set(chatId, promise);
  return promise;
}

export function startChatSide({ getData, update, chatId, kind, messages, opts = {}, member }) {
  if (!getData().chats.some(c => c.id === chatId)) return Promise.resolve();
  const work = chatWork({ getData, update, chatId });
  if (kind === "scan") return work.scanCard();
  if (kind === "play") return work.setupPlay();
  if (kind === "game") return work.designGame(opts);
  if (kind === "describe") return work.describeMember(member, messages);
  /* the phone on demand (phoneJob.js queue): an answer to the persona's
     pending actions, else a refresh */
  if (kind === "phone") {
    if (!phoneAllowed(getData())) return Promise.resolve();
    const h = getData().chats.find(c => c.id === chatId)?.handset;
    requestPhone(chatId, { mode: h?.tick?.pending ? "respond" : "refresh" }, { getData, update });
    return Promise.resolve();
  }
  return work.runNotes(messages, opts);
}

function chatWork({ getData, update, chatId, stream = createStreamStore(), handle }) {
  const data = withPin(getData(), chatId), chat = data.chats.find(c => c.id === chatId);
  const chatRef = { get current() { return getData().chats.find(c => c.id === chatId) || chat; } };
  const isUni = chat.kind === "universe";
  const universe = isUni ? data.universes.find(c => c.id === chat.universeId) : null;
  const character = !isUni ? data.characters.find(c => c.id === chat.characterId) : null;
  /* your characters in the Scope cast, sent whole: a card chat's or a universe's */
  const ensemble = ensembleOf(chat, data.characters);
  const persona = data.personas.find(p => p.id === chat.personaId);
  const userName = userNameOf(data, chat, persona);
  const local = sourceOf(data.settings) === "local";
  const charLabel = isUni ? universe?.name : ensemble.length ? ensembleTitle([character, ...ensemble]) : character?.name;
  const books = chatBooks({ chat, character, ensemble, universe, lorebooks: data.lorebooks });
  const leads = isUni ? universe?.characters || [] : character ? [character] : [];
  const notCast = isUni ? [...leads, universe?.name, ...(universe?.locations || []).map(l => l.name)] : leads;
  const scopeActive = scopeOf(chat).mode !== "off";
  /* this chat's own memory switches over the app's (memory.js), and the room its prompt leaves */
  const settingsOf = c => withPromptRoom(withChatMemory(data.settings, c), { character, universe, ensemble, persona, username: userName, lorebooks: books, authorsNote: c.authorsNote, vars: c.vars, seed: chatId, memory: c.memory });
  const mine = settingsOf(chat);
  const withScope = s => scopeActive && !(s.sceneEvery > 0) && !chat.memoryOff?.scene ? { ...s, sceneEvery: 2 } : s;
  const scopeSettings = withScope(mine);
  /* who leads the next reply, picked from the cast strip for one reply:
     { name, characterId? } or { narrator: true } */
  const pickedLead = stream.get().opts?.lead || null;
  const varsRef = { current: null }, thinkAcc = { current: "" };
  /* the lorebook timed-effects record (lore.js), carried like varsRef */
  const loreRef = { current: null };
  const notesRef = { current: false }, scopeBusy = { current: false };
  const patchChatWith = fn => update(d => ({ ...d, chats: d.chats.map(c => c.id === chatId ? fn(c) : c) }));
  const saveReply = async (fn, { notes = true } = {}) => {
    const saved = await new Promise(resolve => update(d => {
      const current = d.chats.find(c => c.id === chatId);
      const next = current && fn(current);
      resolve(next && next !== current ? next.messages : null);
      return next && next !== current ? { ...d, chats: d.chats.map(c => c.id === chatId ? next : c) } : d;
    }));
    if (!saved) return;
    /* the phone does not move on by itself: Sync to chat brings it up */
    if (notes && !handle.signal.aborted) void runNotes(saved);
  };
  /* A model that echoed the scene tracker has it cut back out. Only when
     one was sent: a prompt's own header line in the same [a | b | c]
     shape (SillyTavern presets have one) is not an echo. */
  const trackerCut = (scoping) => {
    const sent = ((scoping ? scopeSettings : mine).sceneEvery > 0 || isUni) && chat.scene?.text?.trim();
    return (s) => (sent ? stripTracker(s, chat.scene.text) : s);
  };
  /* a preset's scripts that rewrite a reply as it is saved */
  const savedRules = (scoping) => chatRegex(genParams(scoping ? scopeSettings : mine), character, "saved");
  const setError = lastError => {
    patchChatWith(c => ({ ...c, lastError, lastErrorRetry: lastError ? retryRecord(stream.get()) : null }));
    if (lastError) handle?.fail(new Error(FAIL_TEXT[lastError] || lastError));
  };
  const setIsThinking = isThinking => stream.set({ isThinking });
  const setStreamSpeaker = streamSpeaker => stream.set({ streamSpeaker });
  const setSwipingId = swipingId => stream.set({ swipingId });
  const setContinuingId = continuingId => stream.set({ continuingId });
  /* the name and picture a reply led by someone streams under */
  const leadCard = (name, characterId) =>
    (characterId && data.characters.find(c => c.id === characterId)) ||
    universe?.characters?.find(c => c.name === name) ||
    { name, avatar: scopeOf(chat).cast.find(c => c.name === name)?.avatar || null };
  let sideCanceled = false;
  const sideCall = (kind, fn, { describing, hold = false } = {}) => {
    if (sideCanceled || handle?.signal.aborted || (!hold && waiting.has(chatId))) return Promise.resolve();
    const key = `${kind}:${chatId}`;
    if (running(key)) return Promise.resolve();
    const sideStream = createStreamStore();
    if (describing) sideStream.set({ describing });
    return runActivity({ kind, stream: sideStream, label: sideLabels[kind], owner: { chatId, hold }, dedupeKey: key, model: activityModelLabel(data.settings), quiet: true }, async handle => {
      const canceled = () => { sideCanceled = true; };
      handle.signal.addEventListener("abort", canceled, { once: true });
      try { return await fn(handle); }
      finally { handle.signal.removeEventListener("abort", canceled); }
    });
  };
  const recordSpend = (res, { side = false } = {}) => {
    update((d) => {
      const led = { spent: 0, replies: 0, tokensIn: 0, tokensOut: 0, lastTtft: null, lastTtfb: null, ttfbAvg: null, byModel: {}, ...(d.ledger || {}) };
      const model = res.servedBy || activeModel(data.settings);
      const cost = res.cost || 0;
      return {
        ...d,
        ledger: {
          ...led,
          spent: led.spent + cost,
          /* memory and scene notes cost money but are not replies */
          replies: led.replies + (side ? 0 : 1),
          tokensIn: led.tokensIn + (res.tokensIn || 0),
          tokensOut: led.tokensOut + (res.tokensOut || 0),
          lastTtft: side ? led.lastTtft : res.ttft ?? led.lastTtft,
          lastTtfb: res.ttfb ?? led.lastTtfb,
          /* A rolling mean rather than the last value, because queue time is
             noisy enough that any single reply proves nothing. Ten samples is
             roughly one scene, which is the smallest honest comparison between
             one setting and another. */
          ttfbAvg: res.ttfb == null ? led.ttfbAvg
            : led.ttfbAvg == null ? res.ttfb
            : Math.round(led.ttfbAvg + (res.ttfb - led.ttfbAvg) / 10),
          lastModel: model,
          byModel: { ...led.byModel, [model]: (led.byModel[model] || 0) + cost },
        },
      };
    });
  };

  /* One request to the chat model, noted for Token use as it leaves (trace.js).
     Returns what it took with the result. */
  const ask = async (args, kind, replyId, opts) => {
    const trace = tracer(args);
    const messages = buildApiMessages({ ...args, onPart: trace.onPart });
    opts.built?.();
    let noted = null, sentTo = null;
    const t0 = Date.now();
    const res = await streamChat({
      settings: data.settings,
      activity: handle,
      signal: handle.signal,
      ...opts,
      messages,
      onSent: (sent, to) => { sentTo = to.model; noted = noteRequest(chatId, { ...to, messages: sent, parts: trace.parts, replyId, kind }); },
    });
    const usage = replyUsage(res, Date.now() - t0, sentTo);
    if (noted) noteUsage(chatId, noted, usage);
    return { res, usage };
  };

  const generate = async (history, { instruction, continueScene, swipeOf } = {}) => {
    if (!hasKey(data.settings)) { setError("no-key"); return; }
    if (!activeModel(data.settings)) { setError("no-model"); return; }
    /* Scope, as of this request: who is in the scene and how it plays */
    const live = scopeOf(chatRef.current);
    const scoping = live.mode !== "off";

    /* Who leads: a new version keeps whoever the reply it replaces was
       written under; otherwise your pick from the cast strip, for this one
       reply. Nobody picked is the model's own choice. */
    const lead = swipeOf?.speaker && swipeOf.speaker !== character?.name
      ? { name: swipeOf.speaker, ...(swipeOf.speakerId ? { characterId: swipeOf.speakerId } : {}) }
      : !swipeOf ? pickedLead : null;
    /* the reply is saved, and streams, under the name of whoever led it */
    const leadName = lead?.name && lead.name !== character?.name ? lead.name : null;

    setError(null);
    stream.set({ text: "", think: "", status: "", stats: null, swipingId: null, continuingId: null });
    setIsThinking(false);
    thinkAcc.current = "";
    setStreamSpeaker(leadName ? leadCard(leadName, lead.characterId) : null);
    if (swipeOf) setSwipingId(swipeOf.id);
    let acc = "";
    const controller = { signal: handle.signal };

    /* one-off instruction, never saved into the chat */
    const bits = [];
    if (continueScene) bits.push("Continue the scene naturally from where it left off, without repeating what was already said");
    if (instruction) bits.push(`Instruction for the next reply: ${instruction}`);
    /* With Scope on the lead is said in its note; without it (a universe
       with Scope off) it is a one-off instruction. */
    if (!scoping && lead?.narrator) bits.push("Reply with world narration only in this message, no character dialogue");
    else if (!scoping && leadName) bits.push(`Reply only as ${leadName} in this message`);
    /* The trailing reminder is unconditional: it is the one rule that must
       survive every mode, and a one-off instruction is exactly where a model
       is most likely to forget it. */
    const extra = bits.length ? `(${bits.join(". ")}. Never speak or act for ${userName}.)` : null;

    /* Painting on every token meant a React render per token, up to a hundred
       a second, each one re-rendering the whole conversation. Coalescing onto
       one animation frame keeps the text arriving smoothly and leaves the main
       thread free, which is very noticeable on a phone. */
    const scrub = trackerCut(scoping);

    /* A reply that lands in one burst (the Gemini app sends its whole reply at
       the end) is typed out over about a second instead of appearing at once;
       a normal stream is never held back, since each frame shows at least 12
       new characters and a burst's share shrinks as it catches up. */
    let raf = 0;
    let shown = 0;
    let caughtUp = null;
    const paint = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const left = acc.length - shown;
        shown = left > 0 ? Math.min(acc.length, shown + Math.max(12, Math.ceil(left * 0.06))) : acc.length;
        const t = scrub(acc.slice(0, shown));
        stream.set({ text: t, think: thinkAcc.current });
        if (shown < acc.length) paint();
        else caughtUp?.();
      });
    };
    const stopPainting = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
    /* the burst typed out before the reply is saved; a hidden window paints no
       frames, so never more than 3 s */
    const typedOut = () => (shown >= acc.length || document.hidden ? null : Promise.race([
      new Promise((r) => { caughtUp = r; paint(); }),
      new Promise((r) => setTimeout(r, 3000)),
    ]).finally(() => { caughtUp = null; }));

    /* Thinking only needs to be announced once, so this is a single state
       change per request rather than anything paced. */
    let announced = false;
    /* when the thinking began and when the reply itself started, for the
       saved "Thought for Ns" */
    let thinkFrom = 0, thinkTo = 0;
    const announceThinking = (t) => {
      if (!thinkFrom) thinkFrom = Date.now();
      if (typeof t === "string") { thinkAcc.current += t; paint(); }
      if (announced) return;
      announced = true;
      setIsThinking(true);
      stream.set({ status: "Thinking" });
    };
    /* the thinking as it stands, to keep with the reply (never sent back) */
    const thought = () => {
      const reasoning = thinkAcc.current.trim();
      if (!reasoning) return {};
      const ms = (thinkTo || Date.now()) - thinkFrom;
      return { reasoning, ...(thinkFrom && ms > 0 ? { reasoningMs: ms } : {}) };
    };

    /* `via` is the model that actually wrote the reply, kept only when it is
       not the one selected, so a substitute is never mistaken for the style
       being ignored. */
    const replyId = uid();
    /* what the reply took, a ban-list rewrite included, and the variables it changed */
    let used = null, varsMoved = null;
    const replyWith = (text, via, kept) => ({ id: replyId, role: "assistant", content: text, at: Date.now(),
      ...(leadName ? { speaker: leadName, ...(lead.characterId ? { speakerId: lead.characterId } : {}) } : {}),
      ...(via ? { via } : {}),
      ...(used ? { usage: used } : {}),
      ...(varsMoved ? { varDiff: varsMoved } : {}),
      ...(kept.reasoning ? kept : {}) });
    const place = { after: history.at(-1)?.id, swipeOf: swipeOf?.id };
    const save = async (text, via, kept = {}, opts) => {
      /* the scripts rewrite its thinking too (SillyTavern placement 6) */
      const rewrite = savedRules(scoping);
      const names = { user: userName, char: leadName || character?.name || universe?.name };
      if (rewrite?.length) text = applyRegex(text, rewrite, "assistant", 0, names);
      if (rewrite?.length && kept.reasoning) kept = { ...kept, reasoning: applyRegex(kept.reasoning, rewrite, "reasoning", 0, names).trim() };
      if (!kept.reasoning) kept = {};
      const reply = replyWith(text, via, kept);
      await saveReply(c => placeReply(c, { reply, ...place }), opts);
      /* its <phone> tags go on the phone (a swipe replaces the old one's) */
      if ((/<phone\b/i.test(text) || swipeOf) && phoneAllowed(getData())) phoneInlineReply(chatId, swipeOf ? swipeOf.id : reply.id, { getData, update });
      /* a played universe: what the reply gave, took or marked, as a notice */
      if (isUni && playOf(universe).on && hasStoryTags(text)) {
        const parts = storyParts(text);
        const moved = parts.filter((p) => p.type === "gain" || p.type === "lose").map((p) => `${p.type === "gain" ? "+" : "−"}${p.n} ${p.thing}`);
        if (moved.length) showToast(moved.join(" · "));
        for (const p of parts) if (p.type === "popup") showToast(p.title ? `${p.title}: ${p.text}` : p.text);
      }
      return reply.id;
    };

    /* The ban list. A reply that uses a banned phrase is rewritten once,
       automatically, with the phrases it used named in a one-off note; if the
       rewrite still has some, whichever version has fewer is kept. One retry
       and no more, because each one is a full request. With the list empty
       this is a single pass, exactly as before. */
    const banned = bannedList(data.settings.bannedPhrases);

    /* The chat's SillyTavern variables (macros.js), which an imported
       preset's dice and trackers set as the prompt is built. A ban-list
       retry starts from the same ones, so a turn is never counted twice.
       The ref carries the newest set into the next reply, which can start
       before the saved chat reaches this closure. */
    const varsBase = varsRef.current?.id === chatId ? varsRef.current.vars : chat.vars || {};
    const timedBase = loreRef.current?.id === chatId ? loreRef.current.timed : chat.loreTimed;
    let timedNext = timedBase;
    let best = null;
    /* a local server bans the phrases while it writes (banned_strings), as
       SillyTavern has it, so there is no rewrite pass; its context size is
       read first, for the history window */
    if (local) await readLocalServer(data.settings);
    const noted = noteReply(chatId, () => {
      const text = best ? best.text : dropHalfTag(scrub(acc));
      return hideNotes(text).trim() ? { reply: replyWith(text, best?.via, best ? best.thought : thought()), ...place } : null;
    });

    try {
      for (let attempt = 0; attempt < (banned.length && !local ? 2 : 1); attempt++) {
        let turnExtra = extra;
        if (attempt) {
          acc = "";
          shown = 0;
          thinkAcc.current = "";
          thinkFrom = thinkTo = 0;
          stream.set({ text: "", think: "", status: "", stats: null });
          const note = `Do not use these phrases: ${best.hits.map((h) => `"${h}"`).join(", ")}`;
          turnExtra = extra ? extra.replace(/\)$/, ` ${note}.)`) : `(${note}.)`;
        }
        /* the chat's variables, fresh for each attempt (see varsBase) */
        const vars = { ...varsBase };
        const { res, usage } = await ask({
          character, universe, ensemble, persona,
          memory: chatRef.current?.memory ?? chat.memory, scene: chatRef.current?.scene ?? chat.scene, lorebooks: books,
          authorsNote: chat.authorsNote,
          username: userName, history, settings: scoping ? scopeSettings : mine, extra: turnExtra,
          swipe: !!swipeOf,
          scope: scoping
            ? scopeNote({ scope: live, character, universe, ensemble, userName, lead })
            : null,
          vars,
          seed: chatId,
          loreTimed: timedBase,
          onLoreTimed: (t) => { timedNext = t; },
          ...ambientOf(history),
        }, swipeOf ? "New version" : "Reply", swipeOf?.id || replyId, {
          built: () => {
            if (attempt) return;
            varsMoved = varDiff(varsBase, vars);
            if (varsMoved) {
              varsRef.current = { id: chatId, vars };
              patchChatWith((c) => ({ ...c, vars }));
            }
            if (JSON.stringify(timedNext) !== JSON.stringify(timedBase)) {
              loreRef.current = { id: chatId, timed: timedNext };
              patchChatWith((c) => ({ ...c, loreTimed: timedNext }));
            }
          },
          /* The pin is per conversation, so it is the chat's own id. */
          sessionId: chatId,
          names: { user: userName, char: leadName || character?.name || universe?.name || "" },
          onToken: (t) => { if (thinkFrom && !thinkTo) thinkTo = Date.now(); acc += t; paint(); },
          onReasoning: announceThinking,
          onStatus: (status) => stream.set({ status }),
          onStats: (stats) => stream.set({ stats }),
        });
        used = addUsage(used, usage);
        await typedOut();
        /* Log what that reply actually cost and how long it took to start.
           The charge is OpenRouter's own figure from the response, not an
           estimate from a price table, so it accounts for caching and
           whichever provider served it. A retry is logged as its own reply. */
        if (res && (res.cost != null || res.ttft != null || res.ttfb != null)) recordSpend(res);

        /* a model that echoed the scene tracker has it cut back out */
        const text = scrub(acc);
        /* a reply that is nothing but hidden notes shows as an empty bubble */
        if (!hideNotes(text).trim()) {
          /* a failed retry still leaves the first version to keep */
          if (best) break;
          /* An empty reply used to be saved as a "…" bubble, which looked like
             the character had answered with nothing. It is a failure, so say
             so and leave the Try again button in place. */
          setError(emptyReply(res));
          return;
        }
        /* stopped by the token cap, so it ends mid-word */
        const capped = hitCap(res);
        const final = capped ? trimToSentence(text) : text;
        const asked = activeModel(data.settings);
        const via = sourceOf(data.settings) === "openrouter" && servedElsewhere(asked, res?.servedBy) ? res.servedBy : null;
        const hits = bannedHits(final, banned);
        if (!best || hits.length < best.hits.length) best = { text: final, via, hits, thought: thought() };
        if (!hits.length) break;
      }
      if (best) await save(best.text, best.via, best.thought);
    } catch (e) {
      const stopped = e.name === "AbortError";
      const t = dropHalfTag(scrub(acc));
      /* stopped or failed during a rewrite: the finished first version beats
         half of the second */
      if (best) await save(best.text, best.via, best.thought);
      else if (!hideNotes(t).trim()) { if (!stopped) setError(failure(e)); }
      else {
        const id = await save(t, undefined, thought(), { notes: stopped });
        if (!stopped) {
          /* Try again writes a new version of the half that was kept, not a second reply under it */
          if (!swipeOf) stream.set({ history, opts: { ...stream.get().opts, swipeOf: { id } } });
          setError(failure(e, true));
        }
      }
    } finally {
      noted();
      stopPainting();
      setIsThinking(false);
    }
  };
  const noteNames = { userName, charName: charLabel || "the character" };

  /* `was` is the memory the request is built from. One changed meanwhile (by
     hand, or by a deletion) is left alone, and the next update builds on it.
     Returns the memory as written, for a further part. */
  const writeMemory = (messages, from, to, previous, was, hold) => sideCall("memory", async activity => {
    try {
      const room = memoryRoom(mine);
      const req = summaryRequest({ previous, messages: messages.slice(from, to), ...noteNames, room });
      const res = await completeText({ settings: data.settings, stream: true, activity, signal: activity.signal, ...req, maxTokens: 1200 });
      if (activity.signal.aborted) return;
      if (res.cost != null || res.tokensIn != null) recordSpend(res, { side: true });
      const answer = noteOf(res);
      if (!answer) throw noNote(res, "the summary");
      const summary = mergeMemory(previous, answer, room);
      const lastId = messages[to - 1].id;
      const memory = { summary, lastId, at: Date.now() };
      patchChatWith((c) => (c.memory === was && c.messages.some((m) => m.id === lastId) ? { ...c, memory } : c));
      return (await newest(update)).chats.find(c => c.id === chatId)?.memory === memory && memory;
    } catch (e) {
      activity.fail(e);
      if (activity.signal.aborted) return;
      patchChatWith((c) => (c.memory === was ? { ...c, memory: { ...(c.memory || {}), error: e.message || "The summary failed." } } : c));
      return false;
    }
 }, { hold });

  /* A universe's tracker is the world tracker (memory.js): the scene plus
     where everyone else is and one thing going on off-screen, which joins
     the world log in the same update. */
  const writeScene = (messages, hold) => sideCall("scene", async activity => {
    const prev = chatRef.current?.scene;
    try {
      const base = { previous: prev?.text?.trim() || "", messages: sceneWindow(messages, prev), ...noteNames };
      const req = isUni
        ? worldSceneRequest({ ...base, worldName: universe?.name, characters: universe?.characters, locations: universe?.locations })
        : sceneRequest({ ...base, people: scopeOf(chatRef.current).mode !== "off" ? [character, ...ensemble].filter(Boolean).map((c) => c.name) : [] });
      const res = await completeText({ settings: data.settings, stream: true, activity, signal: activity.signal, ...req, maxTokens: isUni ? 700 : 600 });
      if (activity.signal.aborted) return;
      if (res.cost != null || res.tokensIn != null) recordSpend(res, { side: true });
      const text = noteOf(res);
      if (!text) throw noNote(res, "the scene note");
      const last = messages[messages.length - 1];
      const lastId = last.id;
      const happening = isUni ? parseWorldNote(text).happening : "";
      const anchor = anchorOf(last);
      patchChatWith((c) => {
        /* changed by hand meanwhile: that one stays */
        if (c.scene !== prev || !c.messages.some((m) => m.id === lastId)) return c;
        const next = { ...c, scene: { text, lastId, at: Date.now() } };
        const world = happening ? addHappening(c.world, happening, anchor, uid(), c.messages) : c.world;
        if (world !== c.world) next.world = world;
        return next;
      });
      return true;
    } catch (e) {
      activity.fail(e);
      if (activity.signal.aborted) return;
      patchChatWith((c) => (c.scene === prev ? { ...c, scene: { ...(c.scene || {}), error: e.message || "The scene update failed." } } : c));
      return false;
    }
 }, { hold });

  const runNotes = (messages, opts) => {
    const run = Promise.allSettled([notesRuns.get(chatId), updateNotes(messages, opts).then(readNext)])
      .finally(() => { if (notesRuns.get(chatId) === run) notesRuns.delete(chatId); });
    notesRuns.set(chatId, run);
    return run;
  };

  const updateNotes = async (messages, { forceMemory = false, forceScene = false } = {}) => {
    if (notesRef.current || !messages.length) return;
    const s = settingsOf(chatRef.current);
    const current = chatRef.current;
    let mem = s.memoryOn !== false ? memoryDue(messages, historyBudget(s), current?.memory) : null;
    if (forceMemory) {
      /* "Update now": everything but the last few exchanges, which are still
         in the window word for word anyway */
      const from = memoryCovered(messages, current?.memory);
      const to = Math.max(mem?.to || 0, messages.length - 4);
      mem = to > from ? { from, to, previous: from ? current.memory.summary.trim() : "" } : null;
    }
    /* Scope needs to know where everyone is, so it keeps the tracker going
       even where scene tracking is switched off */
    const every = isUni ? 2 : scopeActive && !(s.sceneEvery > 0) ? 2 : s.sceneEvery;
    const scene = forceScene || sceneDue(messages, current?.scene, every);
    if (!mem && !scene) return runScope(messages);
    /* what the summary does not cover yet, with one more exchange, is more
       than the window may hold */
    const full = mem && [...messages.slice(mem.from), ...messages.slice(-2)].reduce((n, m) => n + msgTokens(m), 0) > historyCeiling(s);
    notesRef.current = true;
    try {
      /* one part a reply catches up with a long chat; "Update now" goes to the end */
      let was = current?.memory;
      while (mem && mem.from < mem.to) {
        const to = memoryStep(messages, mem.from, mem.to, historyBudget(s));
        was = await writeMemory(messages, mem.from, to, mem.previous, was, forceMemory || full);
        mem = was && forceMemory && !waiting.has(chatId) ? { ...mem, from: to, previous: was.summary } : null;
      }
      if (scene) await writeScene(messages, forceScene || repliesSince(messages, current?.scene) > every * 2);
    } finally {
      notesRef.current = false;
    }
    return runScope(messages);
  };

  /* While you read the reply, a local server reads what the next turn will
     send, all but the message you have yet to write (api.js readAhead). */
  const NEXT = "nova-next-message";
  const readNext = async () => {
    if (!canReadAhead(data.settings)) return;
    const now = (await newest(update)).chats.find(c => c.id === chatId);
    if (now?.messages.at(-1)?.role !== "assistant" || activity.get().some(j => j.kind === "reply" && j.status === "running" && j.id !== handle?.id)) return;
    const history = [...now.messages, { id: NEXT, role: "user", content: NEXT }];
    const live = scopeOf(now), scoping = live.mode !== "off";
    const s = settingsOf(now); /* the note just written may have moved the window */
    await sideCall("warm", activity => readAhead({
      settings: data.settings, until: NEXT, signal: activity.signal,
      names: { user: userName, char: character?.name || universe?.name || "" },
      messages: buildApiMessages({
        character, universe, ensemble, persona, memory: now.memory, scene: now.scene, lorebooks: books,
        authorsNote: now.authorsNote, username: userName, history, settings: scoping ? withScope(s) : s,
        scope: scoping ? scopeNote({ scope: live, character, universe, ensemble, userName, lead: null }) : null,
        vars: { ...(now.vars || {}) }, seed: chatId, loreTimed: now.loreTimed, ...ambientOf(history),
      }),
    }).catch(() => {}));
  };

  /* ---------- Scope: the cast keeping itself up to date ----------

     After each reply, in the background and one at a time: in auto mode the
     next person who has come up often enough joins, then anyone in the cast
     without a description gets one, written from what the story has shown of
     them. A name that turns out not to be a person is dismissed for good. */
  const patchScope = (fn) => patchChatWith((c) => ({ ...c, scope: fn(scopeOf(c)) }));

  const describeMember = (member, messages) => sideCall("describe", async activity => {
    try {
      const req = describeRequest({ name: member.name, messages, charName: charLabel || "the character", userName });
      const res = await completeText({ settings: data.settings, stream: true, activity, signal: activity.signal, ...req, maxTokens: 300 });
      if (activity.signal.aborted) return;
      if (res.cost != null || res.tokensIn != null) recordSpend(res, { side: true });
      const text = cleanNote(res.text);
      if (text.includes(NOT_A_PERSON)) {
        patchScope((x) => ({ ...x, cast: x.cast.filter((c) => c.id !== member.id), dismissed: [...x.dismissed, member.name] }));
      } else if (text) {
        patchScope((x) => ({ ...x, cast: x.cast.map((c) => (c.id === member.id && !c.description ? { ...c, description: text } : c)) }));
      }
    } catch (e) {
      activity.fail(e);
      /* left without a description; it is tried again after the next reply */
    }
  }, { describing: member.name });

  const runScope = async (messages) => {
    if (sideCanceled || handle?.signal.aborted) return;
    const current = chatRef.current;
    const live = scopeOf(current);
    if (scopeBusy.current || live.mode === "off" || !hasKey(data.settings)) return;
    scopeBusy.current = true;
    try {
      let next = null;
      if (live.mode === "auto") {
        const name = scopeCandidates({ ...current, messages }, notCast, userName)[0];
        if (name) {
          next = castMember({ id: uid(), name, auto: true });
          patchScope((x) => (x.cast.some((c) => c.name === name) ? x : { ...x, cast: [...x.cast, next] }));
        }
      }
      const todo = next || live.cast.find((c) => !c.description?.trim() && !c.characterId);
      if (todo) await describeMember(todo, messages);
    } finally {
      scopeBusy.current = false;
    }
  };

  /* ---------- Scope: the people the card already names ----------

     The card (with any linked members' cards), or the universe. Read once
     whenever Scope is on and it has not been read for this chat yet: as a chat starts with Scope on, or the moment it is switched
     on mid-chat. Everyone found joins with the card's own description. A
     failed read is left unmarked, so it is tried again next time. */
  const scanRef = { current: false };
  const scanCard = () => sideCall("scan", async activity => {
    if (scopeOf(chatRef.current).cardScanned || scanRef.current || !(character || universe) || !hasKey(data.settings)) return;
    scanRef.current = true;
    try {
      const req = cardScanRequest({ character, universe, ensemble, userName });
      const res = await completeText({ settings: data.settings, stream: true, activity, signal: activity.signal, ...req, maxTokens: 1200 });
      if (activity.signal.aborted) return;
      if (res.cost != null || res.tokensIn != null) recordSpend(res, { side: true });
      const found = parseCardCast(res.text);
      patchScope((x) => ({
        ...x,
        cardScanned: true,
        cast: [
          ...x.cast,
          ...newFromCard(found, x, notCast, userName).map((f) => ({ ...castMember({ id: uid(), name: f.name, description: f.description, auto: true }), fromCard: true })),
        ],
      }));
    } catch (e) {
      activity.fail(e);
      /* not marked: tried again the next time the chat opens or Scope is switched on */
    } finally {
      scanRef.current = false;
    }
 });
  const impersonateUser = async (customPrompt) => {
    if (!hasKey(data.settings)) { setError("no-key"); return; }
    if (!activeModel(data.settings)) { setError("no-model"); return; }

    const userGuidance = (typeof customPrompt === "string" ? customPrompt : "").trim();
    setError(null);
    stream.set({ draft: "" });

    const controller = { signal: handle.signal };

    if (local) await readLocalServer(data.settings);
    const history = chatRef.current.messages;
    const persona = data.personas.find((p) => p.id === chat.personaId) || null;

    const instruction = userGuidance
      ? `Write the next message strictly from the perspective of ${userName}, staying fully in character and advancing the scene. Follow this intent or outline: "${userGuidance}". Output only ${userName}'s dialogue and narration, no conversational commentary or prefix.`
      : `Write the next message strictly from the perspective of ${userName}, staying fully in character and advancing the scene naturally. Output only ${userName}'s dialogue and narration, no conversational commentary or prefix.`;

    const args = {
      character,
      universe,
      ensemble,
      persona,
      username: userName,
      history,
      settings: mine,
      extra: instruction,
      mode: "impersonate",
      direction: userGuidance,
      memory: chatRef.current.memory,
      scene: chatRef.current.scene,
      lorebooks: books,
      authorsNote: chatRef.current?.authorsNote || chat.authorsNote,
      vars: { ...(chatRef.current.vars || {}) },
      seed: chatId,
      loreTimed: chatRef.current.loreTimed,
      ...ambientOf(history),
    };

    let acc = "";
    /* one paint of the box per frame, not per token */
    let raf = 0;
    try {
      const { res } = await ask(args, "Your message", null, {
        names: { user: userName, char: character?.name || universe?.name || "", next: userName },
        onToken: (tok) => {
          acc += tok;
          if (!raf) raf = requestAnimationFrame(() => { raf = 0; stream.set({ draft: acc }); });
        },
      });
      if (res.cost != null || res.tokensIn != null) recordSpend(res);
      let cleaned = acc.trim();
      if (cleaned.startsWith(`${userName}:`)) cleaned = cleaned.slice(userName.length + 1).trim();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      stream.set({ draft: cleaned });
      if (!cleaned) setError(emptyReply(res));
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e?.message || "Impersonation failed");
      }
    } finally {
      if (raf) cancelAnimationFrame(raf);
      if (controller.signal.aborted) stream.set({ draft: acc });
    }
  };

  const continueMessage = async (msg) => {
    msg = chatRef.current.messages.find(m => m.id === msg?.id);
    if (msg?.role !== "assistant") return;
    if (!hasKey(data.settings)) { setError("no-key"); return; }
    if (!activeModel(data.settings)) { setError("no-model"); return; }
    const i = chat.messages.findIndex(m => m.id === msg.id);
    if (i < 0) return;
    setError(null);

    const controller = { signal: handle.signal };
    const original = msg.content;
    const scoping = scopeOf(chatRef.current).mode !== "off";
    /* the space it starts with says whether it opens a new paragraph */
    const scrub = trackerCut(scoping);
    const clean = more => more.match(/^\s*/)[0] + scrub(more).trimStart();
    const names = { user: userName, char: msg.speaker || character?.name || universe?.name };
    const joined = more => {
      /* the scripts see the whole reply, as SillyTavern runs them on a continue */
      const rewrite = savedRules(scoping);
      const whole = joinContinuation(original, clean(more));
      return rewrite?.length ? applyRegex(whole, rewrite, "assistant", 0, names) : whole;
    };
    let used = null;
    const saveMore = (more, opts) => {
      const text = joined(more);
      return saveReply(c => c.messages.some(m => m.id === msg.id) ? { ...c, updatedAt: Date.now(), messages: c.messages.map(m => m.id === msg.id ? { ...editMessage(m, text, used ? { usage: addUsage(m.usage, used) } : null), editedAt: Date.now() } : m) } : c, opts);
    };

    setContinuingId(msg.id);
    stream.set({ text: "", think: "", status: "", stats: null });
    setIsThinking(false);
    thinkAcc.current = "";

    let acc = "";
    let raf = 0;
    const paint = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        /* the row shows the stream itself (chat/MessageRow.jsx); the chat is
           written once, when the continuation ends */
        stream.set({ text: clean(acc) });
      });
    };
    const stopPainting = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
    const noted = noteReply(chatId, () => {
      const part = dropHalfTag(acc);
      return clean(part).trim() ? { edit: msg.id, from: original, text: joined(part) } : null;
    });

    try {
      if (local) await readLocalServer(data.settings);
      const vars = { ...(varsRef.current?.id === chatId ? varsRef.current.vars : chat.vars || {}) };
      const { res, usage } = await ask({
        character, universe, ensemble, persona,
        memory: chatRef.current?.memory ?? chat.memory, scene: chatRef.current?.scene ?? chat.scene, lorebooks: books,
        authorsNote: chat.authorsNote,
        username: userName,
        history: chatRef.current.messages.slice(0, i + 1),
        settings: scoping ? scopeSettings : mine,
        mode: "continue",
        extra: "[Continue your last message from exactly where it stopped. Do not repeat anything already written; write only the new text.]",
        /* the cast and the voice rules hold while continuing too */
        scope: scoping ? scopeNote({ scope: scopeOf(chatRef.current), character, universe, ensemble, userName }) : null,
        vars,
        seed: chatId,
        loreTimed: chatRef.current.loreTimed,
        ...ambientOf(chatRef.current.messages.slice(0, i + 1)),
      }, "Continue", msg.id, {
        sessionId: chatId,
        names: { user: userName, char: character?.name || universe?.name || "" },
        onToken: (t) => { acc += t; paint(); },
        onReasoning: (t) => { if (typeof t === "string") thinkAcc.current += t; setIsThinking(true); },
        onStatus: (status) => stream.set({ status }),
        onStats: (stats) => stream.set({ stats }),
      });
      used = usage;
      if (res && (res.cost != null || res.ttft != null || res.ttfb != null)) recordSpend(res);
      stopPainting();
      if (clean(acc).trim()) await saveMore(hitCap(res) ? dropHalfTag(acc) : acc);
      else setError(emptyReply(res));
    } catch (e) {
      stopPainting();
      const stopped = e.name === "AbortError";
      const part = dropHalfTag(acc);
      const kept = !!clean(part).trim();
      if (kept) await saveMore(part, { notes: stopped });
      if (!stopped) setError(failure(e, kept));
    } finally {
      noted();
      stopPainting();
      setContinuingId(null);
      setIsThinking(false);
    }
  };


  /* ---------- ambient context for a reply ----------

     A universe's visible world log and the phone's recent activity, read
     against the messages the reply answers, so a version being replaced
     (and anything anchored to it) is not part of it. */
  const accountsOf = (c) => phoneAccounts({ chat: c, character, ensemble: ensembleOf(c, data.characters), universe, userName });
  const ambientOf = (history) => {
    const c = { ...chatRef.current, messages: Array.isArray(history) ? history : chatRef.current.messages };
    return {
      world: isUni ? visibleLog(c) : undefined,
      phone: phoneAllowed(getData()) ? phoneNote(c, { userName, nameOf: accountsOf(c).nameOf }) || undefined : undefined,
      play: isUni ? playNote(universe, c.messages, userName, c.playEdits) || undefined : undefined,
    };
  };

  /* ---------- Play: the universe's numbers, read from its card once ----------

     With play on and nothing set yet (play.js playSetupRequest): its money,
     stats, starting things and every character's values, saved on the
     universe for all its chats. A failed read is tried again next time. */
  const setupPlay = () => sideCall("play", async (activity) => {
    if (!universe || !playOf(universe).on || playOf(universe).made || !hasKey(data.settings)) return;
    try {
      const res = await completeText({ settings: data.settings, activity, signal: activity.signal, ...playSetupRequest(universe), maxTokens: 900 });
      if (activity.signal.aborted) return;
      if (res.cost != null || res.tokensIn != null) recordSpend(res, { side: true });
      const made = parsePlaySetup(res.text, universe);
      if (!made) return;
      /* never over numbers set meanwhile */
      update((d) => ({ ...d, universes: d.universes.map((u) => (u.id === universe.id && !playOf(u).made ? { ...u, play: { ...(u.play || {}), ...made } } : u)) }));
    } catch (e) {
      activity.fail(e);
    }
  });

  /* ---------- Play: a game designed for an attempt ----------

     The reply marked an attempt (<game verb …/>); the designer writes its
     spec from the scene (play.js designRequest), checked by readSpec with
     one repair round. When it cannot, the attempt's engine plays plain
     (fallbackSpec, marked so the card offers to try again). Kept on the
     message: m.games[key]. The world's theme is kept on the universe once
     chosen, so its games look alike. */
  const designGame = ({ mid, key, again = false }) => sideCall("game", async (activity) => {
    const msgs = chatRef.current.messages;
    const m = msgs.find((x) => x.id === mid);
    const part = m && storyParts(m.content).find((p) => p.type === "game" && p.key === key);
    /* again: the plain game is being replaced, which the chat may not show yet */
    if (!part || (m.games?.[key] && !again)) return;
    const cast = [...new Set([...(universe?.characters || []).map((c) => c?.name), ...scopeOf(chatRef.current).cast.map((c) => c.name)].filter(Boolean))];
    const theme = playOf(universe).theme || "";
    const save = (spec) => patchChatWith((c) => ({ ...c, messages: c.messages.map((x) => (x.id === mid && (again || !x.games?.[key]) ? { ...x, games: { ...(x.games || {}), [key]: spec } } : x)) }));
    const plain = () => save(fallbackSpec(part, { cast, theme: theme || "nova" }));
    if (!hasKey(data.settings)) return plain();
    const custom = canCustom(activeModel(data.settings));
    const upto = msgs.slice(0, msgs.indexOf(m) + 1).slice(-14);
    const story = transcript(upto, { userName, charName: charLabel || "Narrator" }).slice(-9000);
    const req = designRequest({
      part, userName, cast, theme, custom, story,
      world: universe ? `${universe.name}\n${cardCastText(universe, { limit: 1500 })}` : charLabel || "",
      stats: isUni ? playNote(universe, upto, userName, chatRef.current.playEdits).replace(/\n?\[Play:[^\]]*\]/, "") : "",
      scene: String(chatRef.current.scene?.text || "").slice(0, 1500),
    });
    const ask = async (r) => {
      const res = await completeText({ settings: data.settings, activity, signal: activity.signal, ...r, maxTokens: custom ? 6000 : 3000, temperature: 0.8 });
      if (res.cost != null || res.tokensIn != null) recordSpend(res, { side: true });
      return res.text;
    };
    try {
      const first = await ask(req);
      if (activity.signal.aborted) return;
      let got = readSpec(first, { custom });
      if (!got.spec) {
        const again = await ask(repairSpecRequest(req, first, got.errors));
        if (activity.signal.aborted) return;
        got = readSpec(again, { custom });
      }
      if (!got.spec) return plain();
      save(got.spec);
      if (universe && !theme && got.spec.theme !== "nova") update((d) => ({ ...d, universes: d.universes.map((u) => (u.id === universe.id && !playOf(u).theme ? { ...u, play: { ...(u.play || {}), theme: got.spec.theme } } : u)) }));
    } catch (e) {
      if (activity.signal.aborted) return;
      plain();
      activity.fail(e);
    }
  });

  return { generate, continueMessage, impersonateUser, runNotes, describeMember, scanCard, setupPlay, designGame };
}
