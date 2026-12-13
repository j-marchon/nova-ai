// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { chubGet } from "../src/lib/chub.js";

afterEach(() => { vi.unstubAllGlobals(); delete window.Capacitor; });

const native = (data, status = 200) => {
  const request = vi.fn(async () => ({ status, data }));
  window.Capacitor = { isNativePlatform: () => true, Plugins: { CapacitorHttp: { request } } };
  return request;
};

it("uses the WebView's fetch on Android, not native HTTP (Chub blocks the Java client)", async () => {
  const request = native({ no: 1 });
  vi.stubGlobal("fetch", vi.fn(async () => new Response('{"ok":1}', { status: 200 })));
  expect(await chubGet("https://api.chub.ai/x")).toEqual({ ok: 1 });
  expect(request).not.toHaveBeenCalled();
});

it("falls back to native HTTP when fetch cannot reach the host (no CORS)", async () => {
  const request = native({ ok: 2 });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
  expect(await chubGet("https://api.chub.ai/x")).toEqual({ ok: 2 });
  expect(request).toHaveBeenCalledOnce();
});

it("says plainly when Chub's Cloudflare blocks the connection", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<title>Blocked</title> Blocked. You may be...", { status: 403 })));
  await expect(chubGet("https://api.chub.ai/x")).rejects.toThrow(/Chub blocked this connection/);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
  await expect(chubGet("https://api.chub.ai/x")).rejects.toThrow("Chub answered 404.");
});
