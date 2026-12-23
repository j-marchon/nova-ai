// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ScrollTabs } from "../src/components/ui.jsx";
import { settleMotion } from "../src/components/motion/runtime.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

it("brings a tab opened from elsewhere into view, and leaves a visible one alone", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const box = (name, get) => vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(get);
  box("offsetLeft", function () { return Number(this.dataset.at) || 0; });
  box("offsetWidth", () => 80);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(() => 380);
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = (at) => act(() => { root.render(<ScrollTabs value={at}>{[0, 200, 600].map((x) => <button key={x} data-at={x} aria-pressed={x === at}>{x}</button>)}</ScrollTabs>); });
  show(200); settleMotion();
  const row = host.querySelector("nav");
  expect(row.scrollLeft).toBe(0);
  show(600); settleMotion();
  expect(row.scrollLeft).toBe(450);
  act(() => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
