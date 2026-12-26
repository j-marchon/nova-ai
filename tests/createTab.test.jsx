// @vitest-environment jsdom
/* The Library's bar: New as the main action with that tab's ways in, a search
   that opens in place, the View pop-over, and Arrange. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { CreatePage } from "../src/pages/CreatePage.jsx";
import { CARD_SIZES } from "../src/pages/library/cards.js";
import { universeFile } from "../src/pages/library/files.js";
import { emptyData } from "../src/lib/data.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root, host;
beforeEach(() => {
  globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
  globalThis.cancelAnimationFrame = (t) => clearTimeout(t);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const char = (id, name, description = "") => ({ id, name, description, greetings: [], avatar: "" });
function seed({ characters = [char("c1", "Mira", "A thief."), char("c2", "Tom", "A guard.")], cardSize } = {}) {
  const d = JSON.parse(JSON.stringify(emptyData));
  d.characters = characters;
  d.chats = [{ id: "x" }];
  if (cardSize !== undefined) d.appearance = { ...d.appearance, cardSize };
  return d;
}
function Harness({ initial, edits = [], opened = [] }) {
  const [data, setData] = useState(initial);
  const update = (p) => setData((prev) => (typeof p === "function" ? p(prev) : { ...prev, ...p }));
  Harness.data = data;
  return <CreatePage data={data} update={update} onEdit={(t, i) => edits.push([t, i])} startChat={() => {}} openChat={(id) => opened.push(id)} />;
}
const mount = async (el) => { await act(async () => root.render(el)); await flush(); };
const $ = (sel) => host.querySelector(sel);
const byLabel = (label) => $(`[aria-label="${label}"]`);
const buttonText = (text) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(text));
const click = async (el) => {
  expect(el, "element to click").toBeTruthy();
  await act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await flush();
};
const type = async (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const key = async (el, k) => {
  await act(async () => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
  await flush();
};
const names = () => [...host.querySelectorAll("[data-chat-card] .lib-name")].map((p) => p.textContent);

const tabBtn = (label) => [...host.querySelectorAll(".lib-tabs button")].find((b) => b.textContent.startsWith(label));
const pick = async (files) => {
  const input = $('input[type="file"]');
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await flush();
};
const file = (name, data) => ({ name, text: async () => (typeof data === "string" ? data : JSON.stringify(data)) });

describe("Library bar", () => {
  it("reads an unknown card size as large, and changes it in View", async () => {
    expect(Object.keys(CARD_SIZES)).toEqual(["small", "large", "xl"]);
    for (const old of ["xs", "constructor"]) {
      await mount(<Harness initial={seed({ cardSize: old })} />);
      expect($(".lib-grid").dataset.size).toBe("large");
    }
    await click(byLabel("View"));
    await click(buttonText("Largest"));
    expect(Harness.data.appearance.cardSize).toBe("xl");
    expect($(".lib-grid").dataset.size).toBe("xl");
  });

  it("hides the line under the names, and sorts by name", async () => {
    await mount(<Harness initial={seed({ characters: [char("c2", "Tom", "A guard."), char("c1", "Mira", "A thief.")] })} />);
    expect(host.textContent).toContain("A thief.");
    await click(byLabel("View"));
    await click(document.querySelector('[role="switch"]'));
    expect(Harness.data.appearance.cardDesc).toBe(false);
    expect(host.querySelector(".lib-blurb")).toBeNull();
    expect(names()).toEqual(["Tom", "Mira"]);
    await click(buttonText("Name"));
    expect(names()).toEqual(["Mira", "Tom"]);
  });

  it("Arrange moves a card from its menu", async () => {
    await mount(<Harness initial={seed()} />);
    await click(byLabel("View"));
    await click(buttonText("Arrange my order"));
    await click(host.querySelectorAll('[aria-label="Card options"]')[1]);
    await click(buttonText("Move to the front"));
    expect(Harness.data.characters.map((c) => c.id)).toEqual(["c2", "c1"]);
    await click(buttonText("Done"));
    expect(buttonText("Done")).toBeUndefined();
  });

  it("unfolds search, filters, and folds clearing the query", async () => {
    await mount(<Harness initial={seed()} />);
    expect($('input[aria-label^="Search"]')).toBeNull();
    const open = byLabel("Search characters");
    expect(open.tagName).toBe("BUTTON");
    await click(open);
    const field = $('input[aria-label^="Search"]');
    expect(field).toBeTruthy();
    expect(document.activeElement).toBe(field);
    expect(field.placeholder).toBe("Search characters");
    await type(field, "thief");
    await flush();
    expect(names()).toContain("Mira");
    expect(names()).not.toContain("Tom");
    await click(byLabel("Close search"));
    expect($('input[aria-label^="Search"]')).toBeNull();
    expect(names()).toEqual(expect.arrayContaining(["Mira", "Tom"]));

    /* Escape does the same; switching tabs clears and folds it too */
    await click(byLabel("Search characters"));
    await type($('input[aria-label^="Search"]'), "tom");
    await key($('input[aria-label^="Search"]'), "Escape");
    expect($('input[aria-label^="Search"]')).toBeNull();
    expect(names()).toEqual(expect.arrayContaining(["Mira", "Tom"]));
    await click(byLabel("Search characters"));
    await type($('input[aria-label^="Search"]'), "tom");
    await click([...host.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent.startsWith("Universes")));
    expect($('input[aria-label^="Search"]')).toBeNull();
    expect(byLabel("Search universes")).toBeTruthy();
  });

  it("says so when nothing is found, and clears the search", async () => {
    await mount(<Harness initial={seed()} />);
    await click(byLabel("Search characters"));
    await type($('input[aria-label^="Search"]'), "zzz");
    await flush();
    expect(host.textContent).toContain("No characters found");
    await click(buttonText("Clear search"));
    expect(names()).toEqual(["Mira", "Tom"]);
  });

  it("New offers the ways in of its tab; an empty tab shows them as rows", async () => {
    const edits = [];
    await mount(<Harness initial={seed()} edits={edits} />);
    await click(byLabel("New character"));
    for (const way of ["Write one", "Let the AI draft it", "Import a file", "From a link"]) expect(buttonText(way), way).toBeTruthy();
    await click(buttonText("Write one"));
    await click(tabBtn("Lore"));
    expect(byLabel("New lorebook")).toBeTruthy();
    expect(buttonText("From a link")).toBeUndefined();
    await click(buttonText("Write one"));
    expect(edits).toEqual([["characters", null], ["lorebooks", null]]);
  });

  it("a tap continues the latest chat", async () => {
    const opened = [], d = seed();
    d.chats = [{ id: "old", characterId: "c1", updatedAt: 1 }, { id: "late", characterId: "c1", updatedAt: 9 }];
    await mount(<Harness initial={d} opened={opened} />);
    await click($(".lib-main"));
    expect(opened).toEqual(["late"]);
  });

  it("imports the good files and names each bad one", async () => {
    await mount(<Harness initial={seed()} />);
    await click(tabBtn("Universes"));
    await pick([file("a.json", universeFile({ name: "Vale" }).data), file("b.json", "not json"), file("c.json", { hello: 1 })]);
    expect(Harness.data.universes.map((u) => u.name)).toEqual(["Vale"]);
    const lines = [...$('[role="alert"]').querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toEqual(["b.json: That file is not JSON.", "c.json: No universes found in that file."]);
  });
});
