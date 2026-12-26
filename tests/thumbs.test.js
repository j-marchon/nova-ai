import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";

let made;
beforeEach(() => {
  made = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("Image", class { naturalWidth = 640; naturalHeight = 640; set src(_) { queueMicrotask(() => this.onload()); } });
  vi.stubGlobal("createImageBitmap", async () => { made++; return {}; });
  const data = new Uint8ClampedArray(4096).map((_, i) => [20, 60, 200, 255][i % 4]);
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }), toBlob: (done) => done(new Blob(["x"])) }) });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:small");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
/* each load of the module is a new start of the app */
const start = async () => { vi.resetModules(); return import("../src/lib/thumbs.js"); };
const src = (n) => `data:image/jpeg;base64,${String(n).repeat(20000)}`;
const saved = async () => { await vi.advanceTimersByTimeAsync(2000); for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };

it("keeps small copies and their hue for the next start, read together", async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  const first = await start();
  await Promise.all([1, 2, 3].map((n) => first.thumbFor(src(n), 160).wait));
  expect(made).toBe(3);
  await saved();
  const again = await start();
  const open = vi.spyOn(IDBFactory.prototype, "open");
  const list = await Promise.all([1, 2, 3].map((n) => again.thumbFor(src(n), 160).wait));
  expect(made).toBe(3);
  expect(open).toHaveBeenCalledTimes(1);
  expect(list.map((t) => t.url)).toEqual(["blob:small", "blob:small", "blob:small"]);
  expect(again.peekLight(src(1)).c).toBe(.1);
});

it("makes them afresh where there is no database, or one that refuses", async () => {
  vi.stubGlobal("indexedDB", undefined);
  const { thumbFor } = await start();
  const t = thumbFor(src(1), 160);
  expect(t.looking).toBe(false);
  expect((await t.wait).url).toBe("blob:small");
  vi.stubGlobal("indexedDB", { open() { throw new Error("private mode"); } });
  const other = await start();
  expect((await other.thumbFor(src(2), 160).wait).url).toBe("blob:small");
});

it("drops the oldest past either limit, and tells pictures apart", async () => {
  const { keyOf, overLimit } = await start();
  expect(overLimit([["new", 5], ["mid", 5], ["old", 5]], 10, 9)).toEqual(["old"]);
  expect(overLimit([["new", 5], ["mid", 5], ["old", 5]], 99, 1)).toEqual(["mid", "old"]);
  expect(keyOf(src(1), 160)).not.toBe(keyOf(src(2), 160));
  expect(keyOf(src(1), 160)).not.toBe(keyOf(src(1), 96));
});
