/* ---------- SillyTavern's chat-completion prompt, built the way it builds it ----------

   An imported SillyTavern preset is kept whole (tavern.js stPresetOf): every
   block with its switch, role, place and triggers, plus the preset's own
   lines for a new chat, Continue and Impersonate. buildStMessages lays a
   request out from it the way SillyTavern's openai.js does:

     - blocks before the Chat History marker, in the preset's order, each its
       own message in its own role; the card, persona, scenario, examples and
       world info go where their markers are
     - the new-chat line, then the conversation as real turns
     - in-chat blocks at their depth, grouped as SillyTavern groups them
       (by order, then system, user, assistant), with Nova's own context
       (author's note, the card's note, Nova Scope, the tracker) joining
       them as extension prompts would
     - blocks after the Chat History marker, then the control prompts
       (Impersonate, a one-off instruction, a Claude prefill)

   Nothing of Nova's own wording is added: no frame, no style reminder, no
   language line. What a provider will not take (a system message mid-chat,
   two user turns in a row) is fixed afterwards by postProcess, which is
   SillyTavern's "prompt post-processing". */

const ROLES = ["system", "user", "assistant"];

/* Blocks the preset fills from the chat rather than from its own text. */
export const ST_MARKERS = ["chatHistory", "dialogueExamples", "worldInfoBefore", "worldInfoAfter", "charDescription", "charPersonality", "scenario", "personaDescription"];

/* Which kinds of request a block fires on (empty: all of them). A swipe
   is SillyTavern's swipe or regenerate, never a normal reply. */
const firesOn = (b, kind) => {
  const t = Array.isArray(b.triggers) ? b.triggers : [];
  if (!t.length) return true;
  return t.some((k) => (kind === "swipe" ? k === "swipe" || k === "regenerate" : k === kind));
};

/* A name the OpenAI `name` field accepts. */
const safeName = (n) => String(n || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);

/* SillyTavern's <START> blocks, each as its own run of example lines. */
export function exampleBlocks(text) {
  return String(text || "")
    .replace(/\r/g, "")
    .split(/<START>/i)
    .map((b) => b.trim())
    .filter(Boolean);
}

/* One <START> block as SillyTavern's parseExampleIntoIndividual reads it:
   a message per speaker, `example_user` or `example_assistant`, so squashing
   keeps them apart. The "Name: " stays on each line, which is what its
   Claude, Gemini and merge conversions put back anyway. A block with no
   speaker SillyTavern knows is sent whole rather than dropped. */
export function exampleMessages(block, { user = "", chars = [] } = {}) {
  const out = [];
  let lines = [];
  let who = null;
  const flush = () => {
    const content = lines.join("\n").trim();
    if (who && content) out.push({ role: "system", name: who, content });
    lines = [];
  };
  for (const line of String(block || "").split("\n")) {
    const next = user && line.startsWith(`${user}:`) ? "example_user"
      : chars.some((c) => c && line.startsWith(`${c}:`)) ? "example_assistant" : null;
    if (next && who && next !== who) flush();
    if (next) who = next;
    lines.push(line);
  }
  flush();
  const whole = String(block || "").trim();
  return out.length ? out : whole ? [{ role: "system", content: whole }] : [];
}

/* In-chat prompts into the conversation, exactly as SillyTavern's
   populationInjectionPrompts does it: newest-first, depth by depth, each
   depth's prompts grouped by order (high to low) and, within an order, by
   role (system, user, assistant), one message per role. */
export function injectAtDepth(history, prompts) {
  const list = (prompts || []).filter((p) => p && String(p.content || "").trim());
  if (!list.length) return history;
  const rev = [...history].reverse();
  const max = Math.max(...list.map((p) => p.depth));
  let inserted = 0;
  for (let d = 0; d <= max; d++) {
    const here = list.filter((p) => p.depth === d);
    if (!here.length) continue;
    const orders = [...new Set(here.map((p) => p.order ?? 100))].sort((a, b) => b - a);
    const out = [];
    for (const o of orders) {
      for (const role of ROLES) {
        const text = here.filter((p) => (p.order ?? 100) === o && (p.role || "system") === role).map((p) => String(p.content).trim()).join("\n");
        if (text) out.push({ role, content: text, injected: true });
      }
    }
    rev.splice(d + inserted, 0, ...out);
    inserted += out.length;
  }
  return rev.reverse();
}

/* Everything one request sends, as a SillyTavern preset lays it out.

     st           the kept preset ({ blocks, options })
     fill(t)      runs the macros on a text
     sections     the marker texts, already filled: charDescription, …
     history      [{ role: user|assistant|system, content, name, images }]
     inject       Nova's in-chat prompts [{ depth, role, order, content }]
     summary      the chat's memory, before the conversation
     card         { system, post }: the card's own prompt and post-history
     mode         "normal" | "continue" | "impersonate"
     extra        a one-off instruction, last of all
     direction    an idea for Impersonate
     group        a chat with more than one character
     swipe        a new version of the last reply (fires swipe blocks)
     names        { user, char, cast }: cast, everyone the examples may quote
     prefill      how a "start the reply with" line can go: true, as the
                  start of Claude's turn; "user", as the user's (Claude
                  models that refuse a prefill, as SillyTavern sends it);
                  false, not at all (SillyTavern sends it to Claude only) */
