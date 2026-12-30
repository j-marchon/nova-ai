// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useFollow } from "../src/pages/chat/follow.js";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/* a covered or busy window can draw one frame a second: the reply must still be in sight after it */
it("reaches the end of the chat in one frame when frames are a second apart", () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let frame;
  vi.spyOn(performance, "now").mockReturnValue(0);
  vi.stubGlobal("requestAnimationFrame", (f) => { frame = f; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const list = document.createElement("div");
  Object.defineProperties(list, { scrollHeight: { value: 1300 }, clientHeight: { value: 1000 } });
  const Chat = () => { useFollow({ current: list }, true); return null; };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Chat)));
  frame(1000);
  expect(list.scrollTop).toBeGreaterThan(290);
  act(() => root.unmount());
});
