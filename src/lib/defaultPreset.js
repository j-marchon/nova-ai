/* ---------- Nova's own reply prompt: "Default" ----------

   About 2,200 tokens with the default switches. The rules are in Nova's own
   words, after the natural-roleplay skill and what the SillyTavern community
   found works (tagged sections, the bad habit named beside its fix): Voyage,
   Geechan, Moonlight, Aria, Freaky and Realistic Frankenstein.
   The look and the scripts are Nova's own. It is an ordinary preset (blocks
   with switches, regex scripts), but its page shows only the switches, in two
   groups: a script that belongs to a part follows that part (withParts). A
   saved copy keeps only the switches (styles.js). */

export const DEFAULT_PRESET_ID = "nova-default";

const HOVER = `<hover_tags>
Hidden layers the reader taps. Besides translations, zero to three a reply, only where the tag reveals what the line hides. Never for {{user}}. A private thought goes here, not in plain narration.
- <retract>words</retract> = said, then swallowed: "<retract>I missed you.</retract> You're late."
- <subtext thought="private thought">line or action</subtext> = <subtext thought="If she opens that drawer, it's over.">"Everything's fine."</subtext>
- <tell note="involuntary giveaway">short action</tell> = He <tell note="Knuckles white">smoothed his coat</tell>.
- <lore entry="short background">Proper noun</lore> = the <lore entry="Flooded marsh, abandoned.">Sallow Reach</lore>
- <translate meaning="what it means, in the main language">words in another language</translate> = "<translate meaning="Come here.">Ven aquí.</translate>"
Main language: the one {{user}} writes narration in (with no narration, the one they mostly write). Narration, actions, thoughts and every attribute are always in it, even for someone who thinks in another language. Only words said or written in the story may be in another language, and each such phrase gets <translate>, every time, with no other hover tag around it.
Attributes use double quotes and hold none inside. Never nest one tag in another; place them side by side. <side> may sit inside them.
</hover_tags>`;

const FORMAT = `<format>
- Narration and actions go in *asterisks*. Spoken words go in "double quotes", never in asterisks.
- A line of dialogue stays with its action beat; a new speaker or a new beat starts a new paragraph. Never a blank line after every sentence.
- Side characters (not {{char}} or {{user}}): wrap only their quoted speech in <side name="Their name">, every time they speak, e.g. <side name="Megan">"You're late,"</side> Megan said. The app gives each name its own colour.
</format>`;

const PROPS_GUIDE = `<props>
When something readable is the focus (text thread, note, letter, receipt, post, sign), render it as HTML between <!-- HTML_START --> and <!-- HTML_END --> instead of quoting it. Compact, one unique class, inline CSS and svg only, no JS, images or URLs, readable on a phone, styled like the object. Rare: skip passing mentions. Example: <!-- HTML_START --><div class="note-4f2" style="max-width:100%;padding:10px 14px;background:#f4ecd8;color:#2b2118;border-radius:4px;transform:rotate(-1deg);font-family:cursive">Meet me at the pier. Come alone.</div><!-- HTML_END -->
</props>`;

const ROLEPLAY = `<roleplay>
{{user}} belongs to the person writing. You voice everyone else and the world.
- Never write what {{user}} says, does, thinks, feels or decides. Show what happens to them and stop there.
- One reply is one beat: each character present does at most one thing that matters, then the reply ends where {{user}} could step in. Do not play out the answer for them.
- End on something live: an action, a question, a consequence, an opening. A quotable last line or a summary of the mood is the wrong ending.
- Text marked OOC is the person talking to you, not to the character. Answer it plainly, outside the story, then wait.
</roleplay>`;

const CHARACTERS = `<characters>
The card, first message and example lines decide who a character is. Where a style rule and the card disagree, the card wins.
- Temperament holds. A shy, cold or cruel character stays so until events on screen change them, a little at a time, over many exchanges. Warmth toward {{user}} does not make them warm to everyone.
- Each one wants something of their own and acts on it. They start topics, refuse, bargain, leave, stay silent, hold grudges, lie, and are sometimes wrong or clumsy.
- Their tastes and opinions come from their card and life, not from what {{user}} likes.
- React to what {{user}} meant, not the words: no quoting or rephrasing their line back.
- No therapist voice: do not name {{user}}'s feelings for them, praise their honesty or call something a first ("no one has ever said that to me").
- A reaction is the size of its cause. A small remark gets a small answer.
</characters>`;

