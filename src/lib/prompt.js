import { activeModel, endpointFor, prefillMode, thinkingFor } from "./api.js";
import { localServerOf } from "./localServer.js";
import { buildStMessages } from "./stPrompt.js";
import { DEFAULT_HISTORY_TOKENS, MAX_HISTORY_TOKENS } from "./data.js";
import { genParams, thinkingOn, writesNotes } from "./styles.js";
import { LOCAL_THINKING_ROOM, thinkDirective } from "./thinking.js";
import { estTokens, msgTokens, trimHistory } from "./window.js";
import { MEMORY_MIN, activeSummary, memoryCovered } from "./memory.js";
import { DEFAULT_LORE_BUDGET, loreOptions, lorePlace, loreRules, selectLore } from "./lore.js";
import { DEFAULT_PRESET_ID, NOTES_TOKENS, SCENE_NOTES } from "./defaultPreset.js";
import { runMacros } from "./macros.js";
import { PLAY_RULES, compactGames, playOf } from "./play.js";
import { SCENE_VOICE } from "./storyVoice.js";
import { applyPromptRegex, chatRegex, depthPromptOf } from "./tavern.js";
import { recallPassages } from "./rag.js";

/* ---------- prompt assembly ---------- */

/* ---------- habits the model has fallen into in this chat ----------

   What a local backend does with DRY and banned-string samplers, done the
   only way an API allows: by reading the last few replies and telling the
   model what it keeps doing. It sees three habits, the ones that make every
   character sound the same:

     openers    two or more recent replies starting with the same words
     questions  most recent replies ending on a question
     phrases    the same four-word run turning up in several replies

   Only replies still in the recent window count, so a habit drops out on its
   own once the model stops. Nothing is sent when nothing repeats.

   The notes describe a habit; they never quote it. They used to — "do not
   open with 'Her eyes narrow…' again" — which is the same mistake the ban
   list is careful to avoid: a phrase written into the prompt is a phrase put
   in front of the model, right at the point of writing. Large models mostly
   read that as the prohibition it is. Small ones copy what they are shown,
   and the note became the strongest vote *for* the habit it was meant to
   break. So the detection is unchanged and the note only names the kind of
   repetition and asks for something new, which gives a small model nothing
   to copy. */
export const REPEAT_WINDOW = 6;

/* over the memory (memory.js): a list that is only ever added to */
const STORY_SO_FAR = "[Story so far]\nWhat happened earlier in this story, before the conversation below, oldest first. Where two lines disagree, the later one is true.";

/* What stands in a prompt beside the chat, held back from a local server's
   context along with the reply: this much where no chat was measured
   (withPromptRoom), about Nova's own preset with a short card. */
export const LOCAL_PROMPT_ROOM = 1900;
/* and the notes that come and go: the scene, the world log */
const NOTES_ROOM = 400;
const RECALL_ROOM = 350;

/* The settings with this chat's own preset, cards, lore and memory measured, so
   the window takes what they leave: a flat guess wasted context on a short card
   and ran past it with a long one. Everyone who asks about one chat's window
   has to pass these, or the memory and the prompt disagree on where it starts. */
export function withPromptRoom(settings, { memory, ...parts }) {
  if (endpointFor(settings).src !== "local" || !(parts.character || parts.universe)) return settings;
  const fixed = buildApiMessages({ ...parts, settings, history: [], vars: { ...parts.vars } }).reduce((n, m) => n + msgTokens(m), 0);
  /* keyword lore is seldom all there at once: half, and the reply's room covers a busy turn */
  const keyed = settings.loreOn === false ? 0 : (parts.lorebooks || []).flatMap((b) => b?.entries || []).reduce((n, e) => n + (!e || e.constant || e.enabled === false ? 0 : estTokens(e.content)), 0);
  return { ...settings, memoryTokens: estTokens(memory?.summary), promptRoom: fixed + Math.floor(Math.min(settings.loreBudget || DEFAULT_LORE_BUDGET, keyed) / 2) };
}

/* The history window for a reply: the Context window setting, held under
   what a local server was started with (its context less the reply and the
   rest of the prompt), so it never cuts the card off the front. Left on
   automatic (0), a local server's window is most of that (the rest is for
   messages still waiting for their summary, historyCeiling), and any other
   service, which charges for it, gets the default. */
export function historyBudget(settings) {
  const cap = localHistoryCap(settings);
  const want = settings?.historyTokens || (cap ? Math.min(Math.floor(cap * 0.9), MAX_HISTORY_TOKENS) : DEFAULT_HISTORY_TOKENS);
  return cap ? Math.min(want, cap) : want;
}

/* How far messages still waiting for their summary may grow the window
   (window.js trimHistory). On a local server they may borrow half the
   reply's room and no more: past its context it drops the card. */
export function historyCeiling(settings) {
  const cap = localHistoryCap(settings);
  const twice = historyBudget(settings) * 2;
  return cap ? Math.min(twice, cap + Math.floor(localRoom(settings).reply / 2)) : twice;
}

/* What a local server's context leaves for the chat and its memory; null when
   the server is not local or has not said its context */
function localLeft(settings) {
  const room = localRoom(settings);
  return room && room.ctx - room.reply - (writesNotes(settings) ? NOTES_TOKENS : thinkingFor(settings) ? LOCAL_THINKING_ROOM : 0) - (settings.promptRoom ?? LOCAL_PROMPT_ROOM) - NOTES_ROOM - (settings.ragOn ? RECALL_ROOM : 0);
}

