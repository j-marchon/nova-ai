import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { findLocalServers, findServerAt } from "../src/lib/bridgeFind.js";

const { homeHost } = createRequire(import.meta.url)("../desktop/localCors.cjs");

/* answers only what the server at `root` would */
const serve = (root, replies) => vi.stubGlobal("fetch", vi.fn(async (url) => {
  const body = url.startsWith(root) && replies[url.slice(root.length)];
  if (!body) throw new TypeError("Failed to fetch");
  return new Response(typeof body === "string" ? body : JSON.stringify(body));
}));
afterEach(() => vi.unstubAllGlobals());

describe("local model servers", () => {
  it("tells Strata from PolyStrata by its page", async () => {
    const replies = { "/health": { service: "strata" }, "/v1/models": { data: [] }, "/": "<title>Strata</title>" };
    serve("http://localhost:8080", replies);
    expect((await findLocalServers())[0]).toMatchObject({ name: "Strata", kind: "strata" });
  });
  it("finds one on the home network, and lists this computer's own once", async () => {
    vi.stubGlobal("window", { ...globalThis.window, novaDesktop: { addresses: async () => ["192.168.7.20"] } });
    const kobold = { "/api/extra/version": { result: "KoboldCpp" }, "/v1/models": { data: [] } };
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      const at = ["http://localhost:5001", "http://192.168.7.20:5001", "http://192.168.7.31:5001"].find((r) => url.startsWith(r));
      if (!at || !kobold[url.slice(at.length)]) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(kobold[url.slice(at.length)]));
    }));
    const list = [];
    expect((await findLocalServers({ all: true, onFound: (h) => list.push(h.length) })).map((h) => h.base)).toEqual(["http://localhost:5001/v1", "http://192.168.7.31:5001/v1"]);
    expect(list).toEqual([1, 2]);
  });
  it("finds the port of a typed address", async () => {
    serve("http://192.168.7.31:11434", { "/v1/models": { data: [] } });
    expect(await findServerAt("http://192.168.7.31")).toEqual([{ base: "http://192.168.7.31:11434/v1", name: "Ollama", protocol: "openai", kind: "ollama" }]);
    expect(await findServerAt("http://192.168.7.31:1")).toEqual([]);
  });
  it("finds PolyStrata", async () => {
    serve("http://localhost:8080", { "/": "<title>PolyStrata</title>", "/health": { service: "strata" }, "/v1/models": { data: [] } });
    expect(await findLocalServers()).toEqual([{ base: "http://localhost:8080/v1", name: "PolyStrata", protocol: "openai", kind: "polystrata" }]);
  });
  it("still knows a saved KoboldCpp as KoboldCpp", async () => {
    serve("http://192.168.1.9:5001", { "/api/extra/version": { result: "KoboldCpp" } });
    expect((await findLocalServers({ saved: "http://192.168.1.9:5001/v1" }))[0]).toMatchObject({ kind: "koboldcpp", protocol: "text" });
  });
  it("adds CORS headers for home addresses only", () => {
    for (const h of ["localhost", "127.0.0.1", "192.168.1.9", "10.0.0.2", "100.100.1.1", "[::1]"]) expect(homeHost(h), h).toBe(true);
    for (const h of ["example.com", "8.8.8.8", "172.32.0.1", "192.168.1.9.evil.com"]) expect(homeHost(h), h).toBe(false);
  });
});
