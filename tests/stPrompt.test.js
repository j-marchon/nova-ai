import { describe, expect, it } from "vitest";
import { buildStMessages, exampleMessages, injectAtDepth, postProcess, squashSystem } from "../src/lib/stPrompt.js";
import { lorePlace } from "../src/lib/lore.js";
import { splitSystemAndTurns, toGeminiWebPrompt } from "../src/lib/subBridge.js";
import { stPresetJson, stPresetOf } from "../src/lib/tavern.js";
import { DEFAULT_PRESET } from "../src/lib/defaultPreset.js";
import { googleThinkingConfig, toAnthropicMessages, toGoogleContents } from "../src/lib/api.js";

const preset = stPresetOf({
  prompts: [
    { identifier: "main", role: "system", content: "Main." },
    { identifier: "charDescription", marker: true },
    { identifier: "chatHistory", marker: true },
    { identifier: "gate", role: "system", content: "Gate.", injection_position: 1, injection_depth: 0 },
    { identifier: "cot", role: "assistant", content: "Think.", injection_position: 1, injection_depth: 0, injection_trigger: ["normal"] },
  ],
  prompt_order: [{ character_id: 1, order: ["main", "charDescription", "chatHistory", "gate", "cot"].map((identifier) => ({ identifier, enabled: true })) }],
  new_chat_prompt: "[Start]",
  continue_nudge_prompt: "[Go on from: {{lastChatMessage}}]",
  impersonation_prompt: "[Write as {{user}}.]",
  assistant_prefill: "Sure:",
});
const fill = (t) => t.replace(/\{\{user\}\}/g, "Ana");
const history = [{ role: "assistant", content: "Hi." }, { role: "user", content: "Hello." }];
const roles = (m) => m.map((x) => `${x.role}:${x.content}`);

