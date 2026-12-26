/* ---------- what was sent ----------

   The last few requests of each chat, kept in memory only: the exact
   messages, where each piece of them came from, what the reply cost, and
   where the prompt first differs from the one before it (a provider's cache
   holds up to that point). Shown in Chat settings → Token use.

   The prompt is built as always. buildApiMessages only tells `onPart` of each
   text it fills, and the pieces are found again in the finished messages when
   a record is opened, so nothing here can change what a model is sent. */

import { useSyncExternalStore } from "react";
import { activeSummary } from "./memory.js";
import { entryLabel } from "./lore.js";
import { cardText } from "./prompt.js";
import { genParams, styleLabel } from "./styles.js";
import { estTokens } from "./window.js";

export const CONVERSATION = "Conversation";
const NOVA = "Nova";
const KEPT = 4;    /* requests per chat */
const CHATS = 3;

/* ---------- where each text came from ---------- */

const CARD_FIELDS = [
  ["description", "description"], ["personality", "personality"], ["scenario", "scenario"],
  ["exampleDialogs", "example dialogue"], ["systemPrompt", "instructions"], ["postHistoryInstructions", "closing instructions"],
];

/* `args` is what buildApiMessages gets. Returns the `onPart` to give it, and
   the parts it has collected: { label, text }. */
export function tracer(args) {
  const { character, universe, ensemble, persona, lorebooks, settings, authorsNote, history, memory, scene, phone, play, scope, extra } = args;
  const style = genParams(settings);
  const labels = new Map();
  const parts = [];
  const name = (raw, label) => { const key = typeof raw === "string" ? raw.trim() : ""; if (key && !labels.has(key)) labels.set(key, label); };
  const part = (text, label) => { const t = typeof text === "string" ? text.trim() : ""; if (t) parts.push({ label, text: t }); };

  const blocks = style.st?.blocks || [];
  const block = (id) => blocks.find((b) => b.id === id)?.content || "";
  for (const c of [universe ? null : character, ...(ensemble || [])].filter(Boolean)) {
    for (const [key, label] of CARD_FIELDS) name(c[key], `${c.name}: ${label}`);
    /* the card's own instructions, with {{original}} taken out or filled in */
    for (const [key, label, id] of [["systemPrompt", "instructions", "main"], ["postHistoryInstructions", "closing instructions", "jailbreak"]]) {
      name(cardText(c[key]), `${c.name}: ${label}`);
      name(String(c[key] || "").trim().replace(/\{\{original\}\}/gi, () => block(id)), `${c.name}: ${label}`);
    }
    name(typeof c.depthPrompt === "string" ? c.depthPrompt : c.depthPrompt?.prompt, `${c.name}: note`);
  }
  if (universe) {
    name(universe.story, `${universe.name}: story`);
    name(universe.rules, `${universe.name}: rules`);
    for (const l of universe.locations || []) name(l.description, `Place: ${l.name}`);
    for (const c of universe.characters || []) for (const [key, v] of Object.entries(c)) if (!["id", "name", "avatar"].includes(key)) name(v, c.name);
  }
  name(persona?.description, `You: ${persona?.name || "persona"}`);
  for (const b of lorebooks || []) for (const e of b.entries || []) name(e.content, `Lorebook: ${entryLabel(e)}`);
  name(authorsNote?.text, "Author's note");
  const preset = styleLabel(settings);
  for (const b of blocks) name(b.content, `${preset}: ${b.name || b.id}`);
  for (const t of [style.prompt, style.post, style.reminder, ...Object.values(style.modes || {}), ...(style.layout || []).map((x) => x.text), ...(style.inject || []).map((x) => x.text), ...Object.values(style.st?.options || {})]) name(t, preset);

  /* what goes in as it is, never through the macros */
  part(activeSummary(history, memory), "Memory");
  part(scene?.text, "Scene notes");
  part(phone, "Phone");
  part(play, "Play");
  part(scope, "Nova Scope");
  part(extra, "This request");

  return {
    parts,
    onPart(raw, out) {
      if (raw && typeof raw === "object") return part(out, CONVERSATION);
      const label = labels.get(typeof raw === "string" ? raw.trim() : "");
      if (!label) return;
      part(out, label);
      /* a preset sends examples line by line, the speaker's name taken off */
      if (label.endsWith("example dialogue")) for (const line of String(out).split("\n")) {
        part(line, label);
        part(line.replace(/^[^:\n]{1,40}: /, ""), label);
      }
    },
  };
}

/* ---------- the pieces, found in what was sent ---------- */

const SHORT = 20;     /* shorter texts count only where they stand on their own */
const HEADING = 60;   /* a gap this small is a heading or a bracket: it goes with its text */
const alone = (text, from, to) => (from === 0 || text[from - 1] === "\n" || text.slice(from - 2, from) === ": ") && (to === text.length || text[to] === "\n");

