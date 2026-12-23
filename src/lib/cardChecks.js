/* What makes a character card play worse, found without a model. Each check is
   { id, label, fix }: the line the Card studio shows, and what it asks the
   writer to do about it. Tried on 6,448 public cards.
   shortcut: the wording checks know English only, add lists per language when asked for. */
import { DESCRIPTION, PERSONALITY, dialogueText, profileText } from "./characterTemplate.js";
import { estimateTokens } from "./tokens.js";

const LONG_CARD = 2000;
const USER = /\{\{user\}\}|<user>/gi;
const SPEECH = /["“][^"”]*["”]/g;
const PLAYS_USER = /(?:(\w+),?\s+)?(?:\{\{user\}\}|\byou)\s+(?:say|repl(?:y|ied)|answer|nod|agree|decide|blush|smile|laugh|gasp)(?:s|d|ed|es|ded)?\b/gi;
/* "if you say", "the man beside you says": not the player acting */
const OPEN_ENDED = /^(?:if|when|whenever|before|until|unless|once|whatever|what|how|should|can|could|will|would|may|do|did|let|as|see|sees|saw|make|makes|beside|behind|near)$/i;
const STOCK = /shivers? (?:down|up)|barely above a whisper|a testament to|breath hitch\w*|knuckles (?:turn|go)\w* white|(?:doesn't|does not|didn't|did not) (?:quite )?reach (?:his|her|their|the) eyes|eyes (?:sparkl|gleam|glint|glitter)\w* with|a mix(?:ture)? of \w+ and \w+|heart of gold|(?:predatory|unreadable) (?:grin|smile|smirk|expression|gaze)|maybe,? just maybe|ministrations|air (?:is )?thick with/gi;

const uniq = (list) => [...new Set(list)];
const quote = (list) => uniq(list.map((s) => s.toLowerCase())).slice(0, 3).map((s) => `“${s}”`).join(", ");
const wordsOf = (text) => text.toLowerCase().replace(/\{\{(\w+)\}\}/g, "$1").match(/[\p{L}\p{N}'’]+/gu) || [];

/* every run of `n` words */
const runs = (text, n) => {
  const words = wordsOf(text);
  return new Set(words.slice(0, Math.max(0, words.length - n + 1)).map((_, i) => words.slice(i, i + n).join(" ")));
};

export function cardChecks(card) {
  const profile = [profileText(DESCRIPTION, card?.description), profileText(PERSONALITY, card?.personality)].filter(Boolean).join("\n\n");
  const openings = (card?.greetings || []).map((g) => g?.text || "").filter((t) => t.trim());
  const examples = dialogueText(card?.exampleDialogs);
  const everything = [profile, card?.scenario || "", ...openings, examples].join("\n\n");
  const found = [];
  const add = (id, label, fix) => found.push({ id, label, fix });

  const tokens = estimateTokens([profile, card?.scenario, examples].filter(Boolean).join("\n\n"));
  if (tokens > LONG_CARD) {
    add("long", `Long card · ${(tokens / 1000).toFixed(1)}k tokens in every reply`,
      "Cut the profile to what would change a reply. Keep names, causes and habits, drop repeats and generic traits.");
  }

  const users = profile.match(USER)?.length || 0;
  if (users > 2) {
    add("user", `The profile mentions {{user}} ${users} times`,
      "Take {{user}} out of the description and personality. Put the relationship in the scenario and the openings.");
  }

  if (openings.length === 1) {
    add("openings", "Only one opening", "Keep the opening and add two more that start in different places, moods and relationships.");
  }

  const played = openings.some((text) => [...text.replace(SPEECH, "").matchAll(PLAYS_USER)].some((m) => !OPEN_ENDED.test(m[1] || "")));
  if (played) {
    add("plays-user", "An opening acts for the player", "In the openings, leave what {{user}} says, does, thinks and feels to the player.");
  }

  const first = runs(openings.join("\n"), 6);
  if ([...runs(examples, 6)].filter((run) => first.has(run)).length > 1) {
    add("echo", "Example dialogue repeats an opening", "Rewrite the example dialogue in situations the openings do not cover.");
  }

  const stock = everything.match(STOCK) || [];
  if (stock.length) {
    add("stock", `Stock phrases: ${quote(stock)}`, `Replace these stock phrases with something only this character would do: ${quote(stock)}.`);
  }

  if (!found.some((c) => c.id === "long") && profile.match(/[a-z]{2,}/gi)?.length > 150) {
    const own = new Set(wordsOf(card?.name || ""));
    const names = uniq([...profile.matchAll(/[a-z,;] ([A-Z][a-z]{2,})/g)].map((m) => m[1].toLowerCase())).filter((n) => !own.has(n));
    if (names.length < 2) {
      add("names", "No named people or places", "Name the places, people and work this character's life is tied to, and let one of them matter today.");
    }
  }
  return found;
}
