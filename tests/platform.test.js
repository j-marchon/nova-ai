import { describe, expect, it } from "vitest";
import { edgeBack, isIOS } from "../src/lib/platform.js";

const touch = (target, type, x, y, ts) => {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { touches: type === "touchend" ? [] : [{ clientX: x, clientY: y }] });
  Object.defineProperty(e, "timeStamp", { value: ts });
  target.dispatchEvent(e);
};
const swipe = (target, path) => {
  touch(target, "touchstart", path[0], 300, 0);
  path.slice(1).forEach((x, i) => touch(target, "touchmove", x, 302, (i + 1) * 100));
  touch(target, "touchend", 0, 0, path.length * 100);
};

describe("edgeBack (iOS back swipe)", () => {
  const setup = (skip) => {
    const target = new EventTarget();
    target.innerWidth = 400;
    const nb = edgeBack(skip, target);
    const seen = [];
    for (const n of ["start", "progress", "cancel", "commit"]) nb.addListener(n, () => seen.push(n));
    return { target, nb, seen };
  };

  it("commits a long swipe from the left edge", () => {
    const { target, nb, seen } = setup();
    nb.setEnabled({ enabled: true });
    swipe(target, [5, 60, 160, 220]);
    expect(seen[0]).toBe("start");
    expect(seen.at(-1)).toBe("commit");
  });

  it("cancels a short slow swipe, ignores mid-screen touches and a disabled back", () => {
    const { target, nb, seen } = setup();
    nb.setEnabled({ enabled: true });
    swipe(target, [5, 20, 30, 40]);
    expect(seen.at(-1)).toBe("cancel");
    seen.length = 0;
    swipe(target, [200, 260, 380]);
    nb.setEnabled({ enabled: false });
    swipe(target, [5, 60, 160, 220]);
    expect(seen).toEqual([]);
  });

  it("leaves the touch alone when skip() says so", () => {
    const { target, nb, seen } = setup(() => true);
    nb.setEnabled({ enabled: true });
    swipe(target, [5, 60, 160, 220]);
    expect(seen).toEqual([]);
  });

  it("isIOS reads the Capacitor platform", () => {
    globalThis.window = { Capacitor: { getPlatform: () => "ios" } };
    expect(isIOS()).toBe(true);
    globalThis.window.Capacitor = { getPlatform: () => "android" };
    expect(isIOS()).toBe(false);
    delete globalThis.window;
  });
});
