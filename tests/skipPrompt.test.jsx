// @vitest-environment jsdom
/* The phone's "Skip forward?" pill (components/phone/SkipPrompt.jsx). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { SkipPrompt } from "../src/components/phone/SkipPrompt.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); vi.useFakeTimers(); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });
const pill = () => host.querySelector('[data-testid="phone-skip"]');
const draw = (props) => act(async () => root.render(<SkipPrompt what={{ kind: "dm", key: "npc:bo", n: 1 }} onDone={() => {}} {...props} />));
const tap = () => act(async () => pill().dispatchEvent(new MouseEvent("click", { bubbles: true })));

describe("Skip forward?", () => {
  it("skips when an answer is queued, and says how far", async () => {
    const onSkip = vi.fn(() => ({ queued: true, minutes: 120 }));
    await draw({ onSkip });
    expect(pill().textContent).toBe("Skip forward?");
    await tap();
    expect(onSkip).toHaveBeenCalledWith(expect.objectContaining({ kind: "dm", key: "npc:bo" }));
    expect(pill().textContent).toBe("Skipped 2 hours");
  });
  it("with nothing queued it turns red, says so, and leaves by itself", async () => {
    const onDone = vi.fn();
    await draw({ onSkip: () => ({ queued: false, minutes: 0 }), onDone });
    await tap();
    expect(pill().dataset.state).toBe("nope");
    expect(pill().className).toContain("nv-skip--nope");
    expect(pill().textContent).toBe("No response queued");
    await act(async () => { vi.advanceTimersByTime(2300); });
    expect(onDone).toHaveBeenCalled();
  });
  it("leaves after a while untouched", async () => {
    const onDone = vi.fn();
    await draw({ onSkip: vi.fn(), onDone });
    await act(async () => { vi.advanceTimersByTime(7100); });
    expect(onDone).toHaveBeenCalled();
  });
});
