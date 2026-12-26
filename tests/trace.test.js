import { describe, expect, it } from "vitest";
import { buildApiMessages } from "../src/lib/prompt.js";
import { emptyData } from "../src/lib/data.js";
import { CONVERSATION, addUsage, firstChange, noteRequest, noteUsage, requestsOf, segmentsOf, tracer, varDiff } from "../src/lib/trace.js";
import { addSwipe, editMessage, showSwipe } from "../src/lib/swipes.js";

const args = (settings = {}) => ({
  character: { id: "c", name: "Mira", description: "A tall botanist who keeps {{user}} at a distance.", personality: "Dry, patient and very hard to impress.", greetings: [] },
  persona: { name: "Sam", description: "A courier with a broken compass." },
  userName: "Sam",
  lorebooks: [{ id: "b", name: "Town", entries: [{ id: "e", comment: "Harbour", keys: ["harbour"], content: "The harbour freezes over every single winter.", enabled: true }] }],
  history: [{ id: "1", role: "user", content: "Let us walk down to the harbour today." }, { id: "2", role: "assistant", content: "She folds her map and follows without a word." }, { id: "3", role: "user", content: "Is the harbour always this quiet?" }],
  authorsNote: { text: "Keep the snow falling in every scene.", depth: 1, role: "system" },
  settings: { ...emptyData.settings, ...settings },
});
const st = { stylePreset: "custom", customStyleId: "p", customStyles: [{ id: "p", name: "Old Oak", prompt: "x", st: { order: null, options: {}, blocks: [
  { id: "main", name: "Main rule", role: "system", content: "Write the next part as {{char}} and nobody else.", enabled: true },
] } }] };

const traced = (a) => {
  const t = tracer(a);
  const messages = buildApiMessages({ ...a, onPart: t.onPart });
  return { messages, parts: t.parts };
};

describe("trace", () => {
  it("leaves what is sent exactly as it was", () => {
    for (const s of [{}, st]) expect(traced(args(s)).messages).toEqual(buildApiMessages(args(s)));
  });

  it("names where each piece came from, and loses no text", () => {
    const record = traced(args());
    const segments = segmentsOf(record);
    const labels = segments.map((s) => s.label);
    for (const l of ["Mira: description", "Mira: personality", "You: Sam", "Lorebook: Harbour", "Author's note", CONVERSATION]) expect(labels).toContain(l);
    expect(segments.find((s) => s.label === "Mira: description").text).toContain("keeps Sam at a distance");
    const bare = (s) => s.replace(/\s/g, "");
    expect(bare(segments.map((s) => s.text).join(""))).toBe(bare(record.messages.map((m) => m.content).join("")));
  });

  it("finds where a prompt first changed", () => {
    const before = traced(args());
    expect(firstChange(null, before)).toBe(null);
    expect(firstChange(before, traced(args()))).toMatchObject({ same: true });
    const a = args();
    a.lorebooks[0].entries[0].content = "The harbour burned down long before anyone here was born.";
    expect(firstChange(before, traced(a)).label).toBe("Lorebook: Harbour");
  });

  it("keeps a few requests per chat, with what each took", () => {
    for (let i = 0; i < 6; i++) noteRequest("chat", { messages: [{ role: "user", content: `n${i}` }], parts: [], model: "m", provider: "p", kind: "Reply" });
    const last = requestsOf("chat").at(-1);
    noteUsage("chat", last.id, { in: 5 });
    expect(requestsOf("chat").length).toBe(4);
    expect(requestsOf("chat").at(-1)).toMatchObject({ usage: { in: 5 }, messages: [{ content: "n5" }] });
  });

  it("adds up usage without inventing what was not reported", () => {
    expect(addUsage({ in: 1, ms: 5 }, { in: 2, cost: 0.1, ms: 5 })).toEqual({ in: 3, cost: 0.1, ms: 10 });
    expect(addUsage(null, { in: 1 })).toEqual({ in: 1 });
  });

  it("says which variables changed", () => {
    expect(varDiff({ hp: "3", gone: "x" }, { hp: "2", gold: "5" })).toEqual({ hp: ["3", "2"], gone: ["x", null], gold: [null, "5"] });
    expect(varDiff({ hp: "3" }, { hp: "3" })).toBe(null);
  });

  it("keeps each version's own usage", () => {
    const two = addSwipe({ id: "m", content: "one", usage: { in: 1 } }, "two", null, { usage: { in: 2 } });
    expect(two.usage).toEqual({ in: 2 });
    expect(showSwipe(two, 0).usage).toEqual({ in: 1 });
    expect(showSwipe(editMessage(two, "two more", { usage: { in: 9 } }), 1).usage).toEqual({ in: 9 });
  });
});
