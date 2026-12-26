import { describe, expect, it } from "vitest";
import { DEFAULTS_GEN, emptyData, keepDeviceDefaults, normalizeData } from "../src/lib/data.js";
import { DEFAULT_HISTORY_TOKENS } from "../src/lib/data.js";
import { DEFAULT_LORE_BUDGET } from "../src/lib/lore.js";
import { makeBackup, readBackup } from "../src/lib/backup.js";

const old = () => {
  const d = structuredClone(emptyData);
  d.settings.updateCheck = false;
  d.settings.defaultsGen = 0;
  d.settings.memoryOn = false;
  d.settings.historyTokens = 3000;
  d.appearance.skinInChat = true;
  return d;
};

describe("changed defaults", () => {
  it("start on for update checks and off for the skin in chats", () => {
    expect(emptyData.settings.updateCheck).toBe(true);
    expect(emptyData.appearance.skinInChat).toBe(false);
  });
  it("move older data onto them once, then keep whatever is chosen after", () => {
    const moved = normalizeData(old());
    expect(moved.settings.updateCheck).toBe(true);
    expect(moved.appearance.skinInChat).toBe(false);
    expect(moved.settings.defaultsGen).toBe(DEFAULTS_GEN);
    expect(moved.settings.memoryOn).toBe(true);
    expect(moved.settings.historyTokens).toBe(0);
    expect(moved.appearance.bubbles).toBe("aligned");
    const chosen = { ...moved, settings: { ...moved.settings, updateCheck: false, memoryOn: false, historyTokens: 3000 }, appearance: { ...moved.appearance, skinInChat: true, bubbles: "full" } };
    const again = normalizeData(chosen);
    expect(again.settings.updateCheck).toBe(false);
    expect(again.appearance.skinInChat).toBe(true);
    expect(again.appearance.bubbles).toBe("full");
    expect(again.settings.memoryOn).toBe(false);
    expect(again.settings.historyTokens).toBe(3000);
  });
  it("data from the generation before keeps what was chosen since, and a window size set by hand", () => {
    const d = old();
    d.settings.defaultsGen = 1;
    d.settings.historyTokens = 6000;
    const moved = normalizeData(d);
    expect(moved.settings).toMatchObject({ updateCheck: false, memoryOn: true, historyTokens: 6000 });
    expect(moved.appearance.skinInChat).toBe(true);
    const device = normalizeData(structuredClone(emptyData));
    device.settings.memoryOn = false;
    const { state, gen } = readBackup(makeBackup(d, "1.5.2"));
    const kept = keepDeviceDefaults(device, state, gen);
    expect(kept.settings).toMatchObject({ updateCheck: false, memoryOn: false });
    expect(kept.appearance.skinInChat).toBe(true);
  });
  it("a backup from before them does not bring the old values back", () => {
    const text = makeBackup(old(), "3.1");
    const raw = JSON.parse(text);
    delete raw.core.settings.defaultsGen;
    const { state, gen } = readBackup(JSON.stringify(raw));
    expect(gen).toBe(0);
    const device = normalizeData(structuredClone(emptyData));
    device.settings.updateCheck = false;
    const kept = keepDeviceDefaults(device, state, gen);
    expect(kept.settings.updateCheck).toBe(false);
    expect(kept.appearance.skinInChat).toBe(false);
  });
  it("a backup made with them is restored as it is", () => {
    const mine = normalizeData(structuredClone(emptyData));
    mine.settings.updateCheck = false;
    const { state, gen } = readBackup(makeBackup(normalizeData(structuredClone(emptyData)), "3.2"));
    expect(gen).toBe(DEFAULTS_GEN);
    expect(keepDeviceDefaults(mine, state, gen).settings.updateCheck).toBe(true);
  });
});

it("Automatic sends about 8,000 tokens of chat, and untouched settings from the 3,000 days still move to it", () => {
  expect(DEFAULT_HISTORY_TOKENS).toBe(8000);
  expect(normalizeData({ settings: { historyTokens: 3000, defaultsGen: 1 } }).settings.historyTokens).toBe(0);
  expect(normalizeData({ settings: { historyTokens: 8000, defaultsGen: 1 } }).settings.historyTokens).toBe(8000);
  expect(normalizeData({}).settings.loreBudget).toBe(DEFAULT_LORE_BUDGET);
});
