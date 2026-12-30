import { describe, expect, it } from "vitest";
import { normalizeData } from "../src/lib/data.js";
import { DEFAULT_PRESET_ID } from "../src/lib/defaultPreset.js";

describe("Default preset on first run", () => {
  it("a first-time user starts on it", () => {
    const s = normalizeData({}).settings;
    expect([s.stylePreset, s.customStyleId]).toEqual(["custom", DEFAULT_PRESET_ID]);
  });
  it("keeps the style someone already picked, and drops the old saved copy once", () => {
    const old = { id: DEFAULT_PRESET_ID, name: "Default", text: "old" };
    const s = normalizeData({ settings: { stylePreset: "neutral", neutralIntroduced: true, customStyles: [old, { id: "mine", name: "Mine", text: "x" }] } }).settings;
    expect(s.stylePreset).toBe("neutral");
    expect(s.customStyles.map((x) => x.id)).toEqual(["mine"]);
    const again = normalizeData({ settings: { ...s, customStyles: [old] } }).settings;
    expect(again.customStyles.map((x) => x.id)).toEqual([DEFAULT_PRESET_ID]);
  });
});

import { customStyleList } from "../src/lib/styles.js";
import { applyRegex } from "../src/lib/tavern.js";
describe("a saved copy of Default", () => {
  it("keeps only the part switches; the built-in text and scripts are always the current ones", () => {
    const copy = { id: DEFAULT_PRESET_ID, name: "Default", text: "old", st: { blocks: [{ id: "x", name: "Props", on: false }, { id: "y", name: "Gone", on: true }] }, display: [{ name: "06 Side characters", disabled: true }, { name: "07 Scene bar", find: "x" }] };
    const [d] = customStyleList({ customStyles: [copy] });
    expect(d.st.blocks.find((b) => b.name === "Props").on).toBe(false);
    expect(d.st.blocks.find((b) => b.name === "Hover tags").on).toBe(true);
    /* script switches are gone from the page, so an old one is not kept */
    expect(d.display.find((r) => r.name === "06 Side characters").disabled).toBeFalsy();
    expect(d.display.some((r) => r.name === "07 Scene bar")).toBe(false);
  });
});

describe("Default's scripts follow its parts", () => {
  const script = (d, name) => d.display.find((r) => r.name === name);
  const switched = (name, on) => customStyleList({ customStyles: [{ id: DEFAULT_PRESET_ID, st: { blocks: [{ name, on }] } }] })[0];
  it("switching a part off takes its scripts with it", () => {
    expect(script(switched("Hover tags", false), "03 Tags: tell").disabled).toBe(true);
    expect(script(switched("Voice tones", false), "05 Voice tones").disabled).toBe(true);
  });
  it("a part that starts off brings its scripts when switched on", () => {
    expect(script(customStyleList({})[0], "05 Bonds: panel").disabled).toBe(true);
    const d = switched("Bonds", true);
    expect(d.st.blocks.find((b) => b.name === "Bonds").on).toBe(true);
    expect(script(d, "05 Bonds: panel").disabled).toBe(false);
  });
  it("draws the new tags", () => {
    const d = switched("Bonds", true);
    const out = applyRegex('<shout>"Out!"</shout>\n<bonds>\nMara | 46 | still annoyed\n</bonds>', d.display, "assistant", 0, {});
    expect(out).toContain("<span class='nv-shout'>");
    expect(out).toContain("width:46%");
    expect(out).toContain("<details class='nv-bonds'");
    expect(out).not.toContain("<bonds>");
  });
});
