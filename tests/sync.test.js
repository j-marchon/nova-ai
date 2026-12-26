import { describe, expect, it } from "vitest";
import { applySync, chatStamps, mergeLibrary, replaceLibrary, syncEndpoint, syncNote, syncSettings } from "../src/lib/sync.js";
import { backupParts, readBackup } from "../src/lib/backup.js";
import { emptyData } from "../src/lib/data.js";
import { newProvider } from "../src/lib/providers.js";

const lib = (over = {}) => ({ characters: [], universes: [], personas: [], lorebooks: [], chats: [], ...over });

describe("syncing a library", () => {
  it("merges: adds what is missing, keeps the newer copy, never deletes", () => {
    const local = lib({
      characters: [{ id: "a", name: "Old Juno", updatedAt: 1 }, { id: "only-here", name: "Silas" }],
      chats: [{ id: "x", messages: [1, 2, 3], updatedAt: 50 }],
    });
    const remote = lib({
      characters: [{ id: "a", name: "New Juno", updatedAt: 5 }, { id: "b", name: "Wren" }],
      chats: [{ id: "x", messages: [1], updatedAt: 10 }],
    });
    const { patch, added, updated } = mergeLibrary(local, remote);
    expect(patch.characters.map((c) => c.name)).toEqual(["New Juno", "Silas", "Wren"]);
    expect(patch.chats).toBeUndefined(); // this device's chat is newer
    expect({ added, updated }).toEqual({ added: 1, updated: 1 });
  });

  describe("a chat on both devices", () => {
    const chat = (ids, updatedAt, over = {}) => ({ id: "x", messages: ids.split(" ").map((id) => ({ id, content: id })), updatedAt, ...over });
    const merge = (mine, theirs, seen) => {
      const { patch, updated } = mergeLibrary(lib({ chats: [mine] }), lib({ chats: [theirs] }), seen);
      const c = patch.chats?.[0];
      return c ? { ids: c.messages.map((m) => m.id).join(" "), at: c.updatedAt, updated } : null;
    };

    it("written in on both: keeps the messages of both, each after the one it followed", () => {
      expect(merge(chat("a b mine1 mine2", 60), chat("a b theirs1", 70), { x: 50 })).toEqual({ ids: "a b mine1 mine2 theirs1", at: 71, updated: 1 });
      expect(merge(chat("a b mine1", 70), chat("start a b theirs1", 60), { x: 50 })).toEqual({ ids: "start a b theirs1 mine1", at: 71, updated: 1 });
      /* on both: the newer copy's wording */
      const edited = mergeLibrary(lib({ chats: [chat("a b", 60)] }), lib({ chats: [{ ...chat("a", 70), messages: [{ id: "a", content: "edited" }] }] }), { x: 50 }).patch.chats[0];
      expect(edited.messages.map((m) => m.content)).toEqual(["edited", "b"]);
    });

    it("written in on one only: that copy whole, so what was deleted there stays deleted", () => {
      expect(merge(chat("a b c", 50), chat("a b2", 70), { x: 50 })).toEqual({ ids: "a b2", at: 70, updated: 1 });
      expect(merge(chat("a b2", 70), chat("a b c", 50), { x: 50 })).toBeNull();
    });

    it("the merged chat wins on the device it came from, and a second Get changes nothing", () => {
      const a = lib({ chats: [chat("a b mine", 60)] });
      const b = lib({ chats: [chat("a b theirs", 70)] });
      const merged = mergeLibrary(a, b, { x: 50 }).patch;
      expect(mergeLibrary(b, merged, chatStamps(b.chats)).patch.chats).toEqual(merged.chats);
      expect(mergeLibrary(merged, merged, chatStamps(merged.chats)).patch).toEqual({});
    });
  });

  describe("what only one device changed in a chat by hand", () => {
    const synced = { id: "x", updatedAt: 50, messages: [{ id: "m1", role: "user", content: "first", at: 10 }], authorsNote: { text: "old note" }, memory: { summary: "old", at: 20 }, bookmarks: [] };
    const seen = chatStamps([synced]);
    const merge = (mine, theirs, s = seen) => mergeLibrary(lib({ chats: [mine] }), lib({ chats: [theirs] }), s).patch.chats?.[0];
    const wrote = { ...synced, updatedAt: 70, messages: [...synced.messages, { id: "d", role: "assistant", content: "more", at: 70 }] };
    const phone = { ...synced, authorsNote: { text: "new note" }, memory: { summary: "corrected", at: 60 }, bookmarks: [{ id: "b", messageId: "m1" }], personaId: "p2" };

    it("the note, memory, bookmarks and persona survive a merge with a chat written in elsewhere", () => {
      for (const out of [merge(phone, wrote), merge(wrote, phone)]) {
        expect(out).toMatchObject({ authorsNote: { text: "new note" }, memory: { summary: "corrected" }, bookmarks: [{ id: "b" }], personaId: "p2", updatedAt: 70 });
        expect(out.messages.map((m) => m.id)).toEqual(["m1", "d"]);
      }
    });

    it("they reach the other device when nothing else changed, and Chats keeps its order", () => {
      expect(merge(synced, phone)).toMatchObject({ authorsNote: { text: "new note" }, updatedAt: 50 });
      expect(merge(phone, synced)).toBeUndefined();
      /* cleared on one device: stays cleared */
      const { personaId, ...cleared } = phone;
      expect(merge(phone, cleared, chatStamps([phone]))).not.toHaveProperty("personaId");
    });

    it("changed on both: the newer memory, and the bookmarks of both", () => {
      const other = { ...wrote, memory: { summary: "older one", at: 55 }, bookmarks: [{ id: "c", messageId: "d" }] };
      const out = merge({ ...phone, updatedAt: 60 }, other);
      expect(out.memory.summary).toBe("corrected");
      expect(out.bookmarks.map((b) => b.id).sort()).toEqual(["b", "c"]);
    });

    it("an edited message: the edit shows; edited on both, the older wording is a version of it", () => {
      const edited = (text, at, chatAt) => ({ ...synced, updatedAt: chatAt, messages: [{ ...synced.messages[0], content: text, editedAt: at }] });
      const alone = merge(edited("by hand", 60, 60), wrote);
      expect(alone.messages[0]).toMatchObject({ content: "by hand" });
      expect(alone.messages[0]).not.toHaveProperty("swipes");
      expect(alone.messages).toHaveLength(2);
      const both = merge(edited("phone", 65, 65), edited("desktop", 60, 70));
      expect(both.messages[0]).toMatchObject({ content: "phone", swipeIdx: 1 });
      expect(both.messages[0].swipes.map((v) => v.text)).toEqual(["desktop", "phone"]);
      expect(merge(edited("desktop", 60, 70), both, chatStamps([edited("desktop", 60, 70)]))).toEqual(both);
    });
  });

  it("keeps this device's copy when neither says when it changed", () => {
    const { patch } = mergeLibrary(lib({ personas: [{ id: "p", name: "Mine" }] }), lib({ personas: [{ id: "p", name: "Theirs" }] }));
    expect(patch).toEqual({});
  });

  it("replaceLibrary is the library alone (settings go through syncSettings)", () => {
    const out = replaceLibrary({ ...lib({ chats: [{ id: "c" }] }), settings: { providers: [] } });
    expect(out.chats).toEqual([{ id: "c" }]);
    expect(out).not.toHaveProperty("settings");
  });

  it("uses the saved Bridge even when another provider is in use", () => {
    const or = newProvider("openrouter");
    const br = { ...newProvider("nova-bridge"), key: "k", base: "http://192.168.1.20:5005/v1" };
    const ep = syncEndpoint({ providers: [or, br], activeProvider: or.id });
    expect(ep).toMatchObject({ src: "nova-bridge", key: "k", base: "http://192.168.1.20:5005/v1" });
    expect(syncEndpoint({ providers: [or], activeProvider: or.id })).toBeNull();
  });
});

