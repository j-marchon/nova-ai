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

/* Which kinds of request a block fires on (empty: all of them). Swipes and
   regenerations are ordinary replies here. */
const firesOn = (b, kind) => {
  const t = Array.isArray(b.triggers) ? b.triggers : [];
  if (!t.length) return true;
  return t.some((k) => (k === "swipe" || k === "regenerate" ? "normal" : k) === kind);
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
     names        { user, char }
     prefill      true when the provider takes an assistant prefill (Claude) */
export function buildStMessages({ st, fill = (t) => t, sections = {}, history = [], inject = [], summary = "", card = {}, mode = "normal", extra = "", direction = "", group = false, names = {}, prefill = false }) {
  const opt = st?.options || {};
  const kind = mode === "impersonate" ? "impersonate" : mode === "continue" ? "continue" : "normal";
  const blocks = (st?.blocks || []).filter((b) => b && b.on !== false);
  const ids = new Set(blocks.map((b) => b.id));

  const before = [];
  const after = [];
  const depthPrompts = [];
  let pastHistory = false;
  /* the card's own prompt stands in for the main prompt, its post-history
     for the post-history block ({{original}} is what the block said); with
     no such block it goes with the card, and after the conversation */
  const cardSystem = String(card.system || "").trim();
  const cardPost = String(card.post || "").trim();
  const withOriginal = (own, original) => fill(own.replace(/\{\{original\}\}/gi, () => original || ""));
  if (cardSystem && !ids.has("main")) sections = { ...sections, charDescription: [sections.charDescription, fill(cardSystem.replace(/\{\{original\}\}/gi, ""))].filter((t) => t && t.trim()).join("\n\n") };

  for (const b of blocks) {
    if (b.id === "chatHistory") { pastHistory = true; continue; }
    const into = pastHistory ? after : before;
    if (b.marker || ST_MARKERS.includes(b.id)) {
      if (b.id === "dialogueExamples") {
        const ex = exampleBlocks(sections.dialogueExamples);
        for (const e of ex) {
          const head = fill(opt.new_example_chat_prompt ?? "[Example Chat]");
          if (head.trim()) into.push({ role: "system", content: head, keep: true });
          into.push({ role: "system", content: e });
        }
      } else if (sections[b.id]?.trim()) {
        into.push({ role: "system", content: sections[b.id].trim() });
      }
      continue;
    }
    if (!firesOn(b, kind)) continue;
    const raw = String(b.content ?? "");
    const text = b.id === "main" && cardSystem ? withOriginal(cardSystem, raw)
      : b.id === "jailbreak" && cardPost ? withOriginal(cardPost, raw)
      : fill(raw);
    if (!text.trim()) continue;
    const role = ROLES.includes(b.role) ? b.role : "system";
    if (b.depth != null) depthPrompts.push({ depth: Math.max(0, Math.round(Number(b.depth) || 0)), order: Number.isFinite(Number(b.order)) ? Number(b.order) : 100, role, content: text.trim() });
    else into.push({ role, content: text.trim() });
  }
  if (cardPost && !ids.has("jailbreak")) after.push({ role: "system", content: fill(cardPost.replace(/\{\{original\}\}/gi, "")) });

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
    return out;
  });

  /* Continue with "continue prefill": the reply being continued is the
     last thing sent, as itself, and the model carries on from it */
  let continued = null;
  if (kind === "continue" && opt.continue_prefill && chat.length) {
    const last = chat.pop();
    const pre = last.role === "assistant" && prefill && opt.assistant_prefill ? fill(opt.assistant_prefill) : "";
    continued = { ...last, content: [pre, last.content].filter(Boolean).join("\n\n") + (opt.continue_postfix ?? "") };
  }

  chat = injectAtDepth(chat, [...depthPrompts, ...inject]);

  /* Continue without it: the reply moves to the end with the nudge after it */
  const tail = [];
  if (kind === "continue" && !continued) {
    const i = chat.findLastIndex((m) => !m.injected);
    if (i >= 0) {
      const [msg] = chat.splice(i, 1);
      tail.push(msg);
      const nudge = fill(String(opt.continue_nudge_prompt ?? "[Continue your last message without repeating its original content.]").replace(/\{\{lastChatMessage\}\}/gi, () => msg.content));
      if (nudge.trim()) tail.push({ role: "system", content: nudge });
    }
  }

  const empty = String(opt.send_if_empty || "");
  if (empty.trim() && kind === "normal" && chat.at(-1)?.role === "assistant") chat.push({ role: "user", content: fill(empty) });

  const start = fill(group ? opt.new_group_chat_prompt ?? "[Start a new group chat. Group members: {{group}}]" : opt.new_chat_prompt ?? "[Start a new Chat]");
  const msgs = [
    ...before,
    ...(summary?.trim() ? [{ role: "system", content: summary.trim() }] : []),
    ...(start.trim() ? [{ role: "system", content: start, keep: true }] : []),
    ...chat,
    ...tail,
    ...after,
  ];

  /* control prompts, always last */
  if (kind === "impersonate") {
    const imp = [fill(opt.impersonation_prompt ?? "[Write your next reply from the point of view of {{user}}, using the chat history so far as a guideline for the writing style of {{user}}. Don't write as {{char}} or system. Don't describe actions of {{char}}.]"), direction?.trim() ? `Build it from this idea: ${direction.trim()}` : ""].filter((t) => t.trim()).join("\n");
    if (imp) msgs.push({ role: "system", content: imp });
  }
  if (extra?.trim() && kind === "normal") msgs.push({ role: "system", content: extra.trim() });
  if (continued) msgs.push(continued);
  else if (prefill) {
    const pre = fill(kind === "impersonate" ? opt.assistant_impersonation || "" : kind === "normal" ? opt.assistant_prefill || "" : "");
    if (pre.trim()) msgs.push({ role: "assistant", content: pre });
  }

  const sent = opt.squash_system_messages ? squashSystem(msgs) : msgs;
  return sent.filter((m) => m.images?.length || String(m.content || "").trim()).map(({ keep, injected, ...m }) => m);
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
export const PLACEHOLDER = "[Start a new chat]";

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
