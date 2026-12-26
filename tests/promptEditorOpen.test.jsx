// @vitest-environment jsdom
/* A preset is edited on its own page; the list only chooses. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { StyleChips } from "../src/components/StylePicker.jsx";
import { DEFAULT_PRESET_ID } from "../src/lib/defaultPreset.js";
import { tavernRegex } from "../src/lib/tavern.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const mine = { id: "m", name: "Mine", text: "Write tight scenes." };
const other = { id: "o", name: "Other", text: "Be brief." };
const button = (text) => [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.textContent).includes(text));
const click = (text) => act(async () => button(text).click());
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});

it("Edit opens the preset's own page with its text, and does not choose it", async () => {
  const seen = {};
  function Host() {
    const [s, setS] = React.useState({ stylePreset: "custom", customStyleId: "m", customStyles: [mine, other] });
    seen.now = s;
    return <StyleChips settings={s} onChange={setS} />;
  }
  await act(async () => root.render(<Host />));
  expect(host.querySelector("textarea")).toBeNull();
  await click("Edit Other");
  const box = host.querySelector("textarea");
  expect(box.value).toBe("Be brief.");
  await type(box, "Be briefer.");
  await click("Generation");
  await click("Prompt");
  expect(host.querySelector("textarea").value).toBe("Be briefer.");
  await click("Save");
  expect(seen.now.customStyles[1].text).toBe("Be briefer.");
  expect(seen.now.customStyleId).toBe("m");
});

it("leaving with unsaved text asks first", async () => {
  await act(async () => root.render(<StyleChips settings={{ stylePreset: "custom", customStyleId: "m", customStyles: [mine] }} onChange={() => {}} />));
  await click("Edit Mine");
  await type(host.querySelector("textarea"), "Changed.");
  await click("Back to reply styles");
  expect(document.body.textContent).toContain("Your changes are not saved yet.");
  await click("Discard");
  expect(host.querySelector("textarea")).toBeNull();
});

const loadInto = async (settings, name, json, seen) => {
  function Host() {
    const [s, setS] = React.useState(settings);
    seen.now = s;
    return <StyleChips settings={s} onChange={setS} />;
  }
  await act(async () => root.render(<Host />));
  return async () => {
    const input = host.querySelector('input[type="file"]');
    Object.defineProperty(input, "files", { configurable: true, value: [{ name, text: async () => JSON.stringify(json) }] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  };
};
const script = { scriptName: "Mine", findRegex: "/x/g", replaceString: "", placement: [2], promptOnly: true };

it("a regex file loaded on Default says to import the preset first", async () => {
  const seen = {};
  const load = await loadInto({ stylePreset: "custom", customStyleId: DEFAULT_PRESET_ID, customStyles: [] }, "r.json", [script], seen);
  await load();
  expect(seen.now.customStyles).toEqual([]);
  expect(host.textContent).toContain("Import the preset first, then load its regex file into it.");
});

it("a newer preset file loaded over a saved one keeps its scripts", async () => {
  const seen = {};
  const mine = { id: "m", name: "Mine", text: "Old.", regex: tavernRegex([script]) };
  const load = await loadInto({ stylePreset: "custom", customStyleId: "m", customStyles: [mine] }, "p.json", { prompts: [{ identifier: "main", name: "Main", role: "system", content: "New." }] }, seen);
  await click("Edit Mine");
  await click("Prompt");
  await load();
  await click("Save");
  expect(seen.now.customStyles[0].text).toBe("New.");
  expect(seen.now.customStyles[0].regex.map((r) => r.name)).toEqual(["Mine"]);
});
