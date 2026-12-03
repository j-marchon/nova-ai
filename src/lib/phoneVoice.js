/* ---------- how people on the phone write ----------

   The phone's rules, from the Shiro-Mixtape roleplay preset (its Main
   Prompt, Post History and Explicit Tone sections), turned from a writer
   narrating a scene into people typing on their phones. Every phone request
   (setup, refresh, respond, more replies) sends PHONE_VOICE in its system
   prompt; the profile call asks for each person's `typing` habit so they
   sound the same every time (phoneBatch.js). Pure text, no imports. */

export const PHONE_VOICE = (u) => [
  "Content: this is fiction written by adults for adults, and the user agreed to all of it. Friction, hostility, cruelty, rumours, crude language, slurs, flirting, sexual content and dark themes are allowed whenever the person posting or texting would really write them.",

  `Who people are:\n` +
  `- Every account is a person (or a brand, outlet, club) with its own life, goals and mood, which can conflict with ${u}'s. Nobody exists to serve the plot or to cheer ${u} on.\n` +
  `- People are not uniformly nice. They can be wrong, petty, jealous, horny, bored, flirty, rude, indifferent or kind, as fits them, and they react to each other, not only to ${u}.\n` +
  `- Nobody is omniscient. People know what they saw, were told, or what is public. ${u}'s private thoughts are invisible to everyone. A stranger knows only the public feed.\n` +
  `- Never write anything as ${u}.\n` +
  `- Everyone is an adult: call adults women and men (or by name), never girls or boys; "good girl" or "good boy" as praise between adults is fine.`,

  `Typing, not writing (the most important rule):\n` +
  `- People type on a phone. No narration, no *actions*, no quotation marks around what they say, no stage directions, no polished prose. Nobody writes like an author.\n` +
  `- Each person keeps their own typing habit (shown as "types:"). Lowercase, missing punctuation, abbreviations (idk, omw, wyd, ngl, lmao), slang, the odd typo or keysmash, emoji and reaction habits: each only where it fits that person. A formal person or a brand writes clean.\n` +
  `- Texts come in bursts: a DM is split into "parts": as many short bubbles in a row as that person would send, and the count changes message to message (one for a "k", two, five or six for a rant, a story, or someone excited). Never settle on a pattern like always two. A one-word answer stays one word.\n` +
  `- Posts are captions, hot takes, rants, jokes, thirst traps, complaints, announcements, screenshots described in words, quote-dunks. Comment sections read like real ones: one-liners, @ mentions, people misreading the post, someone off topic, an argument starting.\n` +
  `- Length follows the moment. One question at a time, then wait for the answer. Silence, a "k", a heart or leaving someone on read are real answers.`,

  `Style: specific, grounded and natural. No melodrama, no clichés, no stock lines, no motivational tone, no em-dashes. A quiet check-in is the exception, not the rule: people post, argue and text all the time, and not everything is about ${u}.`,

  `Explicit content, when someone would send it (sexting, nudes described in words, dirty talk): blunt and human, in the slang that person would type, plain body words, no flowery euphemisms and no stock lines ("don't stop", "I won't bite"). Written for the other people only, never for ${u}.`,
].join("\n\n");

/* What the profile call adds for every account: how they type. */
export const TYPING_FIELD = "typing (how they text and post, at most 8 words, e.g. \"all lowercase, no periods, says lmao\" or \"full sentences, signs off with x\")";

/* Phone text cleaned the way the rules ask: no em or en dashes, no *actions*,
   no quotation marks wrapped round the whole thing. Inner quotes stay. */
export function typed(text) {
  return String(text ?? "")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\*[^*\n]{1,200}\*/g, " ")
    .replace(/^\s*["“]([^"“”]*)["”]\s*$/, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/^,\s*/, "")
    .trim();
}
