// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addressOf } from "../src/components/ProvidersPanel.jsx";
import { emptyData } from "../src/lib/data.js";
import { backupLine } from "../src/lib/lastBackup.js";
import { SettingsPage } from "../src/pages/SettingsPage.jsx";
import { SETTING_INDEX, findSettings, settingEl } from "../src/pages/settings/find.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const settings = structuredClone(emptyData.settings);
Object.assign(settings.providers[0], { key: "k", model: "m" });
const NATIVE_ONLY = ["Daily backup"];

it("every setting the search box knows is on the page it points at", async () => {
  await act(async () => root.render(<SettingsPage data={{ ...emptyData, settings, chats: [{ id: "c", messages: [] }] }} update={() => {}} />));
  const missing = [];
  for (const section of [...new Set(SETTING_INDEX.map((x) => x.section))]) {
    await act(async () => [...host.querySelectorAll(".nv-set-list button")].find((b) => b.textContent.toLowerCase().startsWith(section)).click());
    for (const x of SETTING_INDEX) if (x.section === section && !NATIVE_ONLY.includes(x.label) && !settingEl(host, x.label)) missing.push(`${section}: ${x.label}`);
    await act(async () => host.querySelector('[aria-label="Back to Settings"]').click());
  }
  expect(missing).toEqual([]);
});

it("finds a setting by another word for it", () => {
  expect(findSettings("api key").slice(0, 2).map((x) => x.label)).toContain("Providers");
  expect(findSettings("font").some((x) => x.section === "look")).toBe(true);
  expect(findSettings("zzzz")).toEqual([]);
});

it("completes an address typed without http", () => {
  expect(addressOf("192.168.1.4:5001")).toMatch(/^http:\/\/192\.168\.1\.4:5001/);
  expect(addressOf("localhost:1234/v1")).toMatch(/^http:\/\/localhost:1234\/v1/);
  expect(addressOf("api.example.com/v1")).toMatch(/^https:\/\/api\.example\.com\/v1/);
  expect(addressOf("https://a.example/v1")).toMatch(/^https:\/\/a\.example\/v1/);
  expect(addressOf("not an address")).toBe("");
});

it("says when the last backup was made", () => {
  const now = new Date(2026, 5, 4, 15, 0).getTime();
  const at = new Date(2026, 5, 4, 14, 2).getTime();
  expect(backupLine({ at, bytes: 12 * 1024 * 1024 }, now)).toMatch(/^today .*02.* · 12 MB$/);
  expect(backupLine(null, now)).toBeFalsy();
});
