import { rank } from "../../lib/command.js";

/* Every setting the search box knows: the words on its row exactly as the
   section draws them (tests/settingsFind.test.jsx holds them equal), then
   other words people use for it. */
const INDEX = {
  connection: [
    ["Model", "llm ai temperature thinking reasoning"], ["Providers", "api key openrouter google openai anthropic address koboldcpp lm studio ollama llama.cpp local server"],
    ["Fallback", "backup model fails error refuse"], ["Subscriptions", "nova bridge claude chatgpt gemini subscription pair computer tailscale"],
    ["Models used", "roles writer"], ["Pictures", "image generation"], ["Voice", "speech tts read aloud"], ["Usage", "tokens cost spend limits money"],
  ],
  writing: [
    ["Reply style", "prompt preset length instructions generation"], ["Use card instructions", "system prompt post history"], ["Banned phrases", "slop words blocked"],
    ["Context window", "history tokens memory length"], ["Story summary", "memory note"], ["Scene tracker", "scope who where when"], ["Recall", "rag memory older messages"],
    ["Lorebooks", "world info lore"], ["Keyword search depth", "lore scan"], ["Recursive scan", "lore"], ["Lore budget per reply", "tokens lore"],
    ["Translate into", "language translation"], ["Translate new replies", "language translation automatic"],
    ["Read aloud", "speech tts voice"], ["Voice from", "speech tts engine"], ["Speech rate", "speed voice"], ["Dialogue only", "voice narration"],
  ],
  chats: [
    ["Phone in chats", "messages murmur social gallery"], ["Show what the AI is doing", "activity thinking status"], ["One colour per character", "names speech group"],
    ["Bubble width", "aligned full bubbles messages"], ["Text size in chats", "font bigger smaller bubble"],
  ],
  look: [
    ["Theme", "dark light mode auto night"], ["Colour from the character", "accent key light tint"], ["Skin", "aero holo nova appearance"], ["Background", "wallpaper scene picture"],
    ["Reading font", "typeface serif book literata archivo"], ["Size", "interface scale zoom text bigger smaller ui"], ["Motion", "animation calm reduce effects"], ["Skin background in chats", "wallpaper"], ["App icon", "launcher logo"],
  ],
  data: [
    ["Backup", "export restore import save file"], ["Daily backup", "automatic export"], ["Include API keys and credentials", "backup secrets"], ["Include skins", "backup"],
    ["Sync", "bridge devices send get"], ["Privacy and local data", "policy storage"], ["Clear all chats", "delete remove erase history"],
  ],
  about: [
    ["Updates", "version release new download"], ["Check for updates", "automatic version"], ["Support Nova on Ko-fi", "donate money tip"], ["Getting started", "guide help tutorial"], ["Nova Bridge help", "guide"],
    ["Slash commands", "/ help"], ["Mouse and typing", "keys gestures"], ["Keyboard shortcuts", "keys hotkeys"], ["Export diagnostics", "log bug report problem"], ["What is new", "changelog release notes"],
  ],
};
export const SETTING_INDEX = Object.entries(INDEX).flatMap(([section, rows]) => rows.map(([label, words]) => ({ section, label, words })));

/* the settings that answer the words typed, best first */
export const findSettings = (query) => SETTING_INDEX.map((x) => [rank(query, x.label, x.words), x]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

/* The element that shows a setting: the row, title or button that says its name */
export function settingEl(root, label) {
  const hit = [...root.querySelectorAll(".nv-block-title, .nv-row-label, a, button")].find((el) => el.textContent.trim() === label);
  return hit && (hit.closest(".nv-row--ui, .nv-toggle-row, button, a") || hit);
}
