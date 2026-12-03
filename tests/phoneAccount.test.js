import { describe, expect, it } from "vitest";
import { emptyHandset, normalizeHandset, setAccount, setMe, traitsOf } from "../src/lib/phone.js";
import { followersFor } from "../src/lib/phoneBatch.js";

const withPerson = () => normalizeHandset({ ...emptyHandset("lively"), people: { "npc:bob": { key: "npc:bob", handle: "bob", name: "Bob", followers: 800 } } });

describe("editing accounts by hand", () => {
  it("sets followers, fame and the check mark, marked manual, and they survive a reload", () => {
    const h = normalizeHandset(setAccount(withPerson(), "npc:bob", { followers: "2.5M", fame: 3, verified: true }));
    expect(h.people["npc:bob"].followers).toBe(2500000);
    expect(traitsOf(h.people["npc:bob"]).fame).toBe(3);
    expect(h.people["npc:bob"].traitsFrom.fame).toBe("manual");
    expect(h.people["npc:bob"].verified).toBe(true);
  });
  it("an unknown account or a bad number changes nothing", () => {
    const h = withPerson();
    expect(setAccount(h, "npc:nobody", { followers: 5 }).people).toEqual(h.people);
    expect(setAccount(h, "npc:bob", { followers: "lots" }).people["npc:bob"].followers).toBe(800);
  });
  it("the persona's followers are typed in and are not pulled up to a band", () => {
    expect(setMe(emptyHandset("light"), { followers: 120000, fame: 3 }).me.followers).toBe(120000);
  });
  it("estimates for a star spread through the band instead of piling at its floor", () => {
    const counts = Array.from({ length: 40 }, (_, i) => followersFor(`npc:s${i}`, 3));
    expect(counts.filter((n) => n < 600000).length).toBeLessThan(30);
    expect(Math.max(...counts)).toBeGreaterThan(5e6);
  });
});

describe("who answers a famous persona", () => {
  it("a manually set star's DMs to people below them are mostly answered, and a lowballed seed count falls back to an estimate", async () => {
    const { planDm } = await import("../src/lib/phone.js");
    const star = setMe(emptyHandset("lively"), { fame: 3, followers: 1e6 });
    const h = normalizeHandset({ ...star, people: { "npc:fan": { key: "npc:fan", handle: "fan", name: "Fan", fame: 0 } } });
    let answered = 0;
    for (let i = 0; i < 40; i++) if (planDm(h, "npc:fan", { id: `d${i}`, at: 10, text: "hey, are you around?" }, []).due !== null) answered++;
    expect(answered).toBeGreaterThanOrEqual(32);
  });
});