/* How long the memory may grow before older lines are shortened: a quarter of
   the window that was set, or on a local server's automatic one two fifths of
   what is left. At a smaller fixed size a long story pushed everything but its
   last part out of the memory. */
export function memoryRoom(settings) {
  const left = localLeft(settings);
  const quarter = Math.floor((settings?.historyTokens || DEFAULT_HISTORY_TOKENS) / 4);
  return Math.max(MEMORY_MIN, left == null ? quarter : Math.min(Math.floor(left * 0.4), settings.historyTokens ? quarter : Infinity));
}

/* The most the window may take there. The memory takes its room from it only
   as it fills, a quarter at a time: a window that shrank with every note would
   start somewhere else each time, and the cache would be lost. */
export function localHistoryCap(settings) {
  const left = localLeft(settings);
  if (left == null) return null;
  if (settings.memoryOn === false) return Math.max(1000, left);
  const room = memoryRoom(settings);
  const quarters = Math.min(4, Math.max(1, Math.ceil((4 * (settings.memoryTokens || 0)) / room)));
  return Math.max(1000, Math.floor(left - (room * quarters) / 4));
}

/* A preset made for large models can ask for 8,000 tokens of reply, more
   than some local contexts hold: at most an eighth is kept free for it. A
   reply may still run longer, into whatever the prompt left (api.js). */
function localRoom(settings) {
  const ep = endpointFor(settings);
  const ctx = ep.src === "local" ? localServerOf(ep.base)?.ctx : null;
  return ctx ? { ctx, reply: Math.min(genParams(settings).max_tokens || 1000, Math.floor(ctx / 8)) } : null;
}

/* The ban list, one phrase per line in Settings. Matched case-insensitively
   anywhere in the reply. It is never put in the prompt up front — naming a
   phrase to avoid puts it in front of the model — only in the one-off note on
   a rewrite, after the model has already used it. */
export function bannedList(raw) {
  const seen = new Set();
  for (const line of String(raw || "").split("\n")) {
    const p = line.trim().toLowerCase();
    if (p.length >= 2) seen.add(p);
  }
  return [...seen];
}

export function bannedHits(text, list) {
  const t = text.toLowerCase();
  return list.filter((p) => t.includes(p));
}

/* Words too common to make a four-word run a "phrase" worth mentioning. */
export const STOPWORDS = new Set(("a an the and or but so of to in on at for with from by as is are was were be been it its " +
  "i you he she they we me him her them us my your his their our this that there what not no do does did " +
  "just then if into up out about like have has had will would can could " +
  "don't i'm it's can't won't i'll you're that's didn't isn't what's i've").split(" "));

