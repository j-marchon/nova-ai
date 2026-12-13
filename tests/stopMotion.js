import { afterAll } from "vitest";

// UI suites can replace requestAnimationFrame with a Node timer that outlives jsdom.
if (typeof document !== "undefined") {
  afterAll(async () => {
    const { gsap } = await import("gsap");
    gsap.ticker.sleep();
  });
}

/* no test may use a real Hoplite CLI from this computer's WSL */
process.env.NOVA_BRIDGE_HOPLITE_WSL = "0";
