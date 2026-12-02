import { describe, expect, it } from "vitest";
import { readHealth, retirement } from "../src/lib/modelHealth.js";

const ep = (status, uptime) => ({ status, uptime_last_30m: uptime });

describe("model availability from OpenRouter's endpoints", () => {
  it("says down when nothing serves the model or everything that does is failing", () => {
    expect(readHealth([]).state).toBe("down");
    expect(readHealth(undefined).state).toBe("down");
    expect(readHealth([ep(-5, 43), ep(-2, 0)])).toMatchObject({ state: "down", up: 0, total: 2 });
  });

  it("says down when what is left answers under half the time", () => {
    expect(readHealth([ep(0, 40)]).state).toBe("down");
  });

  it("says degraded for shaky uptime or a mostly failing set, and ok otherwise", () => {
    expect(readHealth([ep(0, 80)]).state).toBe("degraded");
    expect(readHealth([ep(0, 100), ep(-2, 0), ep(-2, 0)]).state).toBe("degraded");
    expect(readHealth([ep(0, 100), ep(0, 99)])).toMatchObject({ state: "ok", up: 2, total: 2 });
  });
});

describe("retirement dates", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  it("flags a model within 45 days, and one already gone", () => {
    expect(retirement({ expires: "2026-12-03" }, now)).toMatchObject({ gone: false, label: "Retires tomorrow" });
    expect(retirement({ expires: "2026-12-11" }, now).label).toBe("Retires in 9 days");
    expect(retirement({ expires: "2026-11-30" }, now)).toMatchObject({ gone: true });
  });
  it("ignores a far or missing date", () => {
    expect(retirement({ expires: "2027-06-01" }, now)).toBeNull();
    expect(retirement({}, now)).toBeNull();
  });
});