/* speech and narration alike, lowercase, markup and punctuation out */
export const words = (t) => t.toLowerCase().replace(/[*_"“”]/g, " ").replace(/[^\p{L}\p{N}'\s]/gu, " ").split(/\s+/).filter(Boolean);

export function repetitionNotes(history) {
  const recent = history.filter((m) => m.role === "assistant" && !m.hidden).slice(-REPEAT_WINDOW).map((m) => m.content || "");
  if (recent.length < 2) return [];
  const notes = [];

  /* Openers: the first three words, narration and speech alike, or failing
     that the first two — "*leans in*" is a habit too — as long as they are
     not both filler ("I don't" is not a habit worth naming). */
  const commonOpener = (n) => {
    const count = new Map();
    for (const t of recent) {
      const w = words(t).slice(0, n);
      if (w.length < n || w.every((x) => STOPWORDS.has(x))) continue;
      const k = w.join(" ");
      count.set(k, (count.get(k) || 0) + 1);
    }
    return [...count].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const opener = commonOpener(3) || commonOpener(2);
  if (opener) notes.push("Several of your recent replies opened the same way; open this one with a different subject, action or line.");

  /* Questions: the last three replies, judged on their final sentence. */
  const last3 = recent.slice(-3);
  const asked = last3.filter((t) => /\?\s*[*"”]*\s*$/.test(t.trim())).length;
  if (last3.length >= 2 && asked >= 2) notes.push("Your recent replies ended on a question; end this one on something else.");

  /* Phrases: four-word runs found in at least three different replies,
     skipping runs made of filler words. Overlapping runs from the same
     phrase are collapsed so one habit is named once. */
  const seen = new Map();
  for (const t of recent) {
    const w = words(t);
    const mine = new Set();
    for (let i = 0; i + 4 <= w.length; i++) {
      const run = w.slice(i, i + 4);
      if (run.filter((x) => !STOPWORDS.has(x)).length < 2) continue;
      mine.add(run.join(" "));
    }
    for (const k of mine) seen.set(k, (seen.get(k) || 0) + 1);
  }
  const picked = [];
  for (const [k] of [...seen].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1])) {
    /* runs sharing a content word are the same habit seen through a
       different window, so name only the most frequent one */
    const content = k.split(" ").filter((x) => !STOPWORDS.has(x));
    if (picked.some((p) => content.some((x) => p.split(" ").includes(x)))) continue;
    picked.push(k);
    if (picked.length === 3) break;
  }
  if (picked.length) notes.push("Some wording keeps coming back across your recent replies; use fresh wording and images instead of echoing earlier replies.");

  return notes;
}

/* ---------- language ----------

   Replies follow the language you write in, rather than a hardcoded "Write
   in English" that made every chat in any other language an argument with
   the system prompt. A character whose own language differs may let a word
   or a short phrase of it through — an oath, an endearment — where it fits
   them, but the reply stays readable. */
export function languageRule(userName, charLabel) {
  return (
    `Write in the language ${userName} writes in. ` +
    `${charLabel} may slip in a word or a short phrase from a native language of their own where it fits who they are, ` +
    `but the reply as a whole stays in ${userName}'s language.`
  );
}

/* ---------- the card's own instructions ----------

   A character card can carry two instructions from its author: a system
   prompt, and post-history instructions meant to sit after the conversation.
   Plenty of cards depend on them — a narrator card, a card with a game in it,
   a character whose rules are the point.

   They are kept and sent, under the card's name, with one boundary: [Style]
   still decides length and layout, because the reply style is something you
   chose and the card's author never saw. The system prompt goes with the
   card, in the cached block; post-history instructions go where their name
   says, at the end, next to the reply-style line.

   {{original}} is SillyTavern's slot for "the frontend's own prompt goes
   here". Nova's own prompt is always present, so the slot is just removed. */
export const cardText = (t) => String(t || "").replace(/\{\{original\}\}/gi, "").trim();

const listNames = (names) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/* Everything one request sends. Modes:

     character   one card              (character), with the cards of any
                 of your characters linked into its Scope cast (ensemble)
     universe    a world and its cast  (universe)

   and `mode: "impersonate"` asks for your next message instead of theirs.
   `memory` and `scene` are the chat's notes (see memory.js); `lorebooks`
   the books in play for this chat (see lore.js). `scope` is the Nova Scope
   note for a chat with Scope on (see scope.js), or nothing. */
export function buildApiMessages({
  character, universe, ensemble = [], persona, username, history, settings,
  extra, memory, scene, mode, swipe = false, direction, lorebooks, scope, vars = {}, seed,
  world, phone, play,
  authorsNote, recalledContext, loreTimed, onLoreTimed,
  /* told of each text as it is filled, and each message sent (trace.js); it changes nothing */
  onPart,
}) {
  const userName = persona?.name || username || "You";
  const style = genParams(settings);
  /* the linked cards, sent whole beside the host's (scope.js linkedCards) */
  const linked = !universe && Array.isArray(ensemble) ? ensemble.filter(Boolean) : [];
  const isEnsemble = linked.length > 0;
  /* {{char}} as well as {{user}}, so a style can name either side. With
     an ensemble it is still the host; each card's own text fills {{char}}
     with its own name. */
  const charName = universe ? universe.name : character?.name || "the character";
  /* Any case, since prompts write {{User}} and {{Char}} as often as not.
     The rest of SillyTavern's macros run here too (macros.js): dice, notes,
     and the chat's variables in `vars`, which is changed in place and is
     the caller's to save. Everything is filled in the order it is sent, so
     a block reads what the blocks above it set. */
  const card = universe ? { description: universe.story, scenario: universe.rules } : character || {};
  const lastOf = (role) => [...(history || [])].reverse().find((m) => !role || m.role === role)?.content || "";
  /* what {{description}}, {{lastUserMessage}} … read (macros.js FIELD) */
  const fields = {
    description: card.description, personality: card.personality, scenario: card.scenario,
    persona: persona?.description, mesExamples: card.exampleDialogs,
    charPrompt: card.systemPrompt, charInstruction: card.postHistoryInstructions,
    creatorNotes: card.creatorNotes, charVersion: card.characterVersion, greeting: card.firstMessage,
    lastMessage: lastOf(), lastUserMessage: lastOf("user"), lastCharMessage: lastOf("assistant"),
    model: activeModel(settings),
  };
  /* Lorebooks. Always-on entries go in the fixed block, keyword entries at
     the end (below). See lore.js for why that split keeps the cache. */
  const lore = settings.loreOn !== false && lorebooks?.length
    ? selectLore(lorebooks, history, loreOptions({ settings, character, universe, ensemble, user: userName, mode, swipe, timed: loreTimed }))
    : { constant: [], triggered: [], timed: loreTimed };
  /* the next timed-effects record (lore.js), the caller's to save */
  onLoreTimed?.(lore.timed);
  /* entries for {{outlet::name}}, and which of them a text above has read */
  const outletOf = (e) => (lorePlace(e).where === "outlet" ? loreRules(e).outletName : "");
  const outletsRead = new Set();
  const outlet = (name) => {
    outletsRead.add(name);
    return lore.constant.concat(lore.triggered).filter((e) => name && outletOf(e) === name).map((e) => e.content.trim()).join("\n");
  };
  const everyone = [...(universe ? universe.characters || [] : [character]), ...(ensemble || [])].map((c) => c?.name).filter(Boolean).join(", ");
  const fill = (t, name = charName) => {
    const out = runMacros(t || "", { vars, user: userName, char: name, group: everyone || charName, outlet, fields, seed });
    onPart?.(t, out);
    return out;
  };
  const useCard = settings.cardInstructions !== false;

  /* The framing sentence is style-derived. It used to say "immersive" for
     every preset regardless of which was selected, which is why a Direct chat
     still answered like an immersive one: the opening line of a system prompt
     outweighs a [Style] block sitting below a long character card. */
  const frame = style.frame || "a roleplay";

  /* Example dialogue is the strongest style signal in the whole prompt — a
     model copies a sample far more readily than it follows an instruction,
     so a card written with long flowery samples was overriding Direct on its
     own. Naming what the sample is for keeps it a voice reference instead of
     a template for length and layout. */
  const examples = (c, heading) =>
    c.exampleDialogs
      ? `\n\n[${heading}]\nThese show how ${c.name} speaks: vocabulary, rhythm, attitude. Follow their voice and formatting unless your custom instructions say otherwise.\n\n` +
        fill(c.exampleDialogs, c.name)
      : "";
  const instructions = (c, heading) =>
    useCard && cardText(c.systemPrompt)
      ? `\n\n[${heading}]\n${fill(cardText(c.systemPrompt), c.name)}`
      : "";

  /* one card in full, for a cast of several (an ensemble, or your own
     characters joined to a universe through Nova Scope) */
  const cardBlock = (c) =>
    `\n\n[Character: ${c.name}]\n${fill(c.description, c.name) || c.name}` +
    (c.personality ? `\n\n[${c.name}'s personality]\n${fill(c.personality, c.name)}` : "") +
    (c.scenario ? `\n\n[${c.name}'s scenario]\n${fill(c.scenario, c.name)}` : "") +
    examples(c, `${c.name}'s example dialogue`) +
    instructions(c, `${c.name}: instructions from the card's author`);

  let sys;
  if (universe) {
    sys = `You are running ${frame} set in the world of "${universe.name}" with ${userName}. You play the world, the narration and every listed character. Always stay inside the fiction and never break the fourth wall.`;
    if (universe.story) sys += `\n\n[Story]\n${fill(universe.story)}`;
    if (universe.rules) sys += `\n\n[World rules]\n${fill(universe.rules)}`;
    if (universe.locations?.length)
      sys += `\n\n[Locations]\n` + universe.locations.map((l) => `- ${fill(l.name)}${l.description ? `: ${fill(l.description)}` : ""}`).join("\n");
    if (universe.characters?.length)
      sys += `\n\n[Characters]\n` + universe.characters.map((c) =>
        `- ${fill(c.name, c.name)}${c.description ? `: ${fill(c.description, c.name)}` : ""}${c.personality ? ` (personality: ${fill(c.personality, c.name)})` : ""}${Object.entries(c).filter(([key, value]) => !["id", "name", "avatar", "description", "personality"].includes(key) && typeof value === "string" && value).map(([key, value]) => `\n  [${key}] ${fill(value, c.name)}`).join("")}`
      ).join("\n");
    /* your own characters in its Nova Scope cast, sent whole (scope.js ensembleOf) */
    for (const c of Array.isArray(ensemble) ? ensemble.filter(Boolean) : []) sys += cardBlock(c);
    /* What makes a universe a world rather than a group chat. Static, so the
       cached block holds; what is going on right now rides in the tail (the
       world tracker and [Elsewhere lately], memory.js). */
    sys += `\n\n[How this world runs]\n` +
      `- The world does not wait for ${userName}. Time passes, weather and light change, and every character has goals, plans and a routine of their own, which they pursue on screen and off.\n` +
      `- You are also the world's narrator. When it fits, let the world act first: a sound outside, news arriving, someone walking in with their own reason to be there. Keep it grounded in the current location.\n` +
      `- Characters who are elsewhere stay elsewhere. What they do reaches this scene only in plausible ways: arriving, calling, a message, rumours, consequences.\n` +
      `- When the private tracker or [Elsewhere lately] mentions something happening elsewhere, let it surface when it would naturally reach this place, never all at once and never as a summary.\n` +
      `- Stay consistent with the world's rules and places. Never write ${userName}'s words, actions or thoughts.`;
    sys += `\n\nSeveral characters may appear in the same reply when it makes sense. Begin each character's part with **Name:** on its own line, even when only one speaks; narration that belongs to nobody in particular needs no label. That is the only place double asterisks are allowed.`;
    /* the scene rules Nova Scope uses (storyVoice.js), here with or without Scope */
    sys += `\n\n[How a scene with several people reads]\n${SCENE_VOICE(userName).join("\n")}`;
    /* played like a story game (play.js): the rules here, the state in the tail */
    if (playOf(universe).on) sys += `\n\n${PLAY_RULES(userName, playOf(universe))}`;
  } else if (isEnsemble) {
    /* The host's card and every linked card, in full, in one fixed block:
       the same bytes every turn, so the prefix cache holds. Who leads a
       reply is said at the end of the prompt (scope.js scopeNote). */
    const cast = [character, ...linked];
    sys = `You are ${listNames(cast.map((c) => c.name))}, and you voice everyone else in ${frame} with ${userName}. Always stay in character and never break the fourth wall.`;
    for (const c of cast) sys += cardBlock(c);
    sys += `\n\nWhen more than one of them speaks or acts, begin each one's part with **Name:** on its own line. That is the only place double asterisks are allowed.`;
  } else {
    sys = `You are ${character.name} in ${frame} with ${userName}. Always stay in character and never break the fourth wall.`;
    /* filled like everything else, since imported cards write {{char}} and
       {{user}} all through their descriptions */
    if (character.description) sys += `\n\n[Character]\n${fill(character.description)}`;
    if (character.personality) sys += `\n\n[Personality]\n${fill(character.personality)}`;
    if (character.scenario) sys += `\n\n[Scenario]\n${fill(character.scenario)}`;
    sys += examples(character, "Example dialogue");
    sys += instructions(character, "Instructions from the card's author");
  }

  const baseSys = sys;
  if (persona?.description) sys += `\n\n[About ${userName}]\n${fill(persona.description)}`;

  /* an outlet entry goes here too unless the card's text already placed it */
  const unread = (list) => list.filter((e) => !outletsRead.has(outletOf(e) || null));
  const constant = unread(lore.constant);
  if (constant.length) sys += `\n\n[World info]\n${constant.map((e) => fill(e.content.trim())).join("\n\n")}`;

  /* The long-term memory. After the cards and before [Style]: it changes only
     when the window's start moves, which reprocesses everything after the
     cut anyway, so the cards above it stay cached. */
  const memoryOn = settings.memoryOn !== false;
  const summary = memoryOn ? activeSummary(history, memory) : "";
  /* {{summary}}, as SillyTavern's Summarize fills it */
  fields.summary = summary;
  if (summary) sys += `\n\n${STORY_SO_FAR}\n${summary}`;

  /* An imported SillyTavern preset kept whole is built its own way
     (stPrompt.js), with nothing of Nova's wording around it. */
  if (style.st) {
    const covered = memoryOn ? memoryCovered(history, memory) : Infinity;
    /* a game's code is read back only for the newest game (play.js compactGames) */
    const inWindow = trimHistory(compactGames(history), historyBudget(settings), covered, historyCeiling(settings));
    const kept = applyPromptRegex(inWindow.filter((m) => !m.hidden), chatRegex(style, universe ? null : character, "prompt"), { user: userName, char: charName });
    for (const m of kept) onPart?.(m, m.content);
    const cast = universe ? [] : [character, ...linked];
    const fmt = (f, value, c) => (f && value ? fill(f.replace(/\{\{(scenario|personality)\}\}|\{0\}/gi, () => value), c?.name) : value);
    const named = (c, t) => (cast.length > 1 && t ? `[${c.name}]\n${t}` : t);
    const opt = style.st.options || {};
    /* each entry where its book puts it (lore.js lorePlace), as SillyTavern
       does: before or after the card, with the author's note, at a depth,
       or with the example dialogue */
    const wiAt = { before: [], after: [], anTop: [], anBottom: [], emTop: [], emBottom: [] };
    const wiDepth = [];
    for (const e of lore.constant.concat(lore.triggered)) {
      const text = fill(e.content.trim());
      if (!text) continue;
      const at = lorePlace(e);
      if (at.where === "depth") wiDepth.push({ depth: at.depth, role: at.role, content: text });
      else wiAt[at.where]?.push(text);
    }
    const wiText = (list) => {
      const wi = list.join("\n");
      return wi ? fmt(opt.wi_format && opt.wi_format !== "{0}" ? opt.wi_format : "", wi) || wi : "";
    };
    const examplesOf = cast.map((c) => fill(c.exampleDialogs, c.name)).filter(Boolean);
    /* The card's own instructions take the place of the preset's main and
       post-history blocks (buildStMessages). A preset without such a block,
       or one block for a cast of several, has no place for them: each goes
       with its card, or just before what closes the prompt. Switched off or
       locked is the preset's choice, and nothing is sent. */
    const homeless = (id) => {
      const b = style.st.blocks.find((x) => x.id === id);
      return useCard && (!b || (cast.length > 1 && b.on !== false && !b.locked));
    };
    const ownText = (c, t) => (cardText(t) ? fill(cardText(t), c.name) : "");
    const withSystem = homeless("main");
    /* Nova's Default names who is who; an imported preset gets the bare
       texts, as in SillyTavern */
    const headed = (h, t) => (style.presetId === DEFAULT_PRESET_ID && t.trim() ? `[${h}]\n${t}` : t);
    const sections = {
      worldInfoBefore: wiText(wiAt.before),
      worldInfoAfter: wiText(wiAt.after),
      personaDescription: headed(`About ${userName}`, persona?.description ? fill(String(persona.description)).trim() : ""),
      charDescription: universe ? baseSys : cast.map((c) => {
        const t = named(c, [fill(c.description, c.name), withSystem ? ownText(c, c.systemPrompt) : ""].filter(Boolean).join("\n\n"));
        return cast.length > 1 ? t : headed(c.name, t);
      }).filter(Boolean).join("\n\n"),
      charPersonality: headed("Personality", cast.map((c) => named(c, fmt(opt.personality_format, fill(c.personality, c.name), c))).filter(Boolean).join("\n\n")),
      scenario: headed("Scenario", cast.map((c) => named(c, fmt(opt.scenario_format, fill(c.scenario, c.name), c))).filter(Boolean).join("\n\n")),
      dialogueExamples: [...wiAt.emTop, ...examplesOf, ...wiAt.emBottom].join("\n<START>\n"),
      cardPost: homeless("jailbreak") && mode !== "impersonate" ? cast.map((c) => named(c, ownText(c, c.postHistoryInstructions))).filter(Boolean).join("\n\n") : "",
    };
    const blocks = [...style.st.blocks];
    if (sections.cardPost) blocks.splice(blocks.findIndex((b) => b.id === "chatHistory") + 1, 0, { id: "cardPost", marker: true });
    if (writesNotes(settings)) blocks.push(SCENE_NOTES);
    /* Nova's own context, as SillyTavern's extensions add theirs: the
       author's note and the card's note at their depth, notes on the scene
       just above the newest message, Nova Scope right under it */
    const inject = [...wiDepth];
    /* the author's note with the entries placed at its top and bottom */
    const anNote = [...wiAt.anTop, authorsNote?.text?.trim() ? fill(authorsNote.text) : "", ...wiAt.anBottom].filter((t) => t.trim()).join("\n");
    if (anNote) inject.push({ depth: 4, role: "system", content: anNote });
    for (const c of useCard ? cast : []) {
      const note = depthPromptOf(c?.depthPrompt);
      if (note) inject.push({ depth: note.depth, role: note.role, content: fill(note.prompt.trim(), c.name) });
    }
    const context = [];
    const cut = history.length - inWindow.length;
    let recalled = recalledContext;
    if (!recalled && settings?.ragOn && cut > 0) {
      const query = history.findLast((m) => !m.hidden)?.content || "";
      const hits = query.trim() ? recallPassages(query, history.slice(0, cut).filter((m) => !m.hidden)) : [];
      if (hits.length) recalled = hits;
    }
    if (recalled) {
      const t = Array.isArray(recalled)
        ? recalled.map((m) => (typeof m === "string" ? m : m ? `${m.speaker || (m.role === "assistant" ? charName : m.role === "user" ? userName : "Narrator")}: ${m.content}` : "")).filter(Boolean).join("\n")
        : String(recalled).trim();
      if (t) context.push(t.startsWith("[Recalled") ? t : `[Recalled Context:\n${t}]`);
    }
    if (universe && Array.isArray(world)) {
      const lines = world.slice(-3).map((e) => String(typeof e === "string" ? e : e?.text || "").trim()).filter(Boolean);
      if (lines.length) context.push(`[Elsewhere lately (off-screen; known here only once it plausibly reaches this place):\n${lines.map((t) => `- ${t}`).join("\n")}]`);
    }
    if (typeof phone === "string" && phone.trim()) context.push(phone.trim());
    if (typeof play === "string" && play.trim()) context.push(play.trim());
    if ((settings.sceneEvery > 0 || universe) && scene?.text?.trim()) {
      context.push(`(Private scene tracker, for continuity only. Stay consistent with it, but never write, repeat, update or summarise it in the reply.)\n${scene.text.trim()}\n(End of private tracker.)`);
    }
    if (context.length) inject.push({ depth: 1, role: "system", content: context.join("\n\n") });
    if (scope && mode !== "impersonate") inject.push({ depth: 0, order: 50, role: "system", content: scope });
    const out = buildStMessages({
      st: { ...style.st, blocks },
      fill,
      sections,
      history: kept.map((m) => ({
        role: m.role,
        content: m.content,
        name: m.role === "assistant" ? m.speaker || charName : m.role === "user" ? userName : undefined,
        ...(m.images?.length ? { images: m.images } : {}),
      })),
      inject,
      summary: summary ? `${STORY_SO_FAR}\n${summary}` : "",
      card: useCard && cast.length === 1 ? { system: character?.systemPrompt, post: character?.postHistoryInstructions } : {},
      mode,
      swipe,
      extra: mode && mode !== "normal" ? "" : extra,
      direction,
      group: !!universe || isEnsemble,
      names: { user: userName, char: charName, cast: cast.map((c) => c.name).filter(Boolean) },
      prefill: prefillMode(settings),
    });
    const directive = thinkDirective(activeModel(settings), thinkingOn(settings) && !writesNotes(settings));
    if (directive) out.unshift({ role: "system", content: directive });
    return out;
  }

  /* [Style] sits last of the content blocks, so it is the most recent thing
     read before the conversation, and the shape line below closes the prompt.
     Between the opening frame and that line the style now holds both ends of
     the system message instead of being buried in the middle. */
  if (style.custom && style.layout?.length) {
    /* An imported preset that places its own text around the card, persona
       and world sections (its labels sit right before what they label):
       built in its order, in place of Nova's framing and [Style]. */
    const cast = universe ? [] : [character, ...linked];
    const per = (pick) => cast.map((c) => pick(c)).filter(Boolean);
    const named = (c, t) => (cast.length > 1 ? `[${c.name}]\n${t}` : t);
    const fmt = (key, fallback, value, c) => {
      const f = style.formats?.[key];
      return f ? fill(f.replace(/\{\{(scenario|personality)\}\}|\{0\}/gi, () => value), c?.name) : fallback;
    };
    const sections = {
      worldInfoBefore: constant.map((e) => fill(e.content.trim())).join("\n\n"),
      worldInfoAfter: "",
      personaDescription: persona?.description ? fill(String(persona.description)).trim() : "",
      charDescription: universe ? baseSys : per((c) => {
        const d = fill(c.description, c.name);
        const ins = useCard && cardText(c.systemPrompt) ? `\n\n${fill(cardText(c.systemPrompt), c.name)}` : "";
        return d || ins ? named(c, `${d}${ins}`.trim()) : "";
      }).join("\n\n"),
      charPersonality: per((c) => (c.personality ? named(c, fmt("personality", fill(c.personality, c.name), fill(c.personality, c.name), c)) : "")).join("\n\n"),
      scenario: per((c) => (typeof c.scenario === "string" && c.scenario.trim() ? named(c, fmt("scenario", fill(c.scenario, c.name), fill(c.scenario, c.name), c)) : "")).join("\n\n"),
      dialogueExamples: per((c) => (c.exampleDialogs ? fill(c.exampleDialogs, c.name) : "")).join("\n\n"),
    };
    const parts = [];
    const L = style.layout;
    for (let i = 0; i < L.length; i++) {
      const it = L[i];
      if (it.marker) { if (sections[it.marker]) parts.push(sections[it.marker]); continue; }
      const text = fill(it.text);
      if (!text.trim()) continue;
      /* a one-line label with nothing under it is not sent */
      if (text.length <= 160 && !text.includes("\n")) {
        let j = i + 1;
        let any = false;
        while (j < L.length && L[j].marker) { if (sections[L[j].marker]) any = true; j++; }
        if (j > i + 1 && !any) continue;
      }
      parts.push(text);
    }
    sys = parts.join("\n\n");
    if (summary) sys += `\n\n${STORY_SO_FAR}\n${summary}`;
  } else if (style.prompt) sys += `\n\n[Style]\n${fill(style.prompt)}`;

  /* One closing line. Skipped for Bare along with [Style]: it is a style
     rule, and Bare exists to show what the model does with none. Custom
     prompts bring their own closing rules, so they get only the language. */
  const lang = languageRule(userName, universe || isEnsemble ? "A character" : charName);
  if (!style.bare && !style.custom) {
    sys += `\n\n${style.limit || ""} Stop where ${userName} would answer. ${lang}`.replace(/ +/g, " ");
  } else if (style.custom) {
    sys += `\n\n${lang}`;
  }

  /* Nemotron and Qwen switch thinking by a line in the system prompt, and it
     has to be first. It is a constant, so it does not disturb caching. */
  const directive = thinkDirective(activeModel(settings), thinkingOn(settings));
  if (directive) sys = `${directive}\n\n${sys}`;

  /* The system block is sent whole every time — it is the character, and it
     sits at the front where the provider's prefix cache can hold it. Only the
     conversation is trimmed, and never past what the memory has covered.

     Nothing that changes from turn to turn may go in it. That is why keyword
     lorebook entries are not here: splicing them in rewrote the middle of
     this string whenever a keyword matched, which invalidated the cached
     prefix and reprocessed the whole prompt on the busiest turns. */
  const covered = memoryOn ? memoryCovered(history, memory) : Infinity;
  /* a message hidden from the AI stays in the chat and is never sent */
  const inWindow = trimHistory(compactGames(history), historyBudget(settings), covered, historyCeiling(settings));
  const kept = inWindow.filter((m) => !m.hidden);
  /* In a multi-character chat the model has to know who said what, and an
     assistant turn carries no name of its own, so one spoken by anyone but
     the main character is labelled.
     System / Narrator messages are formatted cleanly as user turns so external
     APIs (which reject mid-conversation system roles) accept them reliably. */
  const asSent = (m) => {
    if (m.role === "system") return `[Narrator: ${m.content}]`;
    if (m.role === "assistant" && m.speaker && m.speaker !== charName) return `${m.speaker}: ${m.content}`;
    return m.content;
  };
  /* an imported preset's prompt-only regex, then the card's (tavern.js):
     what is sent is trimmed, what is saved and shown is not */
  const sent = applyPromptRegex(kept, chatRegex(style, universe ? null : character, "prompt"), { user: userName, char: charName });
  for (const m of sent) onPart?.(m, m.content);
  const msgs = [
    { role: "system", content: sys },
    ...sent.map((m) => {
      const item = {
        role: m.role === "system" ? "user" : m.role,
        content: asSent(m),
      };
      if (m.images && m.images.length) item.images = m.images;
      return item;
    }),
  ];

  /* An imported preset's in-chat blocks above the newest message, `depth`
     messages up. Never a system message mid-chat (see `attach` below): it
     joins the user turn just before that point, or is one of its own. */
  for (const { depth, text } of style.inject || []) {
    const body = fill(text);
    if (!body.trim()) continue;
    const at = Math.max(1, msgs.length - depth);
    const prev = msgs[at - 1];
    if (prev.role === "user") prev.content += `\n\n${body}`;
    else msgs.splice(at, 0, { role: "user", content: body });
  }

  /* The card's note (SillyTavern's depth prompt): every turn, `depth`
     messages up from the newest, in its role. A system note goes as a user
     turn, like everything mid-chat here, and an assistant one only where a
     message follows it, so it is never a prefill. */
  for (const c of useCard && !universe ? [character, ...linked] : []) {
    const note = depthPromptOf(c?.depthPrompt);
    const body = note ? fill(note.prompt.trim(), c.name) : "";
    if (!body.trim()) continue;
    const at = Math.max(1, msgs.length - note.depth);
    const role = note.role === "assistant" && at < msgs.length ? "assistant" : "user";
    const prev = msgs[at - 1];
    if (prev.role === role) prev.content += `\n\n${body}`;
    else msgs.splice(at, 0, { role, content: body });
  }

  /* In-chat Author's Note: every turn, three messages up from the newest,
     as a user turn reading [Author's note: ...] so external APIs won't
     reject a system message mid-chat. A role, depth or interval stored on
     an older note is ignored. */
  if (authorsNote?.text?.trim()) {
    const at = Math.max(1, msgs.length - 3);
    /* The Bridge takes a later system message as a note (subBridge.js), so a
       service that gets the chat as one text does not read it as your line */
    const role = endpointFor(settings).src === "nova-bridge" ? "system" : "user";
    msgs.splice(at, 0, { role, content: `[Author's note: ${fill(authorsNote.text)}]` });
  }

  if (extra) msgs.push({ role: "user", content: extra });

  /* Notes ride on the newest message, or on a message of their own when the
     newest is not yours. Several free models' chat templates reject or
     silently drop a system message that is not first, so they are never
     system messages. None of it is saved into the chat. */
  const attach = (text) => {
    const last = msgs[msgs.length - 1];
    if (last && last.role === "user") last.content += `\n\n${text}`;
    else msgs.push({ role: "user", content: text });
  };

  /* Keyword lore for this turn, shared by both modes below. */
  const keyed = unread(lore.triggered);
  const loreNote = keyed.length
    ? `[World info, relevant right now:\n${keyed.map((e) => fill(e.content.trim())).join("\n\n")}]`
    : "";

  /* Recall (rag.js): passages of older messages that share the most words with
     the newest one, from those no longer resent, so nothing is sent twice. */
  let recalledNote = "";
  let recalled = recalledContext;
  const cut = history.length - inWindow.length;
  if (!recalled && settings?.ragOn && cut > 0) {
    const query = history.findLast((m) => !m.hidden)?.content || "";
    const gone = history.slice(0, cut).filter((m) => !m.hidden);
    if (query.trim()) {
      const hits = recallPassages(query, gone);
      if (hits.length > 0) recalled = hits;
    }
  }

  if (recalled) {
    const formatted = Array.isArray(recalled)
      ? recalled
          .map((m) => {
            if (!m) return "";
            if (typeof m === "string") return m;
            const author = m.speaker || (m.role === "assistant" ? charName : m.role === "user" ? userName : "Narrator");
            return `${author}: ${m.content}`;
          })
          .filter(Boolean)
          .join("\n")
      : String(recalled).trim();

    if (formatted) {
      recalledNote = formatted.startsWith("[Recalled Context")
        ? formatted
        : `[Recalled Context:\n${formatted}]`;
    }
  }

  /* Ambient context: what has been going on out of the scene. `world` is a
     universe chat's visible world log (memory.js visibleLog), the last three
     sent; `phone` is phone.js phoneNote. Both change from turn to turn, so
     they ride at the end, never in the cached block. */
  const ambient = [];
  const elsewhere = universe && Array.isArray(world)
    ? world.slice(-3).map((e) => String(typeof e === "string" ? e : e?.text || "").trim()).filter(Boolean)
    : [];
  if (elsewhere.length) ambient.push(`[Elsewhere lately (off-screen; known here only once it plausibly reaches this place):\n${elsewhere.map((t) => `- ${t}`).join("\n")}]`);
  if (typeof phone === "string" && phone.trim()) ambient.push(phone.trim());
  if (typeof play === "string" && play.trim()) ambient.push(play.trim());

  /* ---------- writing your next message ----------

     The same prompt, so the model knows the scene and how you have been
     writing, with one instruction at the end that turns it around. */
  if (mode === "impersonate") {
    const them = universe ? "any other character or the narration" : isEnsemble ? listNames([character, ...linked].map((c) => c.name)) : charName;
    if (loreNote) attach(loreNote);
    if (recalledNote) attach(recalledNote);
    for (const note of ambient) attach(note);
    if (style.modes?.impersonate) attach(fill(style.modes.impersonate));
    attach(
      `[For this one message, write ${userName}'s next turn instead. Write only what ${userName} says and does, as ${userName}, the way ${userName} has been writing so far: similar length, tone and markup. ` +
      `Nothing for ${them}, and no name label. Write in the language ${userName} writes in.` +
      (direction?.trim() ? ` Build it from this idea: ${direction.trim()}` : "") + "]"
    );
    return msgs;
  }

  const tail = [];
  if (loreNote) tail.push(loreNote);
  if (recalledNote) tail.push(recalledNote);
  /* the world's off-screen log and the phone, just before the tracker */
  tail.push(...ambient);

  /* Where the scene stands (the tracker), kept current by memory.js. Not
     wrapped in a bracket of its own: it is made of brackets. Some models
     (Gemma) copy whatever block sits at the end of the last message into
     their reply, so it is fenced off and marked as private, and the reply
     is scrubbed of it anyway by stripTracker in text.js. A universe always
     keeps its world tracker (replyJob.js runNotes). */
  if ((settings.sceneEvery > 0 || universe) && scene?.text?.trim()) {
    tail.push(
      "(Private scene tracker, for continuity only. Stay consistent with it, but never write, repeat, update or summarise it in the reply.)\n" +
      `${scene.text.trim()}\n(End of private tracker.)`
    );
  }

  /* The card's post-history instructions; a linked card's, under its
     own name. */
  if (useCard && !universe) {
    const after = cardText(character?.postHistoryInstructions);
    if (after) tail.push(`[${fill(after)}]`);
    for (const c of linked) {
      const theirs = cardText(c.postHistoryInstructions);
      if (theirs) tail.push(`[${c.name}: ${fill(theirs, c.name)}]`);
    }
  }

  /* A model preset's post-history block, where its page puts it. */
  if (style.post) tail.push(fill(style.post));
  /* and what it says only for Continue */
  if (mode === "continue" && style.modes?.continue) tail.push(fill(style.modes.continue));

  /* Nova Scope: the rest of the cast and how the scene plays (scope.js).
     At the end with the tracker, so the cached system block never changes
     when someone joins. */
  if (scope) tail.push(scope);

  /* ---------- the style, again, at the point of writing ----------

     The system prompt is read once, at the top, and everything after it is
     conversation — including every earlier reply, which a model copies far
     more readily than it follows an instruction. So after a few turns the
     shape of the previous replies (and of the card's greeting) outweighs
     [Style], and switching style mid-chat changes nothing, not even on the
     first reply after the switch.

     One line on the newest message fixes that: it is the last thing read
     before writing, it names the style, and it says outright to ignore the
     shape of earlier replies. The previous turn's message carried it and this
     turn's copy of that message does not, so the cached prefix ends one
     exchange earlier than it otherwise would — the system block and all older
     history still hit. Bare sends none. */
  if (style.reminder) {
    let line = `[Reply style: ${fill(style.reminder)} Follow this even where earlier replies were written differently. Write in ${userName}'s language.]`;
    /* Read from what was actually sent, so a habit in a message that has
       been trimmed out of the window is not reported. */
    const habits = repetitionNotes(kept);
    if (habits.length) line += `\n[Keep it fresh: ${habits.join(" ")}]`;
    tail.push(line);
  }

  if (tail.length) attach(tail.join("\n"));
  return msgs;
}