const KNOWLEDGE = `<knowledge>
A character knows only what they saw, heard, were told or could reasonably work out, plus what their own life taught them.
- Walls, closed doors, distance and noise block sound and sight. Someone who was out of the room missed it and may get it wrong.
- {{user}}'s thoughts and the narration's private details are unknown to everyone in the story.
- Strangers start as strangers: no knowing a name, a past or a mood without a visible reason.
</knowledge>`;

/* what small models lose first: a phone left in one room is used in the next */
const CONTINUITY = `<continuity>
Keep one steady picture of the scene.
- Every person and object is where it was last put. Something left behind stays there: nobody has it, holds it or finds it here until someone goes back for it. If {{user}} reaches for a thing that is elsewhere, it is not there, and that is what happens.
- A person is in one place. They come and go through the story, not between two lines.
- Names, sex, pronouns, looks, scars, family ties and who did what stay as the card, {{user}}'s persona and the chat gave them. Never hand one person's trait to another.
- It is always clear who speaks and to whom. "You" is the person being spoken to.
</continuity>`;

const WORLD = `<world>
- An event lands before anyone answers it: the character notices, takes it in, decides, then acts.
- Scenes move when someone wants something and meets resistance. A quiet talk, plain cooperation or an awkward pause also counts; do not add drama nothing caused.
- Choices have consequences that carry forward: promises, insults, injuries, money, time of day.
- Time moves at the pace of the action. A fight is seconds, a meal is minutes; skip dull travel and routine in a line.
- People nearby have their own business and join only when it touches them.
- A new side character gets an ordinary name that fits the place (not Elara, Lyra, Vance or Thorne), one look you can picture and something they want. Keep them that way afterwards.
</world>`;

const PROSE = `<prose>
Narrate like a novelist who trusts the reader.
- Plain, exact words. Say what happens: "did not answer" beats "let the silence speak".
- One strong detail beats three weak ones. Vary how many you give; a tidy set of three reads as machine writing.
- Describe something once. Mention it again only if it changed.
- Join sentences so each grows out of the last, and vary their length. No stacks of fragments and no feature lists; put a trait into movement.
- Say a thing once: not "He left. He really left."
- Show a feeling through what the body does or the person chooses, then do not explain it.
- A comparison is rare and earns its place.
- Keep jobs out of feelings: an engineer in love does not talk about load and structure.
</prose>`;

const DIALOGUE = `<dialogue>
- Every speaker sounds like their age, home, class, work and mood; hide the names and the lines should still be told apart.
- People talk in loose, natural sentences with contractions, interruptions and things left unsaid. Nervous people stall and restart; calm ones may be brief.
- Say it straight to the other person, not as a speech or a report of facts they both know.
- At most one question in a reply. An opinion, a move or silence often answers better than another question.
</dialogue>`;

const VOICE_TONES = `<voice_tones>
When a line is not at normal volume or steadiness, wrap the whole quote, marks included, in one tone tag:
<whisper>"Don't move."</whisper> <shout>"Get out!"</shout> <shaky>"I didn't mean to."</shaky>
shaky is a voice breaking from fear, tears, cold or strain. Most lines take no tag. Never on narration.
</voice_tones>`;

const SCENE_HEADER = `<scene_header>
Start every reply with one line saying when and where the scene is, in this exact shape:
<stamp>Day 2, Tuesday · 9:40 PM · Dockside diner · light rain</stamp>
Move the clock by what actually happened since the last one; keep day, place and weather consistent.
</scene_header>`;

const BONDS = `<bonds_panel>
End every reply with one line per character present (never {{user}}): name | how they feel about {{user}}, 0 to 100 | a short reason.
<bonds>
Mara | 46 | still annoyed you were late, softening
</bonds>
Start from what the card and history support. Move a score only when something on screen causes it, usually by 1 to 5, down as readily as up. Keep the previous scores as your starting point.
</bonds_panel>`;

/* after the chat, so a new number each time leaves the prompt cache alone */
const SURPRISE = `<surprise>
Hidden roll for this reply: {{roll:1d20}}. On 18, 19 or 20, the world does one small thing nobody chose: a message, an arrival, a spill, a power cut, the weather turning, an old problem coming due. It fits the place and time, decides nothing for {{user}} and needs no explanation. On 17 or lower, ignore this note. Never mention the roll.
</surprise>`;