/* One message as [{ label, text }], end to end. */
function piecesOf(text, parts) {
  const taken = [];
  for (const p of parts) {
    for (let at = text.indexOf(p.text); at >= 0; at = text.indexOf(p.text, at + p.text.length)) {
      const end = at + p.text.length;
      if (p.text.length < SHORT && !alone(text, at, end)) continue;
      if (taken.some((t) => at < t.end && end > t.at)) continue;
      taken.push({ at, end, label: p.label });
    }
  }
  taken.sort((a, b) => a.at - b.at);
  const out = [];
  const add = (label, from, to) => {
    if (to <= from) return;
    const prev = out.at(-1);
    if (prev?.label === label) prev.text += text.slice(from, to);
    else out.push({ label, text: text.slice(from, to) });
  };
  let at = 0;
  for (const t of taken) {
    const small = t.at - at <= HEADING;
    if (!small) add(NOVA, at, t.at);
    add(t.label, small ? at : t.at, t.end);
    at = t.end;
  }
  add(out.length && text.length - at <= HEADING ? out.at(-1).label : NOVA, at, text.length);
  return out;
}

/* A record as [{ role, label, text, tokens }], neighbours from the same place joined. */
export function segmentsOf(record) {
  const seen = new Set();
  const parts = record.parts.filter((p) => !seen.has(p.text) && seen.add(p.text)).sort((a, b) => b.text.length - a.text.length);
  const out = [];
  for (const m of record.messages) {
    for (const p of piecesOf(m.content, parts)) {
      const prev = out.at(-1);
      if (p.label === CONVERSATION && prev?.label === CONVERSATION) { prev.text += `\n\n${p.text}`; prev.count++; }
      else out.push({ role: m.role, label: p.label, text: p.text, count: 1 });
    }
  }
  return out.map((s) => ({ ...s, tokens: estTokens(s.text) }));
}

/* Where `now` stops matching `before`, the last request to the same model:
   null when there is none, { same: true } when all of it was sent again.
   `tokens` is how much of the start is unchanged, which a cache can hold. */
export function firstChange(before, now) {
  if (!before) return null;
  let tokens = 0;
  for (let i = 0; i < before.messages.length; i++) {
    const a = before.messages[i];
    const b = now.messages[i];
    if (a.role === b?.role && a.content === b.content) { tokens += estTokens(a.content); continue; }
    let at = 0;
    if (a.role === b?.role) while (at < a.content.length && a.content[at] === b.content[at]) at++;
    if (!b) return { same: true, tokens };
    /* the last message only grew: nothing before the new text changed */
    if (i === before.messages.length - 1 && at === a.content.length) return { same: true, tokens: tokens + estTokens(a.content) };
    /* the piece it falls in */
    let end = 0;
    const piece = segmentsOf({ ...now, messages: [b] }).find((s) => (end += s.text.length) > at);
    return { tokens: tokens + estTokens(a.content.slice(0, at)), label: piece?.label || NOVA };
  }
  return { same: true, tokens };
}

export const previousOf = (records, record) =>
  records.slice(0, records.indexOf(record)).findLast((r) => r.model === record.model && r.provider === record.provider);

export const traceText = (record) => record.messages.map((m) => `### ${m.role}\n\n${m.content}`).join("\n\n");

/* ---------- the records ---------- */

const NONE = [];
const chats = new Map();   /* chat id -> records, oldest first */
const subs = new Set();
let next = 0;

function put(chatId, records) {
  chats.delete(chatId);
  chats.set(chatId, records.slice(-KEPT));
  if (chats.size > CHATS) chats.delete(chats.keys().next().value);
  for (const fn of subs) fn();
}

/* One request as it leaves; returns its id. Pictures are counted, not kept. */
export function noteRequest(chatId, { messages, parts, model, provider, replyId, kind }) {
  const id = ++next;
  put(chatId, [...(chats.get(chatId) || NONE), {
    id, at: Date.now(), kind, model, provider, replyId, parts,
    messages: messages.map((m) => ({ role: m.role, content: String(m.content ?? ""), ...(m.images?.length ? { images: m.images.length } : {}) })),
  }]);
  return id;
}

export function noteUsage(chatId, id, usage) {
  const list = chats.get(chatId);
  if (list?.some((r) => r.id === id)) put(chatId, list.map((r) => (r.id === id ? { ...r, usage } : r)));
}

export const requestsOf = (chatId) => chats.get(chatId) || NONE;
export const useRequests = (chatId) =>
  useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => requestsOf(chatId), () => NONE);

/* ---------- what a reply took ----------

   { in, out, cached, cost, ms, model }; a number the service does not
   report is left out, never guessed. */
export function replyUsage(res, ms, model) {
  const u = { in: res?.tokensIn, out: res?.tokensOut, cached: res?.cached, cost: res?.cost, ms, model: res?.servedBy || model };
  return Object.fromEntries(Object.entries(u).filter(([, v]) => v != null));
}

/* two requests for one reply (a ban-list rewrite, a Continue), or a chat's total */
export function addUsage(a, b) {
  if (!a || !b) return a || b;
  const out = { ...a, ...b };
  for (const k of ["in", "out", "cached", "cost", "ms"]) if (a[k] != null || b[k] != null) out[k] = (a[k] || 0) + (b[k] || 0);
  return out;
}

/* ---------- a chat's variables ---------- */

/* { name: [old, new] } for what changed, or null; a side that did not exist is null */
export function varDiff(before = {}, after = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (String(before[k] ?? "") !== String(after[k] ?? "") || (k in before) !== (k in after)) out[k] = [before[k] ?? null, after[k] ?? null];
  }
  return Object.keys(out).length ? out : null;
}
