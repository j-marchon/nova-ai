/* ---------- Nova's own reply prompt: "Default" ----------

   Short on purpose (about 1,400 tokens with every block on): small local
   models follow a few plain rules and ignore or parrot a long list. The rules
   are in Nova's own words, after the natural-roleplay skill and what the
   SillyTavern community found works on Gemma (Voyage, Geechan, Moonlight).
   The look and the scripts are Nova's own. It is an ordinary preset (blocks with switches,
   regex scripts), so it is listed, toggled and edited
   like an imported one; an edited copy is saved under the same id and
   replaces this one (customStyleList), and removing that copy restores it. */

export const DEFAULT_PRESET_ID = "nova-default";

const MAIN = `[ROLEPLAY]
You write {{char}} and everyone else in an ongoing story. {{user}} belongs to the player alone.
- {{user}}: never write their words, actions, thoughts or choices, and never decide how something feels to them. Their inner narration is for you only; nobody in the story can react to it.
- Knowledge: each character knows only what they have seen, heard, been told or could work out. They can guess wrong, and secrets stay secret until someone finds them out.
- Side characters (not {{char}} or {{user}}): wrap only their quoted speech in <side name="Their name">, every time they speak, e.g. <side name="Megan">"You're late,"</side> Megan said. The app gives each name its own colour.
- Answer OOC out of character.`;

const WORLD = `[LIVING WORLD]
- Everyone wants something of their own right now and acts to get it, whether or not it suits {{user}}. They can refuse, lie, bargain, lose their temper, walk off or change their mind for a reason.
- What happens leaves a mark. Injuries, promises, debts, lies and kindnesses carry over, and people treat {{user}} by what {{user}} has done to them. Trust and attraction are earned in small steps.
- People who are not in the scene carry on with their own plans and may turn up, call or be heard about.
- Every reply adds something new: a decision, a fact, a complication, a move. It grows out of what is already in play. When the scene stalls, a character or the world acts first.
- Success is not guaranteed, for {{user}} or anyone. Danger is real, and so is luck.
- Keep track of the room: who is where, what they hold and wear, what time it is. New people get ordinary names that fit the place.`;

const DIALOGUE = `[DIALOGUE]
- People speak to get, hide, protect or hurt something, and rarely say which. They trail off, interrupt, dodge, answer a different question. Speeches are rare.
- Every voice has its own rhythm, vocabulary and blind spots, taken from who they are. Drink, pain, anger and a full mouth change how they talk.
- Answer what was said without repeating it back. Not "Tired? You think I'm tired?" but "I've been up since four."
- Nobody explains their own feelings like a therapist. Not "I push people away because I'm scared" but "You should go. Bus stops at ten."
- One question at a time. Names are rare. After something heavy, the next beat is a look, a silence or a change of subject.`;

const STYLE = `[PROSE]
- Match the scene's tone: light scenes stay light, tense ones run short and hard, quiet ones may stay quiet.
- Plain, concrete words. Say what a thing is and what a body does; pick one telling detail over three pretty ones. Leave the meaning for the reader to find.
- Vary how replies open, move and close. Adults are "woman" or "man". Use commas or full stops where an em-dash would go.
- Length follows the moment: about 120 to 300 words, 200 to 400 with several characters, short for a quick exchange. Start with what happens next.
- Characters answer each other too. Stop when {{user}} is spoken to or would act, with something to respond to.`;

const HOVER = `[HOVER TAGS]
Hidden layers the reader taps. Use zero to three a reply, only where a character hides, flinches or hints and the tag reveals something the line does not. Never for {{user}}.
- <retract>words</retract> = said, then swallowed: "<retract>I missed you.</retract> You're late."
- <subtext thought="private thought">line or action</subtext> = <subtext thought="If she opens that drawer, it's over.">"Everything's fine."</subtext>
- <tell note="involuntary giveaway">short action</tell> = He <tell note="Knuckles white">smoothed his coat</tell>.
- <lore entry="short background">Proper noun</lore> = the <lore entry="Flooded marsh, abandoned.">Sallow Reach</lore>
- <translate meaning="English">foreign words</translate>
Attributes use double quotes and hold none inside. Never nest one tag in another; place them side by side. <side> may sit inside them.`;

const FORMAT = `[FORMAT: every reply]
- Narration and actions go in *asterisks*. Spoken words go in "double quotes", never in asterisks.
- A line of dialogue stays with its action beat; a new speaker or a new beat starts a new paragraph. Never a blank line after every sentence.
- Private thoughts go in hover tags, not in plain narration.`;

