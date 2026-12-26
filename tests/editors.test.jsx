// @vitest-environment jsdom
import React, { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { entriesShown, placeEntry } from "../src/components/LorebookForm.jsx";
import { RowList, TagField } from "../src/components/EditorPage.jsx";
import { storyChapters } from "../src/pages/StoryPage.jsx";
import { lorePlace, loreRules, newEntry } from "../src/lib/lore.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("lorebook list", () => {
  const e = (comment, more) => ({ id: comment, comment, keysText: "", secondaryText: "", content: "", enabled: true, order: 100, ...more });
  const list = [e("Place 10", { order: 5 }), e("Place 2", { keysText: "Chapel" }), e("Harbour", { enabled: false, constant: true, content: "The chapel bell." })];
  const names = (how) => entriesShown(list, { q: "", filter: "all", sort: "added", ...how }).map((x) => x.comment);
  it("finds words in keywords and text, filters, and sorts without changing the book", () => {
    expect(names({ q: " CHAPEL " })).toEqual(["Place 2", "Harbour"]);
    expect(names({ filter: "off" })).toEqual(["Harbour"]);
    expect(names({ filter: "always" })).toEqual([]);
    expect(names({ sort: "name" })).toEqual(["Harbour", "Place 2", "Place 10"]);
    expect(names({ sort: "priority" }).at(-1)).toBe("Place 10");
    expect(list.map((x) => x.comment)).toEqual(["Place 10", "Place 2", "Harbour"]);
  });
  it("a new place is what replies read, and the other imported fields stay", () => {
    let entry = { ...newEntry(), imported: { probability: 40, extensions: { sticky: 2 } } };
    entry = { ...entry, ...placeEntry(entry, { where: "depth", depth: 3, role: "assistant" }) };
    expect(lorePlace(entry)).toMatchObject({ where: "depth", depth: 3, role: "assistant" });
    entry = { ...entry, ...placeEntry(entry, { ignoreBudget: true }) };
    expect(loreRules(entry).ignoreBudget).toBe(true);
    expect(entry.imported).toMatchObject({ probability: 40, extensions: { sticky: 2, depth: 3 } });
  });
});

it("chapters are the heading lines of a story, with their place in it", () => {
  const text = "# One\nText # not\n## **Two**\n#No space\n";
  expect(storyChapters(text)).toEqual([{ level: 1, title: "One", at: 0 }, { level: 2, title: "Two", at: text.indexOf("## ") }]);
  expect(storyChapters(null)).toEqual([]);
});

it("the arrows of an open row put it in order", () => {
  let now;
  function List() {
    const [rows, setRows] = useState([{ id: "a" }, { id: "b" }, { id: "c" }]);
    now = rows.map((r) => r.id).join("");
    return <RowList rows={rows} onChange={setRows} noun="row" openId="a" onOpen={() => {}} onRemove={() => {}} look={(r) => ({ title: r.id })} fields={() => null} />;
  }
  act(() => root.render(<List />));
  const press = (label) => act(() => host.querySelector(`[aria-label="${label}"]`).click());
  press("Move down");
  expect(now).toBe("bac");
  press("Move down");
  expect(now).toBe("bca");
  expect(host.querySelector('[aria-label="Move down"]').disabled).toBe(true);
});

it("a comma keeps a tag once", () => {
  let now;
  function Tags() { const [t, setT] = useState(["calm"]); now = t; return <TagField value={t} onChange={setT} />; }
  act(() => root.render(<Tags />));
  const box = host.querySelector("input");
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  act(() => { set.call(box, "rain, calm, rain,"); box.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(now).toEqual(["calm", "rain"]);
});
