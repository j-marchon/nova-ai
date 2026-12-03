import { describe, expect, it } from "vitest";
import { STORY_MEMORY_STEP, STORY_WINDOW, cleanChunk, joinChunk, normalizeStory, storyMemoryRequest, storyMemoryStep, storyRequest, wordCount } from "../src/lib/storyMode.js";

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
  it("memory: text past the window is summarised in steps and the summary goes ahead of the text", () => {
    const text = ("word ".repeat(10) + "\n").repeat(500);
    expect(storyMemoryStep({ text: "short" }, "short")).toBeNull();
    const step = storyMemoryStep({}, text);
    expect(step.upTo).toBeLessThanOrEqual(text.length - STORY_WINDOW);
    expect(text.slice(0, step.upTo)).toBe(step.chunk);
    expect(storyMemoryStep({ summarizedTo: step.upTo }, text, 1)?.chunk.length ?? 0).toBeLessThan(STORY_MEMORY_STEP);
    const r = storyRequest({ summary: "Rui hid the ledger.", summarizedTo: step.upTo }, { text });
    expect(r.system).toContain("[The story so far, before the text below]\nRui hid the ledger.");
    expect(storyMemoryRequest("old", "new part").user).toMatch(/\[Memory so far\]\nold[\s\S]*new part/);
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
    expect(s.settings).toEqual({ length: 200, temperature: 0.9, autoContinue: 0, suggest: false, autoMemory: true, textSize: 16 });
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

import { exportStory, importStory, insertBreak, storyBlocks, toggleHeading, wrapSelection } from "../src/lib/storyMode.js";
import { removalPatch } from "../src/lib/removal.js";
import { newBook, newEntry } from "../src/lib/lore.js";

const book = newBook({ name: "World", entries: [
  newEntry({ keys: ["dragon"], content: "Dragons breathe frost here." }),
  newEntry({ constant: true, content: "The city is Lisbon." }),
] });

describe("story lorebooks", () => {
  it("sends always-on lore in the instructions and keyword lore only when the text names it", () => {
    const story = { text: "A quiet morning.", lorebookIds: [book.id] };
    const quiet = storyRequest(story, { books: [book], lore: {} });
    expect(quiet.system).toContain("The city is Lisbon.");
    expect(quiet.user).not.toContain("frost");
    const loud = storyRequest({ ...story, text: "Then the dragon came." }, { books: [book], lore: {} });
    expect(loud.user).toContain("Dragons breathe frost here.");
    expect(storyRequest(story, { books: [book], lore: { loreOn: false } }).system).not.toContain("Lisbon");
  });

  it("a deleted lorebook leaves the stories it was attached to", () => {
    const data = { lorebooks: [book], chats: [], stories: [normalizeStory({ lorebookIds: [book.id, "other"] })] };
    expect(removalPatch(data, "lorebooks", book.id).stories[0].lorebookIds).toEqual(["other"]);
  });
});

describe("story formatting", () => {
  it("reads headings, quotes, breaks and paragraphs", () => {
    const b = storyBlocks("# One\n\nShe ran.\nFast.\n\n* * *\n\n> a note\n> more");
    expect(b.map((x) => x.type)).toEqual(["h1", "p", "break", "quote"]);
    expect(b[3].text).toBe("a note\nmore");
  });

  it("wraps a selection, and unwraps it again", () => {
    const on = wrapSelection("a word here", 2, 6, "**");
    expect(on.text).toBe("a **word** here");
    expect(wrapSelection(on.text, on.from, on.to, "**").text).toBe("a word here");
    /* italic over bold adds to it, and comes off again leaving the bold */
    const both = wrapSelection(on.text, on.from, on.to, "*");
    expect(both.text).toBe("a ***word*** here");
    expect(wrapSelection(both.text, both.from, both.to, "*").text).toBe("a **word** here");
    expect(wrapSelection(both.text, both.from, both.to, "**").text).toBe("a *word* here");
  });

  it("toggles a heading and inserts a scene break", () => {
    expect(toggleHeading("x\ntitle\ny", 3).text).toBe("x\n# title\ny");
    expect(toggleHeading("# title", 3).text).toBe("title");
    expect(insertBreak("end.", 4).text).toBe("end.\n\n* * *\n\n");
  });
});

describe("story export and import", () => {
  const story = normalizeStory({ name: "The Lisbon job", premise: "Heist.", authorsNote: "Tense.", text: "# Part\n\nThey **ran**.", lorebookIds: [book.id] });

  it("round-trips Nova's own file with its lorebooks", () => {
    const f = exportStory(story, "nova", [book]);
    expect(f.name).toBe("The Lisbon job.nova-story.json");
    const back = importStory(f.data, f.name);
    expect(back.story.text).toBe(story.text);
    expect(back.story.id).not.toBe(story.id);
    expect(back.books[0].entries).toHaveLength(2);
    expect(back.story.lorebookIds).toEqual([back.books[0].id]);
  });

  it("reads a KoboldAI save: memory, author's note, actions and world info", () => {
    const k = JSON.stringify({ gamestarted: true, prompt: "Once.", memory: "Fantasy.", authorsnote: "Dark.", actions: [" Then", " more."], worldinfo: [{ key: "dragon, wyrm", content: "Big.", comment: "Dragons" }] });
    const r = importStory(k, "tale.json");
    expect(r.story).toMatchObject({ name: "tale", text: "Once. Then more.", premise: "Fantasy.", authorsNote: "Dark." });
    expect(r.books[0].entries[0].keys).toEqual(["dragon", "wyrm"]);
    expect(JSON.parse(exportStory(story, "kobold", [book]).data)).toMatchObject({ memory: "Heist.", authorsnote: "Tense.", prompt: story.text });
  });

  it("takes text and Markdown, with a # title as the name", () => {
    expect(importStory("# Night\n\nDark out.", "x.md").story).toMatchObject({ name: "Night", text: "Dark out." });
    expect(importStory("Just text.", "notes.txt").story.name).toBe("notes");
    expect(() => importStory("{ nope", "x.json")).toThrow();
    expect(exportStory(story, "html").data).toContain("<strong>ran</strong>");
  });
});
