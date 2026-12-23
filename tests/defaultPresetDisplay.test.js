// @vitest-environment jsdom
import { expect, it } from "vitest";
import { DEFAULT_PRESET as P } from "../src/lib/defaultPreset.js";
import { displayHtml } from "../src/lib/html.js";
import { applyPromptRegex } from "../src/lib/tavern.js";

const html = (t) => displayHtml(t, P.display, "assistant", 0);
const show = (t) => html(t).replace(/<style>.*?<\/style>/g, "");
const count = (h, c) => (h.match(new RegExp(`class="[^"]*\\bpv-nv-${c}\\b`, "g")) || []).length;

it("draws the hover cards and coloured dialogue, and keeps quotes in attributes out of it", () => {
  const h = show(`*She waits.* "Dramatic," she said, <tell note="thumb on the rim. Still.">turning her glass</tell>. <subtext thought="x. y.">"Go."</subtext> <side>"Ma'am?"</side> <retract>"I miss"</retract>`);
  expect(count(h, "tag")).toBe(2);
  expect(h).not.toContain("retract");
  expect(count(h, "v")).toBe(1);
  expect(count(h, "say")).toBe(4);
  expect(h).toContain("<em");
});

it("gives each side character their hue, and reads single-quoted and quote-holding attributes", () => {
  const h = show(`<side hue="jade">"Late."</side> <side colour='rose'>"Early."</side> <subtext thought='She said "no" twice.'>"Fine."</subtext>`);
  expect(count(h, "v-jade")).toBe(1);
  expect(count(h, "v-rose")).toBe(1);
  expect(h.replace(/<[^>]*>/g, "")).toContain('She said "no" twice.');
  expect(count(h, "k-thought")).toBe(1);
});

it("italicises an action that holds a hover tag, with no asterisks left", () => {
  const h = show(`*She <tell note="Knuckles white">reaches for the receiver</tell>, lifts it to her ear.* "Where were you?"`);
  expect(h).not.toContain("*");
  expect(h).toMatch(/^<em class="pv-nv-act">She <span/);
});

it("brings its look once, only where a bubble uses it", () => {
  expect(html(`"A." "B." <side>"C."</side>`).match(/<style>/g)).toHaveLength(1);
  expect(html("Plain narration.")).not.toContain("<style>");
});

it("colours a side character by name, the same name the same way, and the lead in the lead's colour", () => {
  const rules = Object.assign([...P.display], { ctx: { user: "Ana", char: "Jule" } });
  const h = displayHtml(`<side name="Megan">"Late."</side> <side name='Jorn Saint'>"Sit."</side> <side name="Megan">"Again."</side> <side name="Jule">"Mine."</side>`, rules, "assistant", 0);
  const voices = [...h.matchAll(/data-f="(.)" data-s="(.?)" data-l="(.?)"/g)].map((m) => m.slice(1).join(""));
  expect(voices).toEqual(["Men", "Jot", "Men"]);
  /* Jule is the lead: plain quotes, the lead's colour */
  expect(h).toMatch(/<span class="pv-nv-say">"Mine\."<\/span>/);
  expect(h.match(/class="pv-nv-v /g)).toHaveLength(3);
});

it("an older drawn text reaches the model as its words, without the HTML", () => {
  const prop = `*<tell note="slow">She types.</tell>*\n\n<!-- HTML_START --><style>.a{color:red}</style><div class="a"><b>Mara</b><br>At my place. Don't be late.</div><!-- HTML_END -->`;
  const sent = applyPromptRegex(["assistant", "user", "assistant"].map((role) => ({ role, content: role === "user" ? "On it." : prop })), P.regex, { user: "Ana", char: "Mara" });
  expect(sent[0].content).toBe(`*<tell note="slow">She types.</tell>*\n\n[prop: Mara  At my place. Don't be late.]`);
  expect(sent[2].content).toBe(prop);
});
