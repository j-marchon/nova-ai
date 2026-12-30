import { afterEach, describe, expect, it, vi } from "vitest";
import { createMeter, serverFrame } from "../src/lib/streamMeter.js";
import { readingOf } from "../src/pages/chat/StreamingBubble.jsx";

afterEach(() => vi.useRealTimers());

describe("the stages of a reply", () => {
  it("sends, reads, thinks, writes, and remembers how fast it started", () => {
    vi.useFakeTimers();
    const seen = [];
    const meter = createMeter((s) => seen.push(s), { promptTokens: 1000, key: "k" });
    expect(seen.at(-1).stage).toBe("sending");
    meter.accepted();
    expect(seen.at(-1).stage).toBe("reading");
    vi.advanceTimersByTime(2000);
    meter.out("thinking", "x".repeat(36));
    vi.advanceTimersByTime(1000);
    meter.out("thinking", "x".repeat(360));
    expect(seen.at(-1)).toMatchObject({ stage: "thinking", thinkTokens: 110, tps: 100, approx: true });
    meter.out("writing", "x".repeat(36));
    expect(seen.at(-1)).toMatchObject({ stage: "writing", tokens: 10 });
    createMeter((s) => seen.push(s), { promptTokens: 2000, key: "k" }).stop();
    expect(seen.at(-1)).toMatchObject({ ppSpeed: 500, guessed: true });
  });
  it("takes llama.cpp's own progress through the prompt", () => {
    let last;
    const meter = createMeter((s) => (last = s), { promptTokens: 10, exact: true, uploadMs: 1e9 });
    meter.accepted();
    vi.useFakeTimers();
    vi.advanceTimersByTime(1000);
    vi.setSystemTime(Date.now() + 1000);
    serverFrame(meter, { prompt_progress: { total: 900, cache: 100, processed: 500, time_ms: 1000 } });
    expect(last).toMatchObject({ promptTokens: 900, readTokens: 800, readDone: 400, ppSpeed: 400, estimated: false });
    meter.stop();
  });
});

describe("the reading bar", () => {
  const at = 1e6;
  const part = (s, secs) => readingOf({ at, promptTokens: 5000, ...s }, at + secs * 1000).part;
  it("moves from the first second and never stops, with or without numbers", () => {
    for (const s of [{}, { approx: true }, { ppSpeed: 200 }, { ppSpeed: 200, readTokens: 5000, readDone: 0, readAt: at }]) {
      const seen = [0, 1, 2, 5, 10, 20].map((n) => part(s, n));
      expect(seen[0]).toBeGreaterThan(0);
      seen.slice(1).forEach((p, i) => expect(p === .97 || p > seen[i]).toBe(true));
    }
  });
  it("follows the server's own count, a little ahead of it", () => {
    const p = part({ ppSpeed: 200, readTokens: 5000, readDone: 2000, readAt: at + 10000 }, 11);
    expect(p).toBeGreaterThanOrEqual(2200 / 5000);
    expect(p).toBeLessThan(.58);
  });
});
