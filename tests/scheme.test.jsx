// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { barStyle, useResolvedScheme } from "../src/components/scheme.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { delete window.Capacitor; });

it("gives the phone's status bar icons that show on Nova's page", () => {
  const setStyle = vi.fn(async () => {});
  window.Capacitor = { isNativePlatform: () => true, Plugins: { SystemBars: { setStyle } } };
  const Page = () => <i>{useResolvedScheme("dark")}</i>;
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Page />));
  expect(setStyle).toHaveBeenLastCalledWith({ style: "DARK" });
  act(() => root.unmount());
});

it("keeps the icons light where an old WebView leaves the bar black", () => {
  expect(barStyle("light", "Chrome/133.0.6943.137 Mobile")).toBe("DARK");
  expect(barStyle("light", "Chrome/141.0.0.0 Mobile")).toBe("LIGHT");
  expect(barStyle("light", "iPhone AppleWebKit/605.1.15")).toBe("LIGHT");
});
