import { describe, expect, it } from "vitest";
import { pinOf, pinned, setPin, togglePin, withPin, writeSettings } from "../src/lib/pins.js";

const chat = { id: "h", kind: "character", characterId: "c" };
const base = () => ({
  chats: [chat, { id: "h2", kind: "character", characterId: "other" }],
  characters: [{ id: "c", name: "Mira" }, { id: "other", name: "Bo" }],
  universes: [],
  settings: { activeProvider: "a", providers: [{ id: "a", model: "a1" }, { id: "b", model: "b1" }], stylePreset: "nova", customStyleId: "", customStyles: [{ id: "s", name: "S" }] },
});

describe("a character's own model and instructions", () => {
  it("changes nothing when nothing is pinned", () => {
    const d = base();
    expect(withPin(d, "h")).toBe(d);
  });

  it("answers only that character's chats with it", () => {
    const d = setPin(base(), chat, { model: { providerId: "b", model: "b9" }, style: { stylePreset: "custom", customStyleId: "s" } });
    const s = withPin(d, "h").settings;
    expect(s).toMatchObject({ activeProvider: "b", stylePreset: "custom", customStyleId: "s" });
    expect(s.providers[1].model).toBe("b9");
    expect(withPin(d, "h2").settings).toBe(d.settings);
  });

  it("ignores a pin whose provider or prompt is gone", () => {
    const d = setPin(base(), chat, { model: { providerId: "zz", model: "x" }, style: { stylePreset: "custom", customStyleId: "zz" } });
    expect(withPin(d, "h").settings).toBe(d.settings);
  });

  it("writes what is picked in the chat to the pin and leaves the app's choice", () => {
    let d = togglePin(base(), chat, "model");
    expect(pinned(d.settings, pinOf(d, chat))).toEqual({ model: true, style: false });
    const seen = withPin(d, "h").settings;
    d = writeSettings(d, chat, { ...seen, activeProvider: "b", stylePreset: "plain", providers: seen.providers.map((p) => (p.id === "b" ? { ...p, model: "b2", key: "k" } : p)) });
    expect(pinOf(d, chat)).toEqual({ model: { providerId: "b", model: "b2" } });
    expect(d.settings).toMatchObject({ activeProvider: "a", stylePreset: "plain" });
    expect(d.settings.providers[1]).toEqual({ id: "b", model: "b1", key: "k" });
    d = togglePin(d, chat, "model");
    expect(d.characters[0]).toEqual({ id: "c", name: "Mira" });
  });
});