describe("SillyTavern's prompt, built its way", () => {
  it("keeps every block, switched off ones too, with role, depth and triggers", () => {
    expect(preset.blocks.map((b) => b.id)).toEqual(["main", "charDescription", "chatHistory", "gate", "cot"]);
    expect(preset.blocks.find((b) => b.id === "cot")).toMatchObject({ role: "assistant", depth: 0, triggers: ["normal"] });
    expect(preset.options.new_chat_prompt).toBe("[Start]");
  });

  it("reads back the same from its raw JSON in the editor", () => {
    const off = { ...preset, blocks: preset.blocks.map((b) => (b.id === "gate" ? { ...b, on: false } : b)), options: { ...preset.options, prompt_processing: "merge" } };
    expect(stPresetOf(JSON.parse(stPresetJson({ name: "P", st: off })))).toEqual(off);
  });

  it("lays out blocks, sections, the new-chat line and in-chat blocks", () => {
    const m = buildStMessages({ st: preset, fill, sections: { charDescription: "A thief." }, history });
    expect(roles(m)).toEqual(["system:Main.", "system:A thief.", "system:[Start]", "assistant:Hi.", "user:Hello.", "assistant:Think.", "system:Gate."]);
  });

  it("moves the reply being continued to the end with the nudge, and drops blocks for other kinds", () => {
    const m = buildStMessages({ st: preset, fill, history: [...history, { role: "assistant", content: "She" }], mode: "continue" });
    expect(roles(m).slice(-3)).toEqual(["system:Gate.", "assistant:She", "system:[Go on from: She ]"]);
    expect(roles(m)).not.toContain("assistant:Think.");
  });

  it("ends Impersonate with the preset's line and the idea, and a Claude reply with the prefill", () => {
    expect(roles(buildStMessages({ st: preset, fill, history, mode: "impersonate", direction: "a joke" })).at(-1)).toBe("system:[Write as Ana.]\nBuild it from this idea: a joke");
    expect(roles(buildStMessages({ st: preset, fill, history, prefill: true })).at(-1)).toBe("assistant:Sure:");
  });

  it("Nova's Default writes as the user without the reminder meant for the characters' replies", () => {
    const sent = (more) => roles(buildStMessages({ st: DEFAULT_PRESET.st, fill, history, ...more })).join("\n");
    const mine = sent({ mode: "impersonate", direction: "a joke" });
    expect(mine).toMatch(/write Ana's next turn[^\]]*\]\nBuild it from this idea: a joke$/);
    expect(mine).not.toContain("Continue the scene as");
    for (const more of [{}, { swipe: true }, { mode: "continue" }]) expect(sent(more)).toContain("Continue the scene as");
  });

  it("injects by depth, order and role exactly as SillyTavern does", () => {
    const h = ["a", "b", "c"].map((content) => ({ role: "user", content }));
    const out = injectAtDepth(h, [
      { depth: 0, role: "system", content: "s0" }, { depth: 0, role: "user", content: "u0" },
      { depth: 0, order: 50, role: "system", content: "low" }, { depth: 2, role: "assistant", content: "d2" },
    ]);
    expect(out.map((x) => x.content)).toEqual(["a", "d2", "b", "c", "low", "u0", "s0"]);
  });

  it("names speakers as the preset asks", () => {
    const named = { ...preset, options: { ...preset.options, names_behavior: 2 } };
    const m = buildStMessages({ st: named, fill, history: [{ role: "user", content: "Yo", name: "Ana" }] });
    expect(m.find((x) => x.role === "user").content).toBe("Ana: Yo");
  });

  it("squashes neighbouring system messages, keeping the new-chat line apart", () => {
    expect(squashSystem([{ role: "system", content: "a" }, { role: "system", content: "b" }, { role: "system", content: "c", keep: true }]).map((x) => x.content)).toEqual(["a\nb", "c"]);
  });
});

describe("prompt post-processing", () => {
  const msgs = [
    { role: "system", content: "A" }, { role: "system", content: "B" },
    { role: "assistant", content: "Hi", name: "Mira" }, { role: "user", content: "Yo" },
    { role: "system", content: "Note" }, { role: "assistant", content: "Think" },
  ];
  it("none sends it as built", () => expect(postProcess(msgs, "none")).toBe(msgs));
  it("merge joins neighbours", () => expect(postProcess(msgs, "merge").map((m) => m.role)).toEqual(["system", "assistant", "user", "system", "assistant"]));
  it("semi turns a later system message into the user's", () => {
    expect(roles(postProcess(msgs, "semi"))).toEqual(["system:A\n\nB", "assistant:Mira: Hi", "user:Yo\n\nNote", "assistant:Think"]);
  });
  it("strict opens the chat with a user turn", () => expect(postProcess(msgs, "strict")[1]).toEqual({ role: "user", content: "Let's get started." }));
  it("single sends one user message", () => expect(postProcess(msgs, "single").map((m) => m.role)).toEqual(["user"]));
});

describe("provider formats", () => {
  it("Gemini: the opening system messages are the instruction, the rest user and model turns", () => {
    const g = toGoogleContents([{ role: "system", content: "Be Mira." }, { role: "assistant", content: "Hi" }, { role: "system", content: "Note" }, { role: "user", content: "Yo" }], "gemini-3.5-pro");
    expect(g.system).toBe("Be Mira.");
    expect(g.contents).toEqual([{ role: "model", parts: [{ text: "Hi" }] }, { role: "user", parts: [{ text: "Note\n\nYo" }] }]);
    expect(toGoogleContents([{ role: "system", content: "Be Mira." }, { role: "user", content: "Yo" }], "gemma-4").system).toBe("");
  });

  it("Gemini thinking: the lowest it goes when off, only where the model takes it", () => {
    expect(googleThinkingConfig("gemini-2.5-flash", false)).toEqual({ includeThoughts: false, thinkingBudget: 0 });
    expect(googleThinkingConfig("gemini-3.5-pro", false)).toEqual({ includeThoughts: false, thinkingLevel: "low" });
    expect(googleThinkingConfig("gemini-flash-latest", true)).toEqual({ includeThoughts: true });
    expect(googleThinkingConfig("gemma-4-27b", true)).toBeNull();
  });

  it("Claude: a later system message stays where it is, and a prefill is kept where allowed", () => {
    const m = [{ role: "system", content: "Be Mira." }, { role: "user", content: "Yo" }, { role: "system", content: "Note" }, { role: "assistant", content: "Sure:" }];
    const old = toAnthropicMessages(m, "claude-3-7-sonnet", { prefill: true });
    expect(old.system).toBe("Be Mira.");
    expect(old.messages).toEqual([{ role: "user", content: "Yo\n\nNote" }, { role: "assistant", content: "Sure:" }]);
    expect(toAnthropicMessages(m, "claude-opus-5", { prefill: true }).messages.at(-1).role).toBe("user");
  });
});

import { INSTRUCT_TEMPLATES, instructFrom, renderInstruct } from "../src/lib/instruct.js";

describe("text completion", () => {
  it("writes the turns with the template and opens the model's turn", () => {
    const r = renderInstruct([{ role: "system", content: "S" }, { role: "user", content: "Yo" }], INSTRUCT_TEMPLATES[0], { user: "Ana" });
    expect(r.prompt).toBe("<|im_start|>system\nS<|im_end|>\n<|im_start|>user\nYo<|im_end|>\n<|im_start|>assistant\n");
    expect(r.stop).toEqual(["\nAna:", "<|im_end|>", "<|im_start|>user", "<|im_start|>assistant", "<|im_start|>system"]);
  });

  it("carries on inside a closing model turn (prefill, Continue)", () => {
    expect(renderInstruct([{ role: "user", content: "Yo" }, { role: "assistant", content: "She" }]).prompt.endsWith("<|im_start|>assistant\nShe")).toBe(true);
  });

  it("reads SillyTavern's instruct files, alone or in a master export", () => {
    const t = { name: "X", input_sequence: "<u>", output_sequence: "<a>", system_same_as_user: true, input_suffix: "</u>" };
    expect(instructFrom(JSON.stringify(t))).toMatchObject({ name: "X", system_sequence: "<u>", system_suffix: "</u>" });
    expect(instructFrom({ instruct: t }).name).toBe("X");
    expect(instructFrom("{}")).toBeNull();
  });
});

describe("as SillyTavern does it", () => {
  const withPost = stPresetOf({
    prompts: [
      { identifier: "main", role: "system", content: "Main." },
      { identifier: "chatHistory", marker: true },
      { identifier: "jailbreak", role: "system", content: "Post." },
      { identifier: "swipey", role: "system", content: "Swipe.", injection_position: 1, injection_depth: 0, injection_trigger: ["swipe"] },
    ],
    prompt_order: [{ order: ["main", "chatHistory", "jailbreak", "swipey"].map((identifier) => ({ identifier, enabled: true })) }],
    continue_nudge_prompt: "[Go on.]",
    assistant_prefill: "Sure:",
  });

  it("lets the card's own prompts stand in only where the preset has a block for them, switched on and not locked", () => {
    const card = { system: "Card says {{original}}", post: "Card post." };
    expect(roles(buildStMessages({ st: withPost, fill, history, card }))).toEqual(["system:Card says Main.", "system:[Start a new Chat]", "assistant:Hi.", "user:Hello.", "system:Card post."]);
    const noMain = { ...preset, blocks: preset.blocks.filter((b) => b.id !== "main") };
    expect(roles(buildStMessages({ st: noMain, fill, history, card })).join()).not.toMatch(/Card/);
    const locked = { ...withPost, blocks: withPost.blocks.map((b) => (b.id === "main" ? { ...b, locked: true } : b)) };
    expect(roles(buildStMessages({ st: locked, fill, history, card }))[0]).toBe("system:Main.");
    const off = { ...withPost, blocks: withPost.blocks.map((b) => (b.id === "jailbreak" ? { ...b, on: false } : b)) };
    expect(roles(buildStMessages({ st: off, fill, history, card })).join()).not.toMatch(/Card post/);
  });

  it("keeps a preset's forbid overrides and system prompt switch through the editor", () => {
    const p = stPresetOf({ prompts: [{ identifier: "main", content: "M", forbid_overrides: true }], use_sysprompt: false });
    expect(p.blocks[0].locked).toBe(true);
    expect(p.options.use_sysprompt).toBe(false);
    expect(stPresetOf(JSON.parse(stPresetJson({ name: "P", st: p })))).toEqual(p);
    expect(stPresetOf({ prompts: [], claude_use_sysprompt: true }).options.use_sysprompt).toBe(true);
  });

  it("continues after the post-history blocks, and Claude still gets the prefill", () => {
    const m = buildStMessages({ st: withPost, fill, history: [...history, { role: "assistant", content: "She" }], mode: "continue", prefill: true });
    expect(roles(m).slice(-4)).toEqual(["system:Post.", "assistant:She", "system:[Go on.]", "assistant:Sure:"]);
  });

  it("fires swipe blocks on swipes only", () => {
    expect(roles(buildStMessages({ st: withPost, fill, history }))).not.toContain("system:Swipe.");
    expect(roles(buildStMessages({ st: withPost, fill, history, swipe: true }))).toContain("system:Swipe.");
    const normalOnly = buildStMessages({ st: preset, fill, history, swipe: true });
    expect(roles(normalOnly)).not.toContain("assistant:Think.");
  });

  it("sends the prefill as the user's on Claude models that refuse one, and a preset's closing assistant block too", () => {
    expect(roles(buildStMessages({ st: withPost, fill, history, prefill: "user" })).at(-1)).toBe("user:Sure:");
    const cot = buildStMessages({ st: preset, fill, history: [...history, { role: "user", content: "Go" }], prefill: "user" });
    expect(roles(cot).slice(-2)).toEqual(["system:Gate.", "user:Sure:"]);
    const noPre = { blocks: preset.blocks.filter((b) => b.id !== "gate"), options: {} };
    expect(roles(buildStMessages({ st: noPre, fill, history, prefill: "user" })).at(-1)).toBe("user:Think.");
    expect(roles(buildStMessages({ st: preset, fill, history, prefill: "user" })).slice(-2)).toEqual(["system:Gate.", "user:Sure:"]);
    /* a reply from the chat stays the AI's */
    const plain = stPresetOf({ prompts: [{ identifier: "chatHistory", marker: true }] });
    expect(buildStMessages({ st: plain, fill, history: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], prefill: "user" }).at(-1).role).toBe("assistant");
  });

  it("continues with the nudge, not a prefill, on Claude models that refuse one", () => {
    const st = { ...withPost, options: { ...withPost.options, continue_prefill: true } };
    const m = buildStMessages({ st, fill, history: [...history, { role: "assistant", content: "She" }], mode: "continue", prefill: "user" });
    expect(roles(m).slice(-3)).toEqual(["assistant:She", "system:[Go on.]", "user:Sure:"]);
    expect(roles(buildStMessages({ st, fill, history: [...history, { role: "assistant", content: "She" }], mode: "continue", prefill: true })).at(-1)).toBe("assistant:Sure:\n\nShe");
  });

  it("splits example dialogue into one message per speaker, kept apart when squashed", () => {
    expect(exampleMessages("Ana: hi\nMira: hey\nstill Mira\nAna: bye", { user: "Ana", chars: ["Mira"] })).toEqual([
      { role: "system", name: "example_user", content: "Ana: hi" },
      { role: "system", name: "example_assistant", content: "Mira: hey\nstill Mira" },
      { role: "system", name: "example_user", content: "Ana: bye" },
    ]);
    expect(exampleMessages("Just prose.", { user: "Ana", chars: ["Mira"] })).toEqual([{ role: "system", content: "Just prose." }]);
    const st = stPresetOf({ prompts: [{ identifier: "dialogueExamples", marker: true }, { identifier: "chatHistory", marker: true }], squash_system_messages: true });
    const m = buildStMessages({ st, fill, sections: { dialogueExamples: "<START>\nAna: hi\nMira: hey" }, history, names: { user: "Ana", char: "Mira" } });
    expect(m.slice(0, 3).map((x) => x.name || x.content)).toEqual(["[Example Chat]", "example_user", "example_assistant"]);
  });
});

