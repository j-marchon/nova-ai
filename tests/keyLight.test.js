import { describe, expect, it } from "vitest";
import { lit, readHue } from "../src/lib/keyLight.js";

const picture = (...parts) => ({ data: Uint8ClampedArray.from(parts.flatMap(([n, ...rgb]) => Array.from({ length: n }, () => [...rgb, 255]).flat())) });
const near = (h, want, by = 15) => expect(Math.abs(((h - want + 540) % 360) - 180)).toBeLessThanOrEqual(by);

describe("the hue of a picture", () => {
  it("is its strongest colour, never above the limit", () => {
    const blue = readHue(picture([700, 20, 60, 200], [324, 240, 240, 240]));
    near(blue.h, 264); expect(blue.c).toBe(.1);
    near(readHue(picture([1024, 40, 160, 60])).h, 145);
  });
  it("prefers a red coat to the face above it", () => {
    near(readHue(picture([420, 224, 172, 136], [260, 170, 20, 30], [344, 12, 12, 14])).h, 24);
  });
  it("averages reds on both sides of 0", () => {
    near(readHue(picture([500, 200, 20, 70], [500, 200, 20, 60])).h, 18, 12);
  });
  it("is neutral for grey, near black, near white and see-through pictures", () => {
    for (const p of [picture([1024, 128, 128, 128]), picture([1024, 8, 0, 6]), picture([1024, 255, 250, 252]), { data: new Uint8ClampedArray(4096) }]) expect(readHue(p).c).toBe(0);
  });
  it("is faint when only a few pixels have colour", () => {
    expect(readHue(picture([1010, 120, 120, 120], [14, 20, 60, 200])).c).toBeLessThan(.03);
  });
  it("lit() gives the attributes, neutral without a light", () => {
    expect(lit({ h: 20, c: .08 })).toEqual({ "data-lit": "1", style: { "--nv-h": 20, "--nv-c": .08 } });
    expect(lit()).toEqual({ "data-lit": "1", style: { "--nv-h": 260, "--nv-c": 0 } });
  });
});
