import { describe, expect, it } from "vitest";
import { emptyData, normalizeData } from "../src/lib/data.js";
import { makeBackup, readBackup } from "../src/lib/backup.js";

const damaged = () => ({
  ...structuredClone(emptyData),
  characters: [null, 7, "x", { id: "c1", name: "Mira" }, []],
  universes: [null, { id: "u1", name: "World" }],
  personas: [undefined, { id: "p1", name: "Ana" }],
  lorebooks: [null, { id: "l1", name: "Lore", entries: [null, { keys: ["a"], content: "A" }] }],
  chats: [null, { id: "x", kind: "character", messages: [null, "junk", { id: "m1", role: "user", content: "Hi" }] }, 3],
  settings: { ...structuredClone(emptyData.settings), providers: [null, ...structuredClone(emptyData.settings.providers)], voice: "loud", imageGen: 4 },
  ledger: "nope",
  appearance: null,
});

describe("normalizeData with damaged entries", () => {
  it("drops non-object entries instead of throwing", () => {
    const d = normalizeData(damaged());
    expect(d.characters.map((c) => c.id)).toEqual(["c1"]);
    expect(d.universes.map((u) => u.id)).toEqual(["u1"]);
    expect(d.personas.map((p) => p.id)).toEqual(["p1"]);
    expect(d.lorebooks[0].entries).toHaveLength(1);
    expect(d.chats.map((c) => c.id)).toEqual(["x"]);
    expect(d.chats[0].messages.map((m) => m.id)).toEqual(["m1"]);
    expect(d.settings.providers.every((p) => p && typeof p === "object")).toBe(true);
    /* plus Nova Bridge, always added first */
    expect(d.settings.providers.length).toBe(emptyData.settings.providers.length + 1);
    expect(d.settings.voice).toMatchObject({ rate: 1, pitch: 1 });
    expect(d.ledger).toEqual(emptyData.ledger);
    expect(d.appearance.scheme).toBe("dark");
  });

  it("rebuilds lorebooks and chats of the wrong shape without losing what is written in them", () => {
    const entries = { 0: { uid: 0, key: "harbour, dock", content: "Salt air.", mine: 1 }, 1: { id: "e2", keys: ["a", 3], secondaryKeys: null, content: null, comment: 7 }, 2: null };
    const d = normalizeData({
      ...structuredClone(emptyData),
      lorebooks: [{ id: "l1", name: "Lore", entries }, { id: "l2", name: "None" }],
      characters: [{ id: "c1", name: "Mira", lorebook: { entries } }],
      universes: [{ id: "u1", name: "Vale", lorebook: { entries } }],
      chats: [{ kind: "character", messages: [{ id: "m1", role: "user", content: "Hi" }] }, { id: "y", kind: "character" }],
    });
    for (const list of [d.lorebooks[0].entries, d.characters[0].lorebook.entries, d.universes[0].lorebook.entries]) {
      expect(list).toHaveLength(2);
      expect(list[0]).toMatchObject({ id: expect.any(String), keys: ["harbour", "dock"], secondaryKeys: [], content: "Salt air.", mine: 1 });
      expect(list[1]).toMatchObject({ id: "e2", content: "", comment: "7" });
      expect(list[1].keys.every((k) => typeof k === "string")).toBe(true);
    }
    expect(d.lorebooks[1].entries).toEqual([]);
    expect(d.chats[0]).toMatchObject({ id: expect.stringMatching(/./), messages: [{ content: "Hi" }] });
    expect(d.chats[1].messages).toEqual([]);
    expect(normalizeData(d)).toEqual(d);
  });

  it("survives a store or backup that is not an object at all", () => {
    expect(normalizeData(null).characters).toEqual([]);
    expect(normalizeData("garbage").chats).toEqual([]);
  });

  it("loads a damaged backup", () => {
    const text = makeBackup(damaged());
    const { state } = readBackup(text);
    expect(state.characters.map((c) => c.id)).toEqual(["c1"]);
    /* and one damaged by hand: null chat records and core lists */
    const raw = JSON.parse(text);
    raw.chats = [null, ...raw.chats, 5];
    raw.core.personas = [null];
    const again = readBackup(JSON.stringify(raw)).state;
    expect(again.chats.map((c) => c.id)).toEqual(["x"]);
    expect(again.personas).toEqual([]);
  });

  it("leaves healthy data as it was", () => {
    const ok = normalizeData({ ...structuredClone(emptyData), characters: [{ id: "c1", name: "Mira" }] });
    expect(normalizeData(ok)).toEqual(ok);
  });
});