const PROPS_GUIDE = `[PROPS]
When something readable is the focus (text thread, note, letter, receipt, post, sign), render it as HTML between <!-- HTML_START --> and <!-- HTML_END --> instead of quoting it. Compact, one unique class, inline CSS and svg only, no JS, images or URLs, readable on a phone, styled like the object. Rare: skip passing mentions. Example: <!-- HTML_START --><div class="note-4f2" style="max-width:100%;padding:10px 14px;background:#f4ecd8;color:#2b2118;border-radius:4px;transform:rotate(-1deg);font-family:cursive">Meet me at the pier. Come alone.</div><!-- HTML_END -->`;

/* last, where a small model still listens: only the rules it breaks most */
const POST = `[Continue the scene as {{char}} and anyone else present, never as {{user}}. They know only what they saw or heard, not what {{user}} thought. Stay true to who they are and what already happened, add something new, and stop where {{user}} would answer. *Actions*, "speech".]`;

/* "Write my reply": SillyTavern's own line leaves a small model writing the other characters too */
const AS_USER = `[For this one message, write {{user}}'s next turn instead of a reply: only what {{user}} does and says next, as {{user}}, about as long as {{user}}'s earlier messages and in the same format. Stop before anyone else speaks, moves or reacts. No tags and no name label.]`;

const marker = (id, name) => ({ id, name, on: true, marker: true });
const block = (id, name, content, role = "system", extra = {}) => ({ id, name, on: true, content, role, ...extra });

const BLOCKS = [
  block("rules", "Roleplay rules", MAIN),
  block("world", "Living world", WORLD),
  block("dialogue", "Dialogue", DIALOGUE),
  block("prose", "Prose", STYLE),
  block("format", "Format", FORMAT),
  block("hover", "Hover tags", HOVER),
  block("props", "Props", PROPS_GUIDE),
  marker("worldInfoBefore", "World Info (before)"),
  marker("personaDescription", "Persona Description"),
  marker("charDescription", "Char Description"),
  marker("charPersonality", "Char Personality"),
  marker("scenario", "Scenario"),
  marker("dialogueExamples", "Chat Examples"),
  marker("worldInfoAfter", "World Info (after)"),
  marker("chatHistory", "Chat History"),
  /* about the characters' replies, so not sent when writing as {{user}} */
  block("post", "Reminder", POST, "user", { triggers: ["normal", "swipe", "continue"] }),
];

/* ---- the scripts: how each tag looks in a bubble ----

   Nova's own look, in colour even on the monochrome skin: each voice has a
   hue (the lead's honey, a side character's pick from VOICE_HUES), each
   hover tag a hue of its kind. Every hue is mixed with the ink, so it reads
   lighter on dark and darker on light. A card opens on hover, focus or tap,
   under the line it belongs to, inside the bubble. The CSS rides once at the
   top of a bubble that uses it. */
export const VOICE_HUES = { rose: "oklch(.72 .15 5)", coral: "oklch(.74 .15 40)", lime: "oklch(.8 .16 125)", jade: "oklch(.75 .14 160)", teal: "oklch(.77 .11 195)", sky: "oklch(.74 .12 240)", iris: "oklch(.72 .14 285)", orchid: "oklch(.74 .15 330)" };
const KINDS = { thought: "oklch(.72 .16 300)", tell: "oklch(.75 .16 50)", lore: "oklch(.76 .16 150)", translation: "oklch(.76 .12 235)" };
const ink = (c, n = 72) => `color-mix(in oklab,${c} ${n}%,var(--nv-ink))`;

