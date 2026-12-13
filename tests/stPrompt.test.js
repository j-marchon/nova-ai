import { describe, expect, it } from "vitest";
import { buildStMessages, injectAtDepth, postProcess, squashSystem } from "../src/lib/stPrompt.js";
import { stPresetJson, stPresetOf } from "../src/lib/tavern.js";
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
    expect(roles(m).slice(-3)).toEqual(["system:Gate.", "assistant:She", "system:[Go on from: She]"]);
    expect(roles(m)).not.toContain("assistant:Think.");
  });

  it("ends Impersonate with the preset's line and the idea, and a Claude reply with the prefill", () => {
    expect(roles(buildStMessages({ st: preset, fill, history, mode: "impersonate", direction: "a joke" })).at(-1)).toBe("system:[Write as Ana.]\nBuild it from this idea: a joke");
    expect(roles(buildStMessages({ st: preset, fill, history, prefill: true })).at(-1)).toBe("assistant:Sure:");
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
  it("strict opens the chat with a user turn", () => expect(postProcess(msgs, "strict")[1]).toEqual({ role: "user", content: "[Start a new chat]" }));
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
    expect(r.stop).toEqual(["<|im_end|>", "<|im_start|>user", "\nAna:"]);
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
