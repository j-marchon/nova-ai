/* ---------- Nova's own reply prompt: "Default" ----------

   A small version of the Shiro-Mixtape preset (see the natural-roleplay
   skill): its roleplay rules and hover tags, without the trackers, in about
   a thousand tokens. The prompt is distilled from it; the look and the
   scripts are Nova's own. It is an ordinary preset (blocks with switches,
   regex scripts), so it is listed, toggled and edited
   like an imported one; an edited copy is saved under the same id and
   replaces this one (customStyleList), and removing that copy restores it. */

export const DEFAULT_PRESET_ID = "nova-default";

const MAIN = `[ROLEPLAY]
- {{user}} is the player's persona. Never write {{user}}'s words, thoughts or choices. Their inner narration is for you only: characters know just what {{user}} says, does or shows.
- You play {{char}} and every other character. They decide and act on their own, can refuse, err, disagree and call {{user}} out. They know only what they saw, heard or can infer.
- Side characters (not {{char}} or {{user}}): wrap only their quoted speech in <side name="Their name">, every time they speak, e.g. <side name="Megan">"You're late,"</side> Megan said. The app gives each name its own colour.
- Prose: specific, grounded, strong verbs, varied sentences. No melodrama, cliches or em-dashes. Adults are "woman" or "man", never "girl" or "boy".
- Length follows the moment: about 120 to 300 words, 200 to 400 with several characters, short for a simple exchange. End at the hand-off where {{user}} would reply. No padding or recap. Answer OOC out of character.`;

const DIALOGUE = `[DIALOGUE]
- People talk in fragments: they trail off, interrupt, dodge, answer a different question. Short lines; speeches are rare.
- Every voice is distinct in rhythm, slang and what it notices. Nobody echoes the line before or sounds like the narrator.
- Feelings come sideways: a hint, a joke, a silence. Names are rare. One question at a time.
- Gestures carry the pauses, not "she said softly".
- Keep each speaker's lines in their own paragraph.
- Let a line land: after something heavy, the next beat is a look, a silence or a change of subject, not an explanation.`;

const HOVER = `[HOVER TAGS]
Hidden layers the reader hovers or taps. Every reply carries at least one, usually two or three, wherever a character hides, flinches, hints or reaches for a word. This is where inner thoughts live: show what a character feels under what they say by putting it in a tag, not in narration. Never for {{user}}.
- <retract>words</retract> = said, then swallowed: "<retract>I missed you.</retract> You're late."
- <subtext thought="private thought">line or action</subtext> = <subtext thought="If she opens that drawer, it's over.">"Everything's fine."</subtext>
- <tell note="involuntary giveaway">short action</tell> = He <tell note="Knuckles white">smoothed his coat</tell>.
- <lore entry="short background">Proper noun</lore> = the <lore entry="Flooded marsh, abandoned.">Sallow Reach</lore>
- <translate meaning="English">foreign words</translate>
Attributes use double quotes and hold none inside. Never nest one tag in another; place them side by side. <side> may sit inside them.`;

const FORMAT = `[FORMAT: every reply]
- Narration and actions go in *asterisks*. Spoken words go in "double quotes", never in asterisks.
- Paragraphs follow beats: a line of dialogue stays with its action beat; a new speaker or a new beat starts a new paragraph. Never a blank line after every sentence.
- A character's inner life lives in hover tags, not in plain narration.`;

const PROPS_GUIDE = `[PROPS]
When something readable is the focus (text thread, note, letter, receipt, post, sign), render it as HTML between <!-- HTML_START --> and <!-- HTML_END --> instead of quoting it. Compact, one unique class, inline CSS and svg only, no JS, images or URLs, readable on a phone, styled like the object. Rare: skip passing mentions. Example: <!-- HTML_START --><div class="note-4f2" style="max-width:100%;padding:10px 14px;background:#f4ecd8;color:#2b2118;border-radius:4px;transform:rotate(-1deg);font-family:cursive">Meet me at the pier. Come alone.</div><!-- HTML_END -->`;

const POST = `- Check before finishing: does anyone react to something {{user}} only thought? Remove it. Do not hand off while another present character would still react.`;

const marker = (id, name) => ({ id, name, on: true, marker: true });
const block = (id, name, content, role = "system", extra = {}) => ({ id, name, on: true, content, role, ...extra });