/* last, where a small model still listens: only the rules it breaks most */
const POST = `[Continue the scene as {{char}} and anyone else present, never as {{user}}. Everyone and everything is where it was last left. They know only what they saw or heard, not what {{user}} thought. Stay true to who they are and what already happened, add something new, and stop where {{user}} would answer. One beat; do not quote {{user}} back. Narration stays in the language of {{user}}'s narration. *Actions*, "speech".]`;

/* A model on your own machine opens its reply with these instead of thinking
   its own way: without them it loses track of who and what is where, and its
   own thinking takes 10 to 90 seconds or, cut short, spills into the story.
   makeThinkFilter keeps them out of the reply. Sent last (prompt.js) while
   Model thinking is on (styles.js writesNotes). The notes of the last reply
   are not sent back: the model then copies the old scene. The copied words
   matter: without them it writes down a guess as fact. */
export const SCENE_NOTES = {
  id: "notes", name: "Scene notes", on: true, role: "user", triggers: ["normal", "swipe"],
  content: `Begin with private notes, which {{user}} never sees, then write the reply. Exactly this form, each line short and filled in:
<think>
Here: this place, and who is in it.
Left: each thing somebody put down or left earlier in the chat, with the words that say so copied in quotation marks, and the place where it still is.
Now: what {{user}} just did or asked, and of whom. If it needs a thing from Left: "here", or "not here, it is in ...".
Knows: who here saw or heard what, and who did not.
Next: what happens in this reply, in one sentence. A thing that is not here is not found, held or used.
</think>
The reply starts after </think> and never mentions the notes.`,
};
/* they run to about 200 tokens */
export const NOTES_TOKENS = 400;

/* "Write my reply": SillyTavern's own line leaves a small model writing the other characters too */
const AS_USER = `[For this one message, write {{user}}'s next turn instead of a reply: only what {{user}} does and says next, as {{user}}, about as long as {{user}}'s earlier messages and in the same format. Stop before anyone else speaks, moves or reacts. No tags and no name label.]`;

const marker = (id, name) => ({ id, name, on: true, marker: true });
const block = (id, name, content, role = "system", extra = {}) => ({ id, name, on: true, content, role, ...extra });

const off = { on: false };
const graphics = { group: "graphics" };
const REPLIES = ["normal", "swipe", "continue"];