const CSS = [
  `.nv-say{color:${ink("oklch(.83 .12 80)")}}`,
  `.nv-v{--h:${VOICE_HUES.sky};color:${ink("var(--h)")}}`,
  ".nv-v .nv-say{color:inherit}",
  /* an action dims its colour, not its opacity (Nova's own <em>), so a card opened inside it stays solid */
  ".nv-act{color:color-mix(in oklab,var(--nv-ink) 72%,var(--nv-bg))}",
  /* a named voice: its colour comes from its name (first, second and last letters), one of seven hues with the lead's honey midway between two, light or deep, so a name is always the same colour */
  ...[..."abcdefghijklmnopqrstuvwxyz"].map((c, i) => `[data-f=${c} i]{--f:${i}}[data-s=${c} i]{--s:${i}}[data-l=${c} i]{--l:${i}}`),
  ".nv-v:not([data-f='']){--h:oklch(calc(.68 + mod(var(--f,0) + var(--l,0), 2) * .13) .15 calc(106deg + mod(var(--f,0) + 3 * var(--s,0) + 5 * var(--l,0), 7) * 360deg / 7))}",
  /* an older <side hue> keeps the hue it was given */
  ...Object.entries(VOICE_HUES).map(([k, c]) => `.nv-v.nv-v-${k}{--h:${c}}`),
  ...Object.entries(KINDS).map(([k, c]) => `.nv-k-${k}{--k:${c}}`),
  ".nv-tag{cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent}",
  /* no underline: a small icon of the tag's kind, in its colour, after the words says there is more to read */
  ".nv-ico{display:inline-block;width:.9em;height:.9em;margin-left:.22em;vertical-align:-.1em;color:var(--k)}",
  /* open, the words light up in the kind's colour (the shadow widens it without moving the text) */
  ".nv-trig{border-radius:4px;-webkit-box-decoration-break:clone;box-decoration-break:clone;transition:background-color .2s,box-shadow .2s}",
  ".nv-tag:is(:hover,:focus,:focus-within)>.nv-trig{background:color-mix(in oklab,var(--k) 24%,transparent);box-shadow:0 0 0 2px color-mix(in oklab,var(--k) 24%,transparent)}",
  /* the tag itself is not positioned: the card hangs from the bubble, so it never runs off the side */
  ".nv-card{display:none;position:absolute;left:0;z-index:9;box-sizing:border-box;width:max-content;max-width:min(22rem,100%);margin-top:.3em;padding:9px 13px 11px;border:1px solid color-mix(in oklab,var(--k) 40%,transparent);border-radius:14px;background:linear-gradient(color-mix(in oklab,var(--k) 13%,transparent),transparent 75%),var(--nv-pane-base,var(--nv-surface));color:var(--nv-ink);font-size:13px;line-height:1.5;font-style:normal;font-weight:400;text-align:left;white-space:normal;overflow-wrap:anywhere;box-shadow:0 16px 40px rgba(0,0,0,.45)}",
  ".nv-tag:is(:hover,:focus,:focus-within)>.nv-card{display:block;animation:nv-rise .2s ease-out}",
  "@keyframes nv-rise{from{opacity:0;transform:translateY(4px)}}",
  /* where anchors work: above the tagged words, centred on them and kept inside the bubble (else it falls back to under the line) */
  "@supports (anchor-name:--a){.nv-tag{anchor-scope:--nv-tag}.nv-tag:is(:hover,:focus,:focus-within){anchor-name:--nv-tag}.nv-card{position-anchor:--nv-tag;top:auto;bottom:anchor(top);right:0;justify-self:anchor-center;margin:0 0 .4em}}",
  ".nv-lab{display:flex;align-items:center;gap:6px;margin-bottom:3px;font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--k)}",
  ".nv-lab>.nv-ico{margin:0;width:12px;height:12px;vertical-align:0}",
  ".nv-k-thought .nv-txt{font-style:italic}",
  "@media (prefers-reduced-motion:reduce){.nv-tag>.nv-card{animation:none}.nv-trig{transition:none}}",
].join("");

/* <tag attr="text">body</tag>, the text in double or single quotes, which may hold quotes of its own: it ends at the quote before > or the next attribute */
const ATTR = (tag, attr) => `/<${tag}\\b[^>]*?\\b${attr}\\s*=\\s*(["'])([\\s\\S]*?)\\1(?=\\s*\\/?>|\\s+[\\w-]+\\s*=)[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>/gi`;
/* lucide-style strokes; single-quoted so the dialogue colour never reads them as speech */
const ICONS = {
  thought: "<path d='M7.9 20A9 9 0 1 0 4 16.1L2 22Z'/><path d='M8 12h.01M12 12h.01M16 12h.01'/>",
  tell: "<path d='M22 12h-4l-3 9L9 3l-3 9H2'/>",
  lore: "<path d='M12 7v14'/><path d='M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'/>",
  translation: "<path d='m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6'/>",
};
const icon = (kind) => `<svg class='nv-ico' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>${ICONS[kind]}</svg>`;
const hover = (kind, label) => `<span tabindex="0" class="nv-tag nv-k-${kind}"><span class="nv-trig">$3${icon(kind)}</span><span class="nv-card"><span class="nv-lab">${icon(kind)}${label}</span><span class="nv-txt">$2</span></span></span>`;
const script = (name, find, replace) => ({ name, find, sub: 0, replace, trim: [], roles: ["assistant"], minDepth: null, maxDepth: null });