describe("where a lorebook entry goes", () => {
  it("reads SillyTavern's positions from World Info files and card books", () => {
    expect(lorePlace({ imported: {} }).where).toBe("before");
    expect(lorePlace({ imported: { position: 1 } }).where).toBe("after");
    expect(lorePlace({ imported: { position: 4, depth: 2, role: 1 } })).toEqual({ where: "depth", depth: 2, role: "user" });
    expect(lorePlace({ imported: { position: "after_char" } }).where).toBe("after");
    expect(lorePlace({ imported: { position: "before_char", extensions: { position: 3 } } }).where).toBe("anBottom");
  });
});

describe("names and the system field, per provider", () => {
  const named = [{ role: "system", content: "Be Mira." }, { role: "assistant", content: "Hi", name: "Mira" }, { role: "user", content: "Yo", name: "Ana" }];
  it("Claude and Gemini write the speaker into the text", () => {
    expect(toAnthropicMessages(named, "claude-opus-5").messages.map((m) => m.content)).toEqual(["(The scene begins.)", "Mira: Hi", "Ana: Yo"]);
    expect(toGoogleContents(named, "gemini-3.5-pro").contents.map((c) => c.parts[0].text)).toEqual(["Mira: Hi", "Ana: Yo"]);
  });
  it("with the preset's system prompt off, everything is the user's", () => {
    const c = toAnthropicMessages(named, "claude-opus-5", { useSystem: false });
    expect(c.system).toBe("");
    expect(c.messages[0]).toEqual({ role: "user", content: "Be Mira." });
    expect(toGoogleContents(named, "gemini-3.5-pro", { useSystem: false }).system).toBe("");
  });
  it("Gemini keeps one turn, and its newest Flash models get no closing model turn", () => {
    expect(toGoogleContents([{ role: "system", content: "Only." }], "gemini-3.5-pro")).toEqual({ contents: [{ role: "user", parts: [{ text: "Only." }] }], system: "" });
    const g = toGoogleContents([{ role: "user", content: "Yo" }, { role: "assistant", content: "She" }], "gemini-3.7-flash");
    expect(g.contents).toEqual([{ role: "user", parts: [{ text: "Yo\n\nShe" }] }]);
  });
  it("the Bridge reads a prompt as an API does: notes stay where they are and are nobody's line", () => {
    const msgs = [{ role: "system", content: "Be Mira." }, { role: "assistant", content: "Hi" }, { role: "user", content: "Yo" }, { role: "system", content: "[Note]" }];
    const s = splitSystemAndTurns(msgs);
    expect(s.systemPrompt).toBe("Be Mira.");
    expect(s.turns).toEqual([{ role: "assistant", content: "Hi" }, { role: "user", content: "Yo" }, { role: "user", content: "[Note]", note: true }]);
    const flat = toGeminiWebPrompt(msgs, { user: "Ana", char: "Mira" });
    expect(flat).toContain("Ana: Yo\n\n[Note]\n\n[Write Mira's");
  });
});

