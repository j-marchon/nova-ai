import { describe, expect, it } from "vitest";
import { chatVoices, tagVoices } from "../src/lib/storyVoice.js";
import { DEFAULT_PRESET } from "../src/lib/defaultPreset.js";
import { applyRegex } from "../src/lib/tavern.js";

const run = (t) => applyRegex(t, DEFAULT_PRESET.display, "assistant", 0, { user: "Sam", char: "Mika" });

describe("untagged voices in the Default preset", () => {
  it("sees the name through an *action*, as a card's greeting writes it", () => {
    const t = run(`"Oh, good," *Mika purrs, patting the cushion toward Helena.* "Sweetie, come here."\n\n*Helena stops mid-stride.*\n\n"Twice," *Helena corrects flatly. She steps around the armchair.* "Mika says you know how."`);
    expect(t).not.toMatch(/data-f='M'/);
    expect(t.match(/data-f='H' data-s='e' data-l='a'/g)).toHaveLength(2);
  });
  const out = run(`"Oh, good," Mika purrs, patting the cushion toward Helena. "Sweetie, come here."\n\n"Twice," Helena corrects flatly. She steps around the armchair. "Mika says you know how." `);
  it("leaves the lead's lines in the lead's colour", () => {
    expect(out).not.toMatch(/data-f='M'/);
    expect(out).toContain(`<span class="nv-say">"Oh, good,"</span>`);
  });
  it("gives the other speaker a voice colour on both quotes", () => {
    expect(out.match(/data-f='H' data-s='e' data-l='a'/g)).toHaveLength(2);
  });
});

describe("who says a line a local model left untagged", () => {
  const ctx = { user: "Ana", char: "Mara Voss", cast: "Her staff: Dex and Liss." };
  const voiced = (t) => tagVoices(t, ctx);
  it("gives speech after an action-only paragraph to the person in it, and keeps them across the paragraph", () => {
    const t = voiced(`*Liss scuttles over with a rag.*\n\n"You new?"\n\n<tell note="x">*She tilts her head.*</tell> "Rain's bad tonight."\n\n*Mara wipes the glass.*\n\n"Two copper."`);
    expect(t).toContain(`<side name="Liss">"You new?"</side>`);
    expect(t).toContain(`<side name="Liss">"Rain's bad tonight."</side>`);
    expect(t).toContain(`\n\n"Two copper."`);
  });
  it("keeps the lead by first name, and unwraps a <side> naming them", () => {
    expect(voiced(`"Out," Mara said. <side name="Mara">"Now."</side>`)).toBe(`"Out," Mara said. "Now."`);
  });
  it("starts no voice for a word that is not a known name", () => {
    expect(voiced(`*Rain hammers the shutters.*\n\n"Close it."`)).not.toContain("<side");
  });
  it("a quote with speech in the paragraph before goes back to the lead", () => {
    expect(voiced(`<side name="Dex">"Trouble."</side>\n\n"I know."`)).toBe(`<side name="Dex">"Trouble."</side>\n\n"I know."`);
  });
  it("leaves quotes in tag attributes and props alone", () => {
    const t = `*Dex grins.* <subtext thought="He said "go" twice.">"Fine."</subtext> <!-- HTML_START --><div style="x">"Menu"</div><!-- HTML_END -->`;
    expect(voiced(t)).toBe(`*Dex grins.* <subtext thought="He said "go" twice."><side name="Dex">"Fine."</side></subtext> <!-- HTML_START --><div style="x">"Menu"</div><!-- HTML_END -->`);
  });
});

describe("one colour per person across a chat", () => {
  const ctx = { user: "Ana", char: "Mara Voss", cast: "Her staff: Dex, Liss and Old Pell." };
  const chat = (...texts) => texts.map((content) => ({ role: "assistant", content }));
  const hues = (t, voices) => [...tagVoices(t, { ...ctx, voices }).matchAll(/<side name="([^"]*)"(?: hue="(\w+)")?>/g)].map((m) => `${m[1]}:${m[2]}`);

  it("gives people different colours in the order they first speak, the same one in every reply", () => {
    const voices = chatVoices(chat(`<side name="Thin Man">"Evening."</side> <side name="Mara">"No."</side>`, `<side name="Thick Man">"Sit."</side>`, `*Pell coughs.* "Bah."`), ctx);
    expect(voices).toEqual(["Thin Man", "Thick Man", "Pell"]);
    expect(hues(`<side name="Thick Man">"A."</side> <side name="Thin Man" hue="rose">"B."</side> <side name="Old Pell">"C."</side>`, voices)).toEqual(["Thick Man:rose", "Thin Man:sky", "Pell:jade"]);
  });
  it("keeps the colour when the model forgets a quote or the closing tag, and while the line is being written", () => {
    for (const t of [`<side name="Dex>"Late."</side>`, `<side name="Dex">"Late." *He sits.*`, `<side name="Dex">"La`]) expect(hues(t, ["Liss", "Dex"])).toEqual(["Dex:rose"]);
    expect(tagVoices(`<side name="Dex">"Late." *He sits.*`, ctx)).toBe(`<side name="Dex">"Late."</side> *He sits.*`);
  });
  it("reads a <side> around narration as who said the quote before it", () => {
    expect(tagVoices(`*Dex looks up.*\n\n"Guild," <side name="Mara">she says.</side>`, ctx)).toBe(`*Dex looks up.*\n\n"Guild," she says.`);
    expect(tagVoices(`"A smile," <side name="Old Pell">Pell snorts.</side>`, ctx)).toBe(`<side name="Old Pell">"A smile,"</side> Pell snorts.`);
  });
  it("after a paragraph where several people act, the line is the lead's", () => {
    expect(tagVoices(`*Mara taps the ledger. Dex shifts his weight.*\n\n"The key is by the hearth."`, ctx)).not.toContain("<side");
  });
});
