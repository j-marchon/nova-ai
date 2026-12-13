import { describe, expect, it } from "vitest";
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
