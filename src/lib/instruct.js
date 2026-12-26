/* ---------- text completion ----------

   SillyTavern's other kind of connection. A chat-completion server takes a
   list of messages and applies the model's chat template itself; a
   text-completion server (KoboldCpp, llama.cpp, TabbyAPI, text-generation-
   webui, vLLM all have /v1/completions) takes one string, and the app
   writes the template. That is what an instruct template is: the markers
   that go around each turn, and where the model should stop.

   Nova builds the same messages either way (prompt.js, stPrompt.js), then
   renderInstruct lays them out with the picked template. The templates
   below are SillyTavern's own for the families people run locally; any
   instruct file exported from SillyTavern can be loaded in their place. */

export const INSTRUCT_TEMPLATES = [
  {
    name: "ChatML",
    system_sequence: "<|im_start|>system\n", system_suffix: "<|im_end|>\n",
    input_sequence: "<|im_start|>user\n", input_suffix: "<|im_end|>\n",
    output_sequence: "<|im_start|>assistant\n", output_suffix: "<|im_end|>\n",
    stop_sequence: "<|im_end|>",
  },
  {
    /* ChatML with the thinking switch of Qwen 3.5 and later (their chat
       template's enable_thinking): off is an empty thought before the reply */
    name: "Qwen",
    system_sequence: "<|im_start|>system\n", system_suffix: "<|im_end|>\n",
    input_sequence: "<|im_start|>user\n", input_suffix: "<|im_end|>\n",
    output_sequence: "<|im_start|>assistant\n", output_suffix: "<|im_end|>\n",
    stop_sequence: "<|im_end|>",
    reasoning_on: "<think>\n", reasoning_off: "<think>\n\n</think>\n\n",
  },
  {
    /* Meta's Muse Glimmer: a reply is a message addressed to the user; its
       thinking would be a separate one addressed to itself, which this skips */
    name: "Muse",
    system_sequence: "<|start|>system<|message|>", system_suffix: "<|eot|>",
    input_sequence: "<|start|>user<|message|>", input_suffix: "<|eot|>",
    output_sequence: "<|start|>assistant to=user<|message|>", output_suffix: "<|eot|>",
    stop_sequence: "<|eot|>",
  },
  {
    name: "Llama 3",
    system_sequence: "<|start_header_id|>system<|end_header_id|>\n\n", system_suffix: "<|eot_id|>",
    input_sequence: "<|start_header_id|>user<|end_header_id|>\n\n", input_suffix: "<|eot_id|>",
    output_sequence: "<|start_header_id|>assistant<|end_header_id|>\n\n", output_suffix: "<|eot_id|>",
    stop_sequence: "<|eot_id|>", story_prefix: "<|begin_of_text|>",
  },
  {
    name: "Mistral V7",
    system_sequence: "[SYSTEM_PROMPT]", system_suffix: "[/SYSTEM_PROMPT]",
    input_sequence: "[INST]", input_suffix: "[/INST]",
    output_sequence: "", output_suffix: "</s>",
    stop_sequence: "</s>",
  },
  {
    /* GLM-4.5 and later: the next turn's marker is what ends a turn */
    name: "GLM-4",
    system_sequence: "<|system|>\n", system_suffix: "",
    input_sequence: "<|user|>\n", input_suffix: "",
    output_sequence: "<|assistant|>\n", output_suffix: "",
    stop_sequence: "<|user|>", story_prefix: "[gMASK]<sop>",
    reasoning_on: "<think>", reasoning_off: "<think></think>\n",
  },
  {
    name: "Gemma 4",
    system_sequence: "<|turn>system\n", system_suffix: "<turn|>\n",
    input_sequence: "<|turn>user\n", input_suffix: "<turn|>\n",
    output_sequence: "<|turn>model\n", output_suffix: "<turn|>\n",
    stop_sequence: "<turn|>",
    /* KoboldCpp's Gemma 4 adapters: thinking opens the thought channel, off
       closes it before the reply, so the model never spends tokens on it */
    reasoning_on: "<|think|><|channel>thought", reasoning_off: "<|channel>thought\n<channel|>",
  },
  {
    name: "Gemma",
    system_sequence: "<start_of_turn>user\n", system_suffix: "<end_of_turn>\n",
    input_sequence: "<start_of_turn>user\n", input_suffix: "<end_of_turn>\n",
    output_sequence: "<start_of_turn>model\n", output_suffix: "<end_of_turn>\n",
    stop_sequence: "<end_of_turn>",
  },
  {
    name: "Alpaca",
    system_sequence: "", system_suffix: "\n\n",
    input_sequence: "### Instruction:\n", input_suffix: "\n\n",
    output_sequence: "### Response:\n", output_suffix: "\n\n",
    stop_sequence: "",
  },
];

