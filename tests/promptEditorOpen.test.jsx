// @vitest-environment jsdom
/* The selected prompt's Prompt tab is its editor: no Edit button, no pencil on the row. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { StyleChips } from "../src/components/StylePicker.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("opening Preset settings shows the prompt's text, ready to edit", async () => {
  const mine = { id: "m", name: "Mine", text: "Write tight scenes." };
  await act(async () => root.render(<StyleChips settings={{ stylePreset: "custom", customStyleId: "m", customStyles: [mine] }} onChange={() => {}} />));
  expect(host.querySelector('[aria-label="Edit Mine"]')).toBeNull();
  expect(host.querySelector("textarea")).toBeNull();
  const open = [...host.querySelectorAll("button")].find((b) => b.textContent.includes("Preset settings"));
  await act(async () => open.click());
  expect([...host.querySelectorAll("textarea")].map((t) => t.value)).toContain("Write tight scenes.");
  expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Edit prompt")).toBe(false);
});

it("picking another prompt mid-edit closes the editor", async () => {
  const mine = { id: "m", name: "Mine", text: "Write tight scenes." };
  const other = { id: "o", name: "Other", text: "Be brief." };
  function Host() {
    const [s, setS] = React.useState({ stylePreset: "custom", customStyleId: "m", customStyles: [mine, other] });
    return <StyleChips settings={s} onChange={setS} />;
  }
  await act(async () => root.render(<Host />));
  const button = (text) => [...host.querySelectorAll("button")].find((b) => b.textContent.includes(text));
  await act(async () => button("Preset settings").click());
  expect(host.querySelector("textarea")).not.toBeNull();
  await act(async () => button("Other").click());
  expect(host.querySelector("textarea")).toBeNull();
});