export function buildStMessages({ st, fill = (t) => t, sections = {}, history = [], inject = [], summary = "", card = {}, mode = "normal", swipe = false, extra = "", direction = "", group = false, names = {}, prefill = false }) {
  const opt = st?.options || {};
  const kind = mode === "impersonate" ? "impersonate" : mode === "continue" ? "continue" : "normal";
  const trigger = kind === "normal" && swipe ? "swipe" : kind;
  const asPrefill = prefill === true;
  const blocks = (st?.blocks || []).filter((b) => b && b.on !== false);

  const before = [];
  const after = [];
  const depthPrompts = [];
  let pastHistory = false;
  /* The card's own prompt stands in for the main prompt, its post-history
     for the post-history block ({{original}} is what the block said), only
     where SillyTavern lets it: the block is in the preset, switched on and
     not locked. Anywhere else the preset wins and the card's is not sent. */
  const takes = (id) => blocks.some((b) => b.id === id && !b.locked);
  const cardSystem = takes("main") ? String(card.system || "").trim() : "";
  const cardPost = takes("jailbreak") ? String(card.post || "").trim() : "";
  const withOriginal = (own, original) => fill(own.replace(/\{\{original\}\}/gi, () => original || ""));

  for (const b of blocks) {
    if (b.id === "chatHistory") { pastHistory = true; continue; }
    const into = pastHistory ? after : before;
    if (b.marker || ST_MARKERS.includes(b.id)) {
      if (b.id === "dialogueExamples") {
        const ex = exampleBlocks(sections.dialogueExamples);
        const speakers = { user: names.user, chars: names.cast?.length ? names.cast : [names.char] };
        for (const e of ex) {
          const head = fill(opt.new_example_chat_prompt ?? "[Example Chat]");
          if (head.trim()) into.push({ role: "system", content: head, keep: true });
          into.push(...exampleMessages(e, speakers));
        }
      } else if (sections[b.id]?.trim()) {
        into.push({ role: "system", content: sections[b.id].trim() });
      }
      continue;
    }
    /* a main prompt that does not fire still takes the card's (SillyTavern
       keeps an empty one in its place) */
    const fires = firesOn(b, trigger);
    if (!fires && !(b.id === "main" && cardSystem)) continue;
    const raw = fires ? String(b.content ?? "") : "";
    const text = b.id === "main" && cardSystem ? withOriginal(cardSystem, raw)
      : b.id === "jailbreak" && cardPost ? withOriginal(cardPost, raw)
      : fill(raw);
    if (!text.trim()) continue;
    const role = ROLES.includes(b.role) ? b.role : "system";
    if (b.depth != null) depthPrompts.push({ depth: Math.max(0, Math.round(Number(b.depth) || 0)), order: Number.isFinite(Number(b.order)) ? Number(b.order) : 100, role, content: text.trim() });
    else into.push({ role, content: text.trim() });
  }

  /* the conversation, named the way the preset asks */
  const nb = Number(opt.names_behavior ?? 0);
  let chat = history.map((m) => {
    const who = m.name || (m.role === "user" ? names.user : names.char);
    let content = String(m.content ?? "").replace(/\r/g, "");
    const out = { role: m.role === "system" ? "system" : m.role === "assistant" ? "assistant" : "user" };
    if (nb === 2 && m.role !== "system" && who) content = `${who}: ${content}`;
    else if (nb === 0 && group && m.role === "assistant" && who) content = `${who}: ${content}`;
    else if (nb === 1 && m.role !== "system" && who) out.name = safeName(who);
    out.content = content;
    if (m.images?.length) out.images = m.images;
    out.fromChat = true;
    return out;
  });

  /* Continue with "continue prefill": the reply being continued is the
     last thing sent, as itself, and the model carries on from it. A Claude
     model that refuses a prefill gets the nudge below instead, the one way
     it still carries on the same reply. */
  let continued = null;
  if (kind === "continue" && opt.continue_prefill && prefill !== "user" && chat.length) {
    const last = chat.pop();
    const pre = last.role === "assistant" && asPrefill && opt.assistant_prefill ? fill(opt.assistant_prefill) : "";
    continued = { ...last, content: [pre, last.content].filter(Boolean).join("\n\n") };
  }

  chat = injectAtDepth(chat, [...depthPrompts, ...inject]);

  /* Continue without it: the reply goes to the very end, after the
     post-history blocks, with the nudge after it */
  const tail = [];
  if (kind === "continue" && !continued) {
    const i = chat.findLastIndex((m) => !m.injected);
    if (i >= 0) {
      const [msg] = chat.splice(i, 1);
      tail.push(msg);
      /* SillyTavern's continue postfix, on the text the nudge quotes */
      const said = /\s$/.test(msg.content) ? msg.content : msg.content + (opt.continue_postfix ?? " ");
      const nudge = fill(String(opt.continue_nudge_prompt ?? "[Continue your last message without repeating its original content.]").replace(/\{\{lastChatMessage\}\}/gi, () => said));
      if (nudge.trim()) tail.push({ role: "system", content: nudge });
    }
  }

  const empty = String(opt.send_if_empty || "");
  if (empty.trim() && chat.at(-1)?.role === "assistant") chat.push({ role: "user", content: fill(empty) });

  const start = fill(group ? opt.new_group_chat_prompt ?? "[Start a new group chat. Group members: {{group}}]" : opt.new_chat_prompt ?? "[Start a new Chat]");
  const msgs = [
    ...before,
    ...(summary?.trim() ? [{ role: "system", content: summary.trim() }] : []),
    ...(start.trim() ? [{ role: "system", content: start, keep: true }] : []),
    ...chat,
    ...after,
    ...tail,
  ];

  /* control prompts, always last */
  if (kind === "impersonate") {
    const imp = [fill(opt.impersonation_prompt ?? "[Write your next reply from the point of view of {{user}}, using the chat history so far as a guideline for the writing style of {{user}}. Don't write as {{char}} or system. Don't describe actions of {{char}}.]"), direction?.trim() ? `Build it from this idea: ${direction.trim()}` : ""].filter((t) => t.trim()).join("\n");
    if (imp) msgs.push({ role: "system", content: imp });
  }
  if (extra?.trim() && kind === "normal") msgs.push({ role: "system", content: extra.trim() });
  if (continued) msgs.push(continued);
  else if (prefill) {
    const pre = fill(kind === "impersonate" ? opt.assistant_impersonation || "" : opt.assistant_prefill || "");
    if (pre.trim()) msgs.push({ role: asPrefill ? "assistant" : "user", content: pre });
  }
  /* Claude models that refuse a prefill: a closing assistant block from the
     preset is read as the user's, as SillyTavern sends it. A closing reply
     from the chat stays the AI's (api.js asks it to go on). */
  const lastOne = msgs.findLast((m) => m.images?.length || String(m.content || "").trim());
  if (prefill === "user" && lastOne?.role === "assistant" && !lastOne.fromChat) lastOne.role = "user";

  const sent = opt.squash_system_messages ? squashSystem(msgs) : msgs;
  return sent.filter((m) => m.images?.length || String(m.content || "").trim()).map(({ keep, injected, fromChat, ...m }) => m);
}