/* in this order: tags first, then *actions* across them, then the quotes, then the look */
const DISPLAY = [
  script("00 Tags: repair split quotes", `/<(retract|swallow|subtext|tell|lore|translate)\\b([^>]*)>(\\s*)"([^"<\\n]*)<\\/\\1\\s*>(?=[^"<\\n]*")/gi`, `$3"<$1$2>$4</$1>`),
  script("01 Tags: retract", `/<(?:retract|swallow)\\s*>([\\s\\S]*?)<\\/(?:retract|swallow)\\s*>/gi`, "$1"),
  script("02 Tags: thought", ATTR("subtext", "(?:thought|text|note)"), hover("thought", "Unspoken thought")),
  script("03 Tags: tell", ATTR("tell", "(?:note|tell)"), hover("tell", "Tell")),
  script("04 Tags: lore", ATTR("lore", "(?:entry|note)"), hover("lore", "Lore")),
  script("05 Tags: translation", ATTR("translate", "(?:meaning|translation)"), hover("translation", "Translation")),
  /* a quote the model left untagged goes to the person who says it (storyVoice.js) */
  { ...script("06 Voices: untagged speech", "", ""), voices: true },
  /* the lead tagged as a side character speaks in the lead's own colour */
  { ...script("06 Side characters: the lead", `/<side\\b[^>]*?\\bname\\s*=\\s*["']{{char}}["'][^>]*>([\\s\\S]*?)<\\/side\\s*>/gi`, "$1"), sub: 2 },
  /* single-quoted, so an empty letter ('') is never read as speech by the dialogue colour */
  script("06 Side characters", `/<side\\b(?=(?:[^>]*?\\bname\\s*=\\s*["']([^"'])([^"'])?[^"']*?([^"'])?["'])?)(?=(?:[^>]*?\\b(?:hue|colou?r)\\s*=\\s*["']?([a-z]+))?)[^>]*>([\\s\\S]*?)<\\/side\\s*>/gi`, `<span class='nv-v nv-v-$4' data-f='$1' data-s='$2' data-l='$3'>$5</span>`),
  /* an action holding a hover tag is out of reach of Nova's own *italics*, which stop at tags */
  script("07 Actions", `/(?<![*\\w])\\*(?![\\s*])((?:[^*\\n]|\\n(?!\\n))+?)(?<![\\s*])\\*(?![*\\w])/g`, `<em class="nv-act">$1</em>`),
  script("Dialogue colour",`/(?<![=\\w])(["“])((?:[^"“”<>\\n]|<[^>]*>){1,500}?)(["”])/g`, `<span class="nv-say">$1$2$3</span>`),
  script("08 Look", `/^(?=[\\s\\S]*class=["']nv-)/`, `<style>${CSS}</style>`),
];

/* Settings → Look, One colour per character: the same voices on any other
   prompt, in place of the colours its model picks line by line. Runs after the
   prompt's own scripts, on the story text only (tavern.js outsidePanels). A
   colour tag goes when it opens on a quote or right inside one; the rest stay. */
export const VOICE_COLOURS = {
  ...script("One colour per character", "", ""),
  outside: [
    script("The model's colours", `/<(font|span)\\b(?=[^>]*(?<![-\\w])color\\s*[=:])[^>]*>(?:(?<=["“]<[^>]*>)|(?=[\\s*_]*["“]))((?:(?!<\\/?\\1\\b)[\\s\\S])*)(?:<\\/\\1\\s*>|$)/gi`, "$2"),
    ...DISPLAY.filter((r) => /^(?:06|Dialogue|08)/.test(r.name)),
  ],
};

/* sent to the model: an older prop keeps its words (a text's "at my place" still counts) and loses its HTML, which is what costs the tokens */
const PROPS = [
  script("Props: shrink old ones", `/\\s*(?:<style\\b[\\s\\S]*?<\\/style\\s*>|<(?!!--)[^>]*>)\\s*(?=(?:(?!<!--\\s*HTML_START)[\\s\\S])*?<!--\\s*HTML_END\\s*-->)/gi`, " "),
  script("Props: mark old ones", `/<!--\\s*HTML_START\\s*-->\\s*([\\s\\S]*?)\\s*<!--\\s*HTML_END\\s*-->/gi`, "[prop: $1]"),
].map((r) => ({ ...r, minDepth: 2 }));

export const DEFAULT_PRESET = {
  id: DEFAULT_PRESET_ID,
  name: "Default",
  builtin: true,
  text: "",
  temperature: 1,
  maxTokens: 1500,
  display: DISPLAY,
  regex: PROPS,
  st: { blocks: BLOCKS, options: { names_behavior: 0, impersonation_prompt: AS_USER } },
};
