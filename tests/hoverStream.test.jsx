// @vitest-environment jsdom
import { expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RP } from "../src/components/RP.jsx";
import { DEFAULT_PRESET as P } from "../src/lib/defaultPreset.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

it("keeps an open hover card while the reply streams on", () => {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const show = (text) => act(() => root.render(<RP text={text} display={P.display} />));
  const start = `"<translate meaning="Come here.">Ven aquí.</translate>`;
  show(start);
  const tag = box.querySelector("[tabindex]");
  tag.focus();
  show(`${start} Now`);
  expect(document.activeElement).toBe(box.querySelector("[tabindex]"));
  /* the closing quote wraps the tag in the dialogue colour: rebuilt, still open */
  show(`${start} Now." *She <tell note="Still">waits</tell>.*`);
  expect(document.activeElement).toBe(box.querySelector("[tabindex]"));
  expect(box.textContent).toContain("waits");
  show("Gone.");
  expect(box.textContent).toBe("Gone.");
  act(() => root.unmount());
  box.remove();
});
