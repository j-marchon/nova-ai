import { expect, it } from "vitest";
import { placesFor, targetOf } from "../src/components/reorder.js";

const box = (left, top, w, h) => ({ left, top, w, h });

it("in a grid the cards take each other's places", () => {
  const slots = [box(0, 0, 100, 100), box(110, 0, 100, 100), box(0, 110, 100, 100)];
  expect(targetOf(slots, 0, { x: 150, y: 50 }, 0)).toBe(1);
  expect(targetOf(slots, 0, { x: 105, y: 50 }, 0)).toBe(-1);
  const at = placesFor(["a", "b", "c"], slots, ["b", "a", "c"]);
  expect(at.get("b")).toBe(slots[0]); expect(at.get("a")).toBe(slots[1]);
});

it("in a list rows of different heights stack, and a tall neighbour does not flicker", () => {
  const slots = [box(0, 0, 300, 40), box(0, 50, 300, 200), box(0, 260, 300, 40)];
  const at = placesFor(["a", "b", "c"], slots, ["b", "a", "c"]);
  expect([at.get("b").top, at.get("a").top, at.get("c").top]).toEqual([0, 210, 260]);
  expect(targetOf(slots, 0, {}, 100)).toBe(0);
  expect(targetOf(slots, 0, {}, 120)).toBe(1);
  expect(targetOf(slots, 2, {}, 140)).toBe(1);
  expect(targetOf(slots, 2, {}, 10)).toBe(0);
});
