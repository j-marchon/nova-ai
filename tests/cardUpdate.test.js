import { describe, expect, it } from "vitest";
import { IMPORT_BG_OPACITY, cardFields, characterFromCard, earlierCard, restoreCard, sameCard, updateCard } from "../src/lib/cards.js";

const card = (over = {}, avatar = "pic1", source) => characterFromCard(cardFields({ spec: "chara_card_v2", data: {
  name: "Mira", description: "Tall.", first_mes: "Hello.", alternate_greetings: ["Hi again."], creator: "ana", tags: ["plants"],
  character_book: { name: "Town", entries: [{ keys: ["harbour"], content: "Frozen.", extensions: {} }] },
  extensions: { regex_scripts: [{ id: "r", scriptName: "R", findRegex: "/a/g", replaceString: "b", placement: [2] }] }, ...over,
} }), avatar, source, avatar);

describe("the same card imported again", () => {
  it("knows an identical copy", () => {
    expect(sameCard(card(), card())).toBe(true);
    expect(sameCard(card(), card({ description: "Short." }))).toBe(false);
    expect(sameCard(card(), card({}, "pic2"))).toBe(false);
  });

  it("finds the one it belongs to", () => {
    const old = card();
    expect(earlierCard([old], card({ name: " mira " }))).toBe(old);
    expect(earlierCard([old], card({ creator: "someone else" }))).toBe(null);
    expect(earlierCard([{ id: "own", name: "Mira" }], card())).toBe(null);
    const chub = card({ name: "Renamed since" }, "p", { kind: "chub", fullPath: "ana/mira" });
    expect(earlierCard([old, chub], card({}, "p", { kind: "chub", fullPath: "ana/mira" }))).toBe(chub);
    expect(earlierCard([chub], card({ name: "Renamed since" }, "p", { kind: "chub", fullPath: "ana/mira-2" }))).toBe(null);
  });

  it("updates in place and can go back", () => {
    const old = { ...card(), use: { model: { providerId: "a", model: "m" } }, sprites: { joy: "s" } };
    const now = updateCard(old, card({ description: "Short.", tags: [], alternate_greetings: ["New one."] }, "pic2"));
    expect(now).toMatchObject({ id: old.id, description: "Short.", avatar: "pic2", use: old.use, sprites: { joy: "s" } });
    expect(now.tags).toBeUndefined();
    expect(now.greetings[0].id).toBe(old.greetings[0].id);
    expect(now.theme.bgs[0]).toMatchObject({ image: "pic2", opacity: IMPORT_BG_OPACITY });
    const back = restoreCard(now, 0);
    const { versions, ...rest } = back;
    expect(rest).toEqual(old);
    expect(versions).toHaveLength(1);
    expect(versions[0].card.description).toBe("Short.");
  });

  it("leaves a look you changed alone and keeps three versions", () => {
    let c = card();
    c = { ...c, theme: { ...c.theme, bgs: [{ ...c.theme.bgs[0], opacity: 0.4 }] } };
    for (let i = 0; i < 5; i++) c = updateCard(c, card({ description: `v${i}` }, "pic2"));
    expect(c.theme.bgs[0]).toMatchObject({ image: "pic1", opacity: 0.4 });
    expect(c.versions.map((v) => v.card.description)).toEqual(["v3", "v2", "v1"]);
    expect(c.versions[0].card.versions).toBeUndefined();
  });
});
