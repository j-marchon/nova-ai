// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary, rememberData } from "../src/components/ErrorBoundary.jsx";
import { Modal } from "../src/components/ui.jsx";
import { emptyData } from "../src/lib/data.js";
import { readBackup } from "../src/lib/backup.js";
import { saveFile } from "../src/lib/cards.js";

vi.mock("../src/lib/cards.js", async original => ({ ...await original(), saveFile: vi.fn() }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
const Boom = () => { throw new Error("render failed"); };

beforeEach(() => {
  saveFile.mockReset().mockImplementation(async (name, parts) => { [...parts]; return `Downloads/${name}`; });
  vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const button = label => [...document.querySelectorAll("button")].find(b => b.textContent === label || b.getAttribute("aria-label") === label);

describe("a boundary around one part", () => {
  it("leaves the rest alone, and tries again when another screen is opened", async () => {
    const page = (key, body) => root.render(<><p>The rest</p><ErrorBoundary inline getData={() => null} resetKey={key}>{body}</ErrorBoundary></>);
    await act(async () => page("a", <Boom />));
    expect(host.textContent).toContain("The rest");
    expect(host.textContent).toContain("Something went wrong");
    await act(async () => page("b", <p>Fine</p>));
    expect(host.textContent).toBe("The restFine");
  });

  it("Back leaves the broken screen", async () => {
    const onBack = vi.fn();
    await act(async () => root.render(<ErrorBoundary inline getData={() => null} onBack={onBack}><Boom /></ErrorBoundary>));
    await act(async () => button("Back").click());
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("a pop-up whose body breaks can still be closed", async () => {
    const onClose = vi.fn();
    await act(async () => root.render(<><p>The rest</p><Modal title="Settings" onClose={onClose}><Boom /></Modal></>));
    expect(host.textContent).toContain("The rest");
    expect(document.body.textContent).toContain("Something went wrong");
    await act(async () => { button("Close").click(); await new Promise(r => setTimeout(r, 400)); });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("a form that breaks as a whole becomes a pop-up that closes", async () => {
    const onBack = vi.fn();
    await act(async () => root.render(<ErrorBoundary popup getData={() => null} onBack={onBack}><Boom /></ErrorBoundary>));
    expect(document.body.textContent).toContain("Something went wrong");
    await act(async () => { button("Close").click(); await new Promise(r => setTimeout(r, 400)); });
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe("root error boundary", () => {
  it("shows a plain screen instead of a blank page, and logs the error", async () => {
    await act(async () => root.render(<ErrorBoundary getData={() => null}><Boom /></ErrorBoundary>));
    expect(host.textContent).toContain("Something went wrong");
    expect([...host.querySelectorAll("button")].map(b => b.textContent)).toEqual(["Reload"]);
    expect(host.querySelector(".nv-root[data-theme]")).not.toBeNull();
    expect(console.error).toHaveBeenCalledWith("Nova stopped rendering", expect.any(Error), expect.anything());
  });

  it("saves a streamed backup of the last known data", async () => {
    const data = structuredClone(emptyData);
    data.username = "Last known";
    rememberData(data);
    await act(async () => root.render(<ErrorBoundary><Boom /></ErrorBoundary>));
    let parts;
    saveFile.mockImplementation(async (name, p) => { parts = [...p]; return `Downloads/${name}`; });
    const save = [...host.querySelectorAll("button")].find(b => b.textContent === "Save a backup");
    await act(async () => { save.click(); });
    expect(readBackup(parts.join("")).state.username).toBe("Last known");
    expect(host.textContent).toContain("Backup saved to Downloads/");
  });
});