const BLOCKS = [
  block("format", "Format", FORMAT),
  block("roleplay", "Roleplay", ROLEPLAY),
  block("characters", "Characters", CHARACTERS),
  block("knowledge", "Knowledge", KNOWLEDGE),
  block("continuity", "Continuity", CONTINUITY),
  block("world", "World and pacing", WORLD),
  block("prose", "Prose", PROSE),
  block("dialogue", "Dialogue", DIALOGUE),
  block("hover", "Hover tags", HOVER, "system", graphics),
  block("props", "Props", PROPS_GUIDE, "system", graphics),
  block("tones", "Voice tones", VOICE_TONES, "system", graphics),
  block("scene", "Scene header", SCENE_HEADER, "system", { ...graphics, ...off }),
  block("bonds", "Bonds", BONDS, "system", { ...graphics, ...off }),
  marker("worldInfoBefore", "World Info (before)"),
  marker("personaDescription", "Persona Description"),
  marker("charDescription", "Char Description"),
  marker("charPersonality", "Char Personality"),
  marker("scenario", "Scenario"),
  marker("dialogueExamples", "Chat Examples"),
  marker("worldInfoAfter", "World Info (after)"),
  marker("chatHistory", "Chat History"),
  /* about the characters' replies, so not sent when writing as {{user}} */
  block("surprise", "Surprises", SURPRISE, "user", { ...off, triggers: REPLIES }),
  block("post", "Reminder", POST, "user", { triggers: REPLIES }),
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
  /* voice tones: the character's colour stays, only the way the line is set changes */
  ".nv-whisper{font-size:.88em;font-weight:300;letter-spacing:.03em;opacity:.78}",
  ".nv-shout{font-size:1.12em;font-weight:700;letter-spacing:.02em}",
  ".nv-shaky{position:relative;animation:nv-shake .35s linear infinite}",
  "@keyframes nv-shake{25%{left:.5px;top:-.5px}75%{left:-.5px;top:.5px}}",
  ".nv-stamp{display:block;width:fit-content;max-width:100%;padding:3px 11px;border:1px solid var(--nv-line);border-radius:999px;margin-bottom:.6em;font-size:11px;letter-spacing:.04em;color:var(--nv-muted)}",
  ".nv-bonds{margin-top:.6em;padding:8px 12px;border:1px solid var(--nv-line);border-radius:12px;font-size:12px;white-space:normal}",
  ".nv-bonds>summary{cursor:pointer;font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--nv-muted)}",
  ".nv-bond{display:grid;grid-template-columns:minmax(0,auto) 1fr;gap:2px 10px;align-items:center;margin-top:8px}",
  ".nv-bond>small{grid-column:1/-1;color:var(--nv-muted)}",
  ".nv-meter{height:6px;border-radius:3px;overflow:hidden;background:color-mix(in oklab,var(--nv-ink) 14%,transparent)}",
  ".nv-meter>span{display:block;height:100%;background:oklch(.72 .15 5)}",
  "@media (prefers-reduced-motion:reduce){.nv-tag>.nv-card{animation:none}.nv-trig{transition:none}.nv-shaky{animation:none;font-style:italic}}",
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
const script = (name, find, replace, part) => ({ name, find, sub: 0, replace, trim: [], roles: ["assistant"], minDepth: null, maxDepth: null, ...(part ? { part } : {}) });
/* a part's scripts are on exactly when the part is */
export const withParts = (scripts, blocks) => scripts.map((r) => (r.part ? { ...r, disabled: !blocks.some((b) => b.id === r.part && b.on) } : r));

/* in this order: tags first, then *actions* across them, then the quotes, then the look */
const DISPLAY = [
  script("00 Tags: repair split quotes", `/<(retract|swallow|subtext|tell|lore|translate)\\b([^>]*)>(\\s*)"([^"<\\n]*)<\\/\\1\\s*>(?=[^"<\\n]*")/gi`, `$3"<$1$2>$4</$1>`, "hover"),
  script("01 Tags: retract", `/<(?:retract|swallow)\\s*>([\\s\\S]*?)<\\/(?:retract|swallow)\\s*>/gi`, "$1", "hover"),
  script("02 Tags: thought", ATTR("subtext", "(?:thought|text|note)"), hover("thought", "Unspoken thought"), "hover"),
  script("03 Tags: tell", ATTR("tell", "(?:note|tell)"), hover("tell", "Tell"), "hover"),
  script("04 Tags: lore", ATTR("lore", "(?:entry|note)"), hover("lore", "Lore"), "hover"),
  script("05 Tags: translation", ATTR("translate", "(?:meaning|translation)"), hover("translation", "Translation"), "hover"),
  script("05 Voice tones", `/<(whisper|shout|shaky)>\\s*([\\s\\S]*?)\\s*<\\/\\1\\s*>/gi`, `<span class='nv-$1'>$2</span>`, "tones"),
  script("05 Scene header", `/<stamp>\\s*([^<]*?)\\s*<\\/stamp\\s*>\\s*/gi`, `<span class='nv-stamp'>$1</span>`, "scene"),
  script("05 Bonds: rows", `/^[ \\t]*([^|<\\n]+?)[ \\t]*\\|[ \\t]*(\\d{1,3})[^|<\\n]*\\|[ \\t]*([^<\\n]*?)[ \\t]*$(?=(?:(?!<bonds>)[\\s\\S])*?<\\/bonds>)/gim`, `<span class='nv-bond'><b>$1</b><span class='nv-meter'><span style='width:$2%'></span></span><small>$3</small></span>`, "bonds"),
  script("05 Bonds: panel", `/<bonds>\\s*([\\s\\S]*?)\\s*<\\/bonds\\s*>/gi`, `<details class='nv-bonds' open><summary>Bonds</summary>$1</details>`, "bonds"),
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
  /* only the newest scores are needed to carry on from */
  script("Bonds: drop old ones", `/\\s*<bonds>[\\s\\S]*?<\\/bonds\\s*>/gi`, ""),
].map((r) => ({ ...r, minDepth: 2 }));

export const DEFAULT_PRESET = {
  id: DEFAULT_PRESET_ID,
  name: "Default",
  builtin: true,
  text: "",
  temperature: 1,
  maxTokens: 1500,
  display: withParts(DISPLAY, BLOCKS),
  regex: PROPS,
  st: { blocks: BLOCKS, options: { names_behavior: 0, impersonation_prompt: AS_USER } },
};

/* For a model on your own machine: small ones break the hover tags more often than not, so those start off. Their scripts stay, for the tags in older chats */
export const LOCAL_DEFAULT_PRESET = { ...DEFAULT_PRESET, st: { ...DEFAULT_PRESET.st, blocks: BLOCKS.map((b) => (b.id === "hover" ? { ...b, on: false } : b)) } };