const BLOCKS = [
  block("rules", "Roleplay rules", MAIN),
  block("dialogue", "Dialogue", DIALOGUE),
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
  block("post", "Reminder", POST, "user"),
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

/* a capitalised name (its first, second and last letters captured, as the tagged voices do) that is not the lead, the user or a word that starts a sentence */
const NAME = "(?!(?:{{char}}|{{user}}|She|He|They|It|Its|The|A|An|I|You|We|Her|His|Their|Then|But|And|As|When|After|Before|Now|Just|Not|No|Yes|This|That|There|What|Who|Why|How|If|So|For|With|Without|In|On|At|To|Maybe|Perhaps|Still|Only|Even)(?![a-z]))([A-Z])([a-z])?[a-z]*?([a-z])?(?![a-z])";

/* the *action* the name may open (07 has made it an <em> by then) */
const EM = "(?:<em\\b[^>]*>)?";

/* in this order: tags first, then *actions* across them, then the quotes, then the look */
const DISPLAY = [
  script("00 Tags: repair split quotes", `/<(retract|swallow|subtext|tell|lore|translate)\\b([^>]*)>(\\s*)"([^"<\\n]*)<\\/\\1\\s*>(?=[^"<\\n]*")/gi`, `$3"<$1$2>$4</$1>`),
  script("01 Tags: retract", `/<(?:retract|swallow)\\s*>([\\s\\S]*?)<\\/(?:retract|swallow)\\s*>/gi`, "$1"),
  script("02 Tags: thought", ATTR("subtext", "(?:thought|text|note)"), hover("thought", "Unspoken thought")),
  script("03 Tags: tell", ATTR("tell", "(?:note|tell)"), hover("tell", "Tell")),
  script("04 Tags: lore", ATTR("lore", "(?:entry|note)"), hover("lore", "Lore")),
  script("05 Tags: translation", ATTR("translate", "(?:meaning|translation)"), hover("translation", "Translation")),
  /* the lead tagged as a side character speaks in the lead's own colour */
  { ...script("06 Side characters: the lead", `/<side\\b[^>]*?\\bname\\s*=\\s*["']{{char}}["'][^>]*>([\\s\\S]*?)<\\/side\\s*>/gi`, "$1"), sub: 2 },
  /* single-quoted, so an empty letter ('') is never read as speech by the dialogue colour */
  script("06 Side characters", `/<side\\b(?=(?:[^>]*?\\bname\\s*=\\s*["']([^"'])([^"'])?[^"']*?([^"'])?["'])?)(?=(?:[^>]*?\\b(?:hue|colou?r)\\s*=\\s*["']?([a-z]+))?)[^>]*>([\\s\\S]*?)<\\/side\\s*>/gi`, `<span class='nv-v nv-v-$4' data-f='$1' data-s='$2' data-l='$3'>$5</span>`),
  /* an action holding a hover tag is out of reach of Nova's own *italics*, which stop at tags */
  script("07 Actions", `/(?<![*\\w])\\*(?![\\s*])((?:[^*\\n]|\\n(?!\\n))+?)(?<![\\s*])\\*(?![*\\w])/g`, `<em class="nv-act">$1</em>`),
  /* untagged speech (a greeting, a model that forgot <side>): a quote followed by "Name said", where the name is not the lead, the user or a pronoun, takes that name's colour; a second quote after the same name in the paragraph too */
  { ...script("07b Untagged voices: two quotes", `/(?<![=\\w])(["“])((?:[^"“”<>\\n]|<[^>]*>){1,500}?)(["”])([ \\t]+${EM}${NAME}(?:[^"“”<>\\n]|<[^>]*>)*?[ \\t]*)(["“])((?:[^"“”<>\\n]|<[^>]*>){1,500}?)(["”])(?![ \\t]+${EM}${NAME}[ \\t]+[a-z])/g`, `<span class='nv-v' data-f='$5' data-s='$6' data-l='$7'>$1$2$3</span>$4<span class='nv-v' data-f='$5' data-s='$6' data-l='$7'>$8$9$10</span>`), sub: 2 },
  { ...script("07c Untagged voices", `/(?<![=\\w])(["“])((?:[^"“”<>\\n]|<[^>]*>){1,500}?)(["”])(?=[ \\t]+${EM}${NAME}[ \\t]+[a-z])/g`, `<span class='nv-v' data-f='$4' data-s='$5' data-l='$6'>$1$2$3</span>`), sub: 2 },
  script("Dialogue colour",`/(?<![=\\w])(["“])((?:[^"“”<>\\n]|<[^>]*>){1,500}?)(["”])/g`, `<span class="nv-say">$1$2$3</span>`),
  script("08 Look", `/^(?=[\\s\\S]*class=["']nv-)/`, `<style>${CSS}</style>`),
];

/* sent to the model: an older prop stays in the history as a one-line marker, so it stops costing tokens */
const PROPS = { ...script("Props: shrink old ones", `/<!--\\s*HTML_START\\s*-->[\\s\\S]*?<!--\\s*HTML_END\\s*-->/gi`, "[prop shown here]"), minDepth: 2 };

export const DEFAULT_PRESET = {
  id: DEFAULT_PRESET_ID,
  name: "Default",
  builtin: true,
  text: "",
  temperature: 1,
  maxTokens: 1500,
  display: DISPLAY,
  regex: [PROPS],
  st: { blocks: BLOCKS, options: { names_behavior: 0 } },
};