describe("syncing settings", () => {
  const bridgeHere = { ...newProvider("nova-bridge"), id: "br-phone", key: "phone-device-key", base: "http://192.168.1.20:5005/v1" };
  const bridgeThere = { ...newProvider("nova-bridge"), id: "br-pc", key: "", base: "http://127.0.0.1:5005/v1" };

  it("takes the copy's settings and response styles, keeps this device's Bridge, UI size and switches", () => {
    const here = { ...structuredClone(emptyData), settings: { ...emptyData.settings, providers: [bridgeHere], activeProvider: "br-phone", syncRev: 4, dailyBackup: true, customStyles: [{ id: "s-mine", name: "Mine" }] }, appearance: { ...emptyData.appearance, uiScale: 1.2 } };
    const or = { ...newProvider("openrouter"), id: "or", key: "sk-sent", model: "x/y:free" };
    const there = { ...structuredClone(emptyData), username: "Ana", settings: { ...emptyData.settings, providers: [or, bridgeThere], activeProvider: "br-pc", syncRev: 9, dailyBackup: false, stylePreset: "custom", customStyles: [{ id: "s-theirs", name: "Theirs" }], customStyleId: "s-theirs" }, appearance: { ...emptyData.appearance, skin: "aero", uiScale: 0.9 } };
    const out = applySync(here, there, "merge");
    expect(out.settings.providers.map((p) => p.id)).toEqual(["or", "br-phone"]);
    expect(out.settings.providers.find((p) => p.id === "br-phone").key).toBe("phone-device-key");
    expect(out.settings.providers.find((p) => p.id === "or").key).toBe("sk-sent");
    expect(out.settings.activeProvider).toBe("br-phone");
    expect(out.settings.syncRev).toBe(4);
    expect(out.settings.dailyBackup).toBe(true);
    expect(out.settings.customStyles.map((x) => x.id)).toEqual(["s-theirs", "s-mine"]);
    expect(out.settings.customStyleId).toBe("s-theirs");
    expect(out.appearance).toMatchObject({ skin: "aero", uiScale: 1.2 });
    expect(out.username).toBe("Ana");
    expect(applySync(here, there, "replace").settings.customStyles.map((x) => x.id)).toEqual(["s-theirs"]);
  });

  it("keeps what was changed here since the last sync, through every merge until it is sent", () => {
    const start = { ...structuredClone(emptyData), username: "Ana", settings: { ...emptyData.settings, bannedPhrases: "", temperature: 1, customStyles: [{ id: "s", name: "v1" }, { id: "t", name: "t1" }], quickReplies: [{ id: "q0" }] } };
    const here = { ...start, settings: { ...start.settings, ...syncNote(start) } };
    const set = (d, settings, more) => ({ ...d, ...more, settings: { ...d.settings, ...settings } });
    const phone = set(here, { bannedPhrases: "ozone", customStyles: [{ id: "s", name: "v2" }, { id: "t", name: "t1" }], quickReplies: [{ id: "q0" }, { id: "q1" }], authorNotePresets: [{ id: "n", name: "N", text: "x" }] }, { appearance: { ...start.appearance, accent: "#123456" } });
    const desktop = set(start, { temperature: 0.5, customStyles: [{ id: "s", name: "v1" }, { id: "t", name: "t2" }] });
    const check = (out) => {
      expect(out.settings).toMatchObject({ bannedPhrases: "ozone", temperature: 0.5 });
      expect(out.settings.customStyles.map((x) => x.name)).toEqual(["v2", "t2"]);
      expect(out.settings.quickReplies.map((x) => x.id)).toEqual(["q0", "q1"]);
      expect(out.settings.authorNotePresets).toHaveLength(1);
      expect(out.appearance.accent).toBe("#123456");
    };
    const once = { ...phone, ...applySync(phone, desktop, "merge") };
    check(once);
    check(applySync(once, desktop, "merge"));
    /* sent: from then on the copy's newer value counts */
    const sent = set(once, syncNote(once));
    expect(applySync(sent, set(once, { bannedPhrases: "tapestry" }), "merge").settings.bannedPhrases).toBe("tapestry");
    expect(applySync(phone, desktop, "replace").settings).toMatchObject({ bannedPhrases: "", temperature: 0.5 });
    /* an entry saved later wins, whichever device it is on */
    const styled = (updatedAt, name) => set(start, { customStyles: [{ id: "s", name, updatedAt }] });
    expect(applySync(styled(5, "mine"), styled(3, "theirs")).settings.customStyles[0].name).toBe("mine");
    expect(applySync(styled(3, "mine"), styled(5, "theirs")).settings.customStyles[0].name).toBe("theirs");
    /* no key ends up in the note */
    expect(JSON.stringify(syncNote(set(start, { providers: [{ id: "or", key: "sk-secret" }] })))).not.toContain("sk-secret");
  });

  it("never blanks a key the copy was sent without", () => {
    const mine = { providers: [{ ...newProvider("openrouter"), id: "or", key: "sk-local" }], activeProvider: "or", voice: { key: "voice-local", on: true } };
    const theirs = { providers: [{ ...newProvider("openrouter"), id: "or", key: "", model: "new/model" }], activeProvider: "or", voice: { key: "", on: false } };
    const out = syncSettings(mine, theirs);
    expect(out.providers[0]).toMatchObject({ key: "sk-local", model: "new/model" });
    expect(out.voice).toEqual({ key: "voice-local", on: false });
    /* a list in another order: each key goes back to its own entry */
    const lists = syncSettings(
      { ...mine, servers: [{ id: "a", key: "key-a" }, { id: "b", key: "key-b" }] },
      { ...theirs, servers: [{ id: "b", key: "" }, { id: "new", key: "" }] },
    );
    expect(lists.servers).toEqual([{ id: "b", key: "key-b" }, { id: "new", key: "" }]);
  });

  it("travels as the same file Back up now writes, keys only when asked", () => {
    const state = { ...structuredClone(emptyData), settings: { ...emptyData.settings, providers: [{ ...newProvider("openrouter"), id: "or", key: "sk-1" }], customStyles: [{ id: "s", name: "Style" }] } };
    const without = readBackup([...backupParts(state, "1.0.0")].join("")).state;
    const withKeys = readBackup([...backupParts(state, "1.0.0", { includeCredentials: true })].join("")).state;
    expect(without.settings.customStyles[0].name).toBe("Style");
    expect(without.settings.providers.find((p) => p.id === "or").key).toBe("");
    expect(withKeys.settings.providers.find((p) => p.id === "or").key).toBe("sk-1");
  });
});