/* SillyTavern's "squash system messages": neighbouring unnamed system
   messages become one, except the new-chat and example headers. */
export function squashSystem(msgs) {
  const out = [];
  for (const m of msgs) {
    const prev = out.at(-1);
    if (prev && m.role === "system" && prev.role === "system" && !m.name && !prev.name && !m.keep && !prev.keep) prev.content += `\n${m.content}`;
    else out.push({ ...m });
  }
  return out;
}

/* ---------- prompt post-processing ----------

   SillyTavern's mergeMessages, the fix for providers that refuse what a
   preset sends (several system messages, one mid-chat, two user turns in a
   row, a conversation not opening with the user):

     none     sent as built
     merge    neighbouring messages of the same role become one
     semi     merge, and every system message but the first becomes user
     strict   semi, and the conversation always opens with a user turn
     single   everything as one user message

   Names (`name`) become "Name: " prefixes, since most of these providers
   drop the field. Pictures ride on the message they were sent with. */
export const PROMPT_PROCESSING = ["none", "merge", "semi", "strict", "single"];
export const PLACEHOLDER = "Let's get started.";

export function postProcess(messages, type) {
  if (!type || type === "none") return messages;
  const strict = type === "semi" || type === "strict" || type === "single";
  let list = messages.map((m) => {
    let content = String(m.content ?? "");
    if (m.name && m.role !== "system" && !content.startsWith(`${m.name}: `)) content = `${m.name}: ${content}`;
    const { name, ...rest } = m;
    return { ...rest, content, role: type === "single" ? "user" : m.role };
  });
  const merge = (arr) => {
    const out = [];
    for (const m of arr) {
      const prev = out.at(-1);
      if (prev && prev.role === m.role && m.content) {
        prev.content = prev.content ? `${prev.content}\n\n${m.content}` : m.content;
        if (m.images?.length) prev.images = [...(prev.images || []), ...m.images];
      } else out.push({ ...m });
    }
    return out;
  };
  list = merge(list);
  if (strict) {
    list.forEach((m, i) => { if (i > 0 && m.role === "system") m.role = "user"; });
    if (type === "strict") {
      if (list[0]?.role === "system" && list[1]?.role !== "user") list.splice(1, 0, { role: "user", content: PLACEHOLDER });
      else if (list.length && list[0].role !== "system" && list[0].role !== "user") list.unshift({ role: "user", content: PLACEHOLDER });
    }
    list = merge(list);
  }
  if (!list.length) list.push({ role: "user", content: PLACEHOLDER });
  return list;
}