import { buildApiMessages } from "../src/lib/prompt.js";
import { emptyData } from "../src/lib/data.js";

describe("the cards inside a preset kept whole", () => {
  const mira = { id: "c1", name: "Mira", description: "A thief.", personality: "wry", scenario: "A heist.", systemPrompt: "{{original}}\nRun a heist game.", postHistoryInstructions: "Keep {{char}} sarcastic." };
  const tom = { id: "c2", name: "Tom", description: "A guard.", systemPrompt: "{{char}} never lies.", postHistoryInstructions: "{{char}} is brief." };
  const onDefault = { ...emptyData.settings, memoryOn: false, stylePreset: "custom", customStyleId: DEFAULT_PRESET.id };
  const build = (extra = {}) => buildApiMessages({ character: mira, username: "Ana", persona: { name: "Ana", description: "{{user}} is tall." }, history, settings: onDefault, ...extra });
  const textOf = (m) => m.map((x) => x.content).join("\n---\n");
  const count = (s, t) => s.split(t).length - 1;
  const imported = (o) => ({ ...emptyData.settings, memoryOn: false, stylePreset: "custom", customStyleId: "p", customStyles: [{ id: "p", name: "P", text: "", st: stPresetOf(o) }] });

  it("Default sends the card's own instructions, once each", () => {
    const all = textOf(build());
    expect(count(all, "Run a heist game.")).toBe(1);
    expect(count(all, "Keep Mira sarcastic.")).toBe(1);
    expect(all.indexOf("Keep Mira sarcastic.")).toBeGreaterThan(all.indexOf("Hello."));
    expect(all).not.toContain("{{original}}");
  });
  it("Default sends every linked card's, by its own name", () => {
    const all = textOf(build({ ensemble: [tom] }));
    for (const t of ["Run a heist game.", "Tom never lies.", "Keep Mira sarcastic.", "Tom is brief."]) expect(count(all, t)).toBe(1);
  });
  it("sends none of it with card instructions off", () => {
    const all = textOf(build({ settings: { ...onDefault, cardInstructions: false } }));
    expect(all).not.toContain("Run a heist game.");
    expect(all).not.toContain("sarcastic");
  });
  it("Default says which text is whose, and heads nothing empty", () => {
    const all = textOf(build());
    expect(all).toContain("[About Ana]\nAna is tall.");
    expect(all).toContain("[Mira]\nA thief.");
    expect(all).toContain("[Personality]\nwry");
    expect(all).toContain("[Scenario]\nA heist.");
    const bare = textOf(build({ character: { id: "c3", name: "Bo", description: "Kind." }, persona: null }));
    for (const h of ["[About", "[Personality]", "[Scenario]"]) expect(bare).not.toContain(h);
  });
  it("an imported preset keeps {{original}} and gets no headings", () => {
    const all = textOf(build({ settings: imported({ prompts: [
      { identifier: "main", name: "Main", role: "system", content: "Main rules." },
      { identifier: "charDescription", name: "Char", marker: true },
      { identifier: "chatHistory", name: "Chat", marker: true },
      { identifier: "jailbreak", name: "Post", role: "system", content: "Post rules." },
    ], prompt_order: [{ character_id: 100001, order: ["main", "charDescription", "chatHistory", "jailbreak"].map((identifier) => ({ identifier, enabled: true })) }] }) }));
    expect(all).toContain("Main rules.\nRun a heist game.");
    expect(all).not.toContain("[Mira]");
  });
  it("{{group}} is everyone in the chat", () => {
    const all = textOf(build({ character: { ...mira, description: "With {{group}}." }, ensemble: [tom] }));
    expect(all).toContain("With Mira, Tom.");
  });
});