const FIELDS = ["system_sequence", "system_suffix", "input_sequence", "input_suffix", "output_sequence", "output_suffix", "last_output_sequence", "first_output_sequence", "stop_sequence", "story_prefix", "reasoning_on", "reasoning_off"];

/* An instruct template exported from SillyTavern (alone, or inside a
   "master export" beside its context and system prompt), or null. */
export function instructFrom(raw) {
  let json = raw;
  if (typeof raw === "string") {
    try { json = JSON.parse(raw.replace(/^﻿/, "")); } catch { return null; }
  }
  const t = json?.instruct && typeof json.instruct === "object" ? json.instruct : json;
  if (!t || typeof t !== "object" || typeof t.input_sequence !== "string" || typeof t.output_sequence !== "string") return null;
  const out = { name: String(t.name || "Imported template") };
  for (const k of FIELDS) if (typeof t[k] === "string") out[k] = t[k];
  /* the template's own switch: system text sent as the user's */
  if (t.system_same_as_user) { out.system_sequence = t.input_sequence; out.system_suffix = t.input_suffix ?? ""; }
  if (t.sequences_as_stop_strings === false) out.sequences_as_stop_strings = false;
  return out;
}

export const templateOf = (p) => (p?.instruct && typeof p.instruct === "object" ? p.instruct : INSTRUCT_TEMPLATES[0]);

/* Whether a template can turn the model's thinking on and off. */
export const canThink = (tpl) => !!tpl?.reasoning_on;

/* The prompt string and the stop strings for `messages`, ending on the
   start of the model's turn (or inside it, when the last message is the
   model's own, as a prefill or a Continue). With a template that has a
   thinking switch, a new turn opens with it set by `thinking`; `inThought`
   says the reply starts inside the thought. */
export function renderInstruct(messages, tpl = INSTRUCT_TEMPLATES[0], names = {}, { thinking = false } = {}) {
  const seq = { system: [tpl.system_sequence ?? "", tpl.system_suffix ?? ""], user: [tpl.input_sequence ?? "", tpl.input_suffix ?? ""], assistant: [tpl.output_sequence ?? "", tpl.output_suffix ?? ""] };
  const list = messages.filter((m) => String(m.content ?? "").trim() || m === messages.at(-1));
  const lastIsModel = list.at(-1)?.role === "assistant";
  let out = tpl.story_prefix || "";
  let firstOut = true;
  list.forEach((m, i) => {
    const role = seq[m.role] ? m.role : "user";
    let text = typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((p) => p?.text || "").join("") : String(m.content ?? "");
    /* a text prompt carries no pictures: each is named, as for a model that cannot see */
    if (m.images?.length) text = [text, ...m.images.map((img) => `[Attached image: ${typeof img === "string" ? "image" : img.name || "image"}]`)].filter(Boolean).join("\n");
    let [open, close] = seq[role];
    if (role === "assistant" && firstOut && tpl.first_output_sequence) open = tpl.first_output_sequence;
    if (role === "assistant") firstOut = false;
    const prefilling = i === list.length - 1 && lastIsModel;
    if (prefilling && tpl.last_output_sequence) open = tpl.last_output_sequence;
    /* a reply already begun is past its thought: the same empty one as when it was started */
    out += open + (prefilling ? tpl.reasoning_off || "" : "") + text + (prefilling ? "" : close);
  });
  let inThought = false;
  if (!lastIsModel) {
    out += tpl.last_output_sequence || tpl.output_sequence || "";
    if (thinking && tpl.reasoning_on) { out += tpl.reasoning_on; inThought = true; }
    else if (tpl.reasoning_off) out += tpl.reasoning_off;
  }
  /* SillyTavern's stop strings (getStoppingStrings): the user's name line,
     then every turn marker, each line of it on its own, unless the template
     turns "sequences as stop strings" off */
  const seqs = tpl.sequences_as_stop_strings === false ? [tpl.stop_sequence]
    : [tpl.stop_sequence, tpl.input_sequence, tpl.output_sequence, tpl.first_output_sequence, tpl.last_output_sequence, tpl.system_sequence];
  const stop = [names.user ? `\n${names.user}:` : "", ...seqs.filter(Boolean).join("\n").split("\n")].filter((s) => s && s.trim());
  return { prompt: out, stop: [...new Set(stop)], inThought };
}
