import { describe, expect, it } from "vitest";
import { STORY_WINDOW, cleanChunk, joinChunk, normalizeStory, storyRequest, wordCount } from "../src/lib/storyMode.js";

describe("storyRequest", () => {
  it("a blank story sends only the text and the co-writer rules", () => {
    const r = storyRequest({ text: "The rain had not stopped for" });
    expect(r.system).not.toContain("[About this story");
    expect(r.system).toMatch(/Continue the text exactly where it stops, mid-sentence/);
    expect(r.system).toMatch(/never use em-dashes/);
    expect(r.user).toContain("[The text so far]\nThe rain had not stopped for");
    expect(r.user).not.toContain("Author's note");
    expect(r.maxTokens).toBe(200);
    expect(r.temperature).toBe(0.9);
  });
  it("the premise is in the system prompt; the author's note sits after the text, before the last line", () => {
    const r = storyRequest({ premise: "A noir set in 1940s Lisbon.", authorsNote: "Someone knocks.", text: "Rui poured the wine.", settings: { length: 400, temperature: 1.2 } });
    expect(r.system).toContain("[About this story, always true]\nA noir set in 1940s Lisbon.");
    const note = r.user.indexOf("[Author's note for what comes next: Someone knocks.]");
    expect(note).toBeGreaterThan(r.user.indexOf("Rui poured the wine."));
    expect(r.user.trim().endsWith("Continue from the last character of the text.")).toBe(true);
    expect([r.maxTokens, r.temperature]).toEqual([400, 1.2]);
  });
  it("sends only the last STORY_WINDOW characters of a long document", () => {
    const text = "a".repeat(STORY_WINDOW) + "THE END";
    const r = storyRequest({ text });
    expect(r.user).toContain("its latest part");
    expect(r.user).toContain("THE END");
    expect(r.user.length).toBeLessThan(STORY_WINDOW + 300);
  });
  it("an empty document asks for a beginning; a suggestion asks for a few words", () => {
    expect(storyRequest({}).user).toContain("[The text is empty. Begin a story.]");
    const s = storyRequest({ text: "Hi", settings: { length: 400 } }, { suggest: true });
    expect(s.maxTokens).toBe(30);
    expect(s.system).toMatch(/next few words/);
  });
});

describe("story text", () => {
  it("normalizeStory fills fields and clamps settings; the opening seeds the text", () => {
    const s = normalizeStory({ name: "X", opening: "Once.", settings: { length: 999, temperature: "hot", suggest: 1 } });
    expect(s.text).toBe("Once.");
    expect(s.settings).toEqual({ length: 200, temperature: 0.9, autoContinue: 0, suggest: false, textSize: 16 });
    expect(normalizeStory({ settings: { textSize: 99 } }).settings.textSize).toBe(26);
    expect(s.id).toBeTruthy();
    expect(normalizeStory({ text: "", opening: "Once." }).text).toBe("");
  });
  it("joinChunk keeps the model's spacing, adds one only after punctuation", () => {
    expect(joinChunk("She ran", " to the door")).toBe("She ran to the door");
    expect(joinChunk("She wa", "lked")).toBe("She walked");
    expect(joinChunk("She ran.", "Then")).toBe("She ran. Then");
    expect(joinChunk("", "Once")).toBe("Once");
  });
  it("cleanChunk drops em-dashes; wordCount counts words", () => {
    expect(cleanChunk("He paused — then left")).toBe("He paused, then left");
    expect(wordCount("  one two\nthree ")).toBe(3);
  });
});
