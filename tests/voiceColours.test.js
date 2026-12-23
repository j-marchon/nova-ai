import { describe, expect, it } from "vitest";
import { VOICE_COLOURS } from "../src/lib/defaultPreset.js";
import { chatVoices } from "../src/lib/storyVoice.js";
import { applyRegex } from "../src/lib/tavern.js";

/* Settings → Look, One colour per character, on a preset whose model writes the colours */
const ctx = { user: "Ana", char: "Mara Voss", cast: "Her staff: Dex and Liss." };
const show = (text, voices = [], before = []) => applyRegex(text, [...before, VOICE_COLOURS], "assistant", 0, { ...ctx, voices });
const spoken = (html) => [...html.matchAll(/(?:<span class='nv-v nv-v-(\w*)'[^>]*>)?<span class="nv-say">([^<]*)/g)].map((m) => `${m[1] || "lead"} ${m[2]}`);

describe("one colour per character on an imported preset", () => {
  it("replaces the colours the model picked line by line, the same in every reply", () => {
    const one = `<font color="#ff0000">"Late again,"</font> Dex says. <font color=#00ff00>"Sit."</font>\n\n<span style="color: #ff0000">"Both of you, hush,"</span> Liss says.\n\n"<font color='pink'>Enough.</font>" Mara sets the glass down.`;
    const two = `<font color="blue">"Fine,"</font> Liss mutters.\n\n<font color="blue">"Fine,"</font> Dex says.`;
    const voices = chatVoices([one, two].map((content) => ({ role: "assistant", content })), ctx);
    expect(voices).toEqual(["Dex", "Liss"]);
    expect(spoken(show(one, voices))).toEqual([`sky "Late again,"`, `sky "Sit."`, `rose "Both of you, hush,"`, `lead "Enough."`]);
    expect(spoken(show(two, voices))).toEqual([`rose "Fine,"`, `sky "Fine,"`]);
    expect(show(one, voices)).not.toMatch(/<font|color: #ff0000/);
  });
  it("holds while a line is still being written", () => {
    expect(show(`*Dex sits.* <font color="red">"Late ag`, ["Dex"])).toBe(`*Dex sits.* "Late ag`);
  });
  it("leaves the preset's own panels, styles, code and coloured narration as they were", () => {
    const parts = [
      `<style>.x::before{content:"Dex"}</style>`,
      `<details><summary>"Tracker"</summary><div style="color:red"><font color="red">"Dex"</font></div></details>`,
      "```json\n{\"name\": \"Dex\"}\n```",
      `<span style="color:gray">*Rain falls.*</span>`,
    ];
    const out = show(`${parts.join("\n\n")}\n\n"Hello," Dex says.`, ["Dex"]);
    for (const p of parts) expect(out).toContain(p);
    expect(spoken(out)).toEqual([`sky "Hello,"`]);
  });
  it("runs after the preset's own scripts, so a tracker they draw is a panel by then", () => {
    const tracker = { name: "Tracker", find: "/<track>([\\s\\S]*?)<\\/track>/g", replace: `<div class="t">$1</div>`, sub: 0, trim: [], roles: ["assistant"], minDepth: null, maxDepth: null };
    expect(show(`"Go," Dex says.\n<track>{"mood":"calm"}</track>`, ["Dex"], [tracker])).toContain(`<div class="t">{"mood":"calm"}</div>`);
  });
});
