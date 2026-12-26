/* The shell's own logic: what a search finds first, which key is which, and
   what a list says about a chat. */
import { describe, expect, it } from "vitest";
import { keyMatches, rank } from "../src/lib/command.js";
import { dayOf, describer, timeOf } from "../src/components/shell/chats.js";

const key = (k, more = {}) => ({ key: k, code: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });

describe("the command menu", () => {
  it("finds by the start of any word, the name before other words, accents or not", () => {
    expect(rank("van", "Mira Vance")).toBeGreaterThanOrEqual(0);
    expect(rank("ance", "Mira Vance")).toBe(-1);
    expect(rank("joao", "João")).toBeGreaterThanOrEqual(0);
    expect(rank("theme", "Look", "theme skin")).toBeGreaterThan(rank("look", "Look", "theme skin"));
  });
});

describe("keys", () => {
  it("takes Ctrl with the key alone, never AltGr", () => {
    expect(keyMatches("mod+k", key("k", { ctrlKey: true }))).toBe(true);
    expect(keyMatches("mod+k", key("k"))).toBe(false);
    expect(keyMatches("mod+k", key("K", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(keyMatches("mod+2", key("2", { ctrlKey: true, altKey: true }))).toBe(false);
    expect(keyMatches("alt+ArrowUp", key("ArrowUp", { altKey: true }))).toBe(true);
  });
  it("finds / behind Shift, and a digit on a French keyboard", () => {
    expect(keyMatches("mod+/", key("/", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(keyMatches("mod+1", key("&", { code: "Digit1", ctrlKey: true }))).toBe(true);
  });
});

describe("what a list says about a chat", () => {
  it("gives the hour today, the day this week, then the date", () => {
    const now = new Date(2026, 11, 25, 15, 0).getTime();
    expect(timeOf(new Date(2026, 11, 25, 14, 2).getTime(), now)).toBe("14:02");
    expect(timeOf(new Date(2026, 11, 22, 23, 59).getTime(), now)).toBe("Tue");
    expect(timeOf(new Date(2026, 11, 3).getTime(), now)).toBe("3 Dec");
    expect(timeOf(new Date(2024, 11, 3).getTime(), now)).toBe("3 Dec 2024");
  });
  it("names a chat by its title or its character, and shows its last line as plain text", () => {
    const about = describer({ characters: [{ id: "c", name: "Mira" }], universes: [] });
    const chat = { characterId: "c", messages: [{ role: "user", content: "*waves*\n**Hello** <b>you</b>" }] };
    expect(about(chat)).toMatchObject({ name: "Mira", line: "You: waves Hello you" });
    expect(about({ ...chat, title: "The vault" }).name).toBe("The vault");
    expect(about({ characterId: "gone", messages: [] })).toMatchObject({ name: "Deleted character", line: "Empty chat" });
  });
});

describe("the headings chats stand under", () => {
  it("goes by calendar day, not by 24 hours", () => {
    const now = new Date(2026, 6, 15, 1, 0).getTime(), on = (d, h = 12) => new Date(2026, 6, d, h).getTime();
    expect([dayOf(now, now), dayOf(on(14, 23), now), dayOf(on(10), now), dayOf(new Date(2026, 5, 25).getTime(), now), dayOf(0, now)])
      .toEqual(["Today", "Yesterday", "This week", "This month", "Older"]);
  });
});
