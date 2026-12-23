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
describe("a saved copy of Default", () => {
  it("keeps only the switches; the built-in text and scripts are always the current ones", () => {
    const copy = { id: DEFAULT_PRESET_ID, name: "Default", text: "old", st: { blocks: [{ id: "x", name: "Dialogue", on: false }, { id: "y", name: "Gone", on: true }] }, display: [{ name: "06 Side characters", disabled: true }, { name: "07 Scene bar", find: "x" }] };
    const [d] = customStyleList({ customStyles: [copy] });
    expect(d.st.blocks.find((b) => b.name === "Dialogue").on).toBe(false);
    expect(d.st.blocks.find((b) => b.name === "Hover tags").on).toBe(true);
    expect(d.display.find((r) => r.name === "06 Side characters").disabled).toBe(true);
    expect(d.display.some((r) => /Scene/.test(r.name))).toBe(false);
  });
  it("a script switched back on stays on", () => {
    const copy = { id: DEFAULT_PRESET_ID, display: [{ name: "06 Side characters", disabled: false }] };
    const [d] = customStyleList({ customStyles: [copy] });
    expect(d.display.find((r) => r.name === "06 Side characters").disabled).toBeFalsy();
  });
});
