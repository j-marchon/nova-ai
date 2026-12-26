import { describe, expect, it } from "vitest";
import { importPersonas, importUniverses, universeFile } from "../src/pages/library/files.js";
import { blurbOf, plainLine } from "../src/pages/library/cards.js";

const PIC = "data:image/png;base64,iVBORw0KGgo=";

describe("a universe as a file", () => {
  it("comes back whole, with new ids", () => {
    const u = {
      id: "u1", name: "Vale", tagline: "A valley", story: "Rain.", rules: "No magic.", avatar: PIC,
      greetings: [{ id: "g1", label: "Dawn", text: "It rains." }], characters: [{ id: "x", name: "Elder", description: "Old", personality: "Calm", avatar: PIC }],
      locations: [{ id: "l", name: "Mill", description: "Wet" }], theme: { bgs: [{ image: PIC, opacity: .5 }] },
      lorebook: { name: "Book", entries: [{ keys: ["Vale"], content: "Floods." }] },
    };
    const [got] = importUniverses(universeFile(u).data);
    expect(got).toMatchObject({ name: "Vale", tagline: "A valley", story: "Rain.", rules: "No magic.", avatar: PIC });
    expect(got.id).not.toBe("u1");
    expect(got.greetings[0]).toMatchObject({ label: "Dawn", text: "It rains." });
    expect(got.characters[0]).toMatchObject({ name: "Elder", personality: "Calm", avatar: PIC });
    expect(got.locations[0]).toMatchObject({ name: "Mill", description: "Wet" });
    expect(got.theme.bgs[0]).toMatchObject({ image: PIC, opacity: .5 });
    expect(got.lorebook.entries[0].content).toBe("Floods.");
  });

  it("keeps nothing it does not know, and no address of another site", () => {
    const [got] = importUniverses(JSON.stringify({ nova: "universe", universe: {
      name: "X", evil: 1, avatar: "https://spy.example/a.png", story: { a: 1 }, characters: [null, 4, { name: "" }, { name: "Y", avatar: "data:text/html;base64,AAAA" }],
      theme: { accent: "red;} body{background:url(//spy.example)", bgs: [{ image: "https://spy.example/b.png" }] },
    } }));
    expect(got).toMatchObject({ avatar: "", story: "" });
    expect(got.evil).toBeUndefined();
    expect(got.characters.map((c) => [c.name, c.avatar])).toEqual([["Y", ""]]);
    expect(JSON.stringify(got)).not.toContain("spy.example");
    for (const bad of ["", "[]", "null", "{}", '{"nova":"universe","universe":{"name":" "}}']) expect(() => importUniverses(bad)).toThrow();
  });
});

it("reads a SillyTavern persona backup", () => {
  const got = importPersonas(JSON.stringify({ personas: { "a.png": "Ana", "b.png": 4, "c.png": "Bo" }, persona_descriptions: { "a.png": { description: "A smith." } } }));
  expect(got.map((p) => [p.name, p.description, p.avatar])).toEqual([["Ana", "A smith.", ""], ["Bo", "", ""]]);
  expect(() => importPersonas("{}")).toThrow("No personas found");
});

it("a card's line is one plain sentence", () => {
  expect(plainLine("# Name\n[AI: stay in role] <b>{{char}}</b> watches *{{user}}*. {{random::a,b}}", "Mira")).toBe("Mira watches you.");
  expect(plainLine("[never closed", "Mira")).toBe("");
  expect(blurbOf({ name: "Mira", tagline: "[note]", description: "A thief." }, "character")).toBe("A thief.");
});
