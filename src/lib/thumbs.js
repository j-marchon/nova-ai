import { readHue } from "./keyLight.js";

/* ---------- small copies for small circles ----------

   Pictures are stored at up to 640px, and an avatar beside a name is drawn
   at 16 to 56. Each one shown that way was decoded whole, about 1.6MB of
   pixels for a dot, and a phone's renderer runs out of memory long before
   a desktop's. A small copy, cut square from the middle the way the circle
   shows it, is made once per picture and size, and its hue is read with it
   (lib/keyLight.js). Still JPEG and PNG only: a GIF or a video would stop
   moving. What is stored, exported and backed up is never touched.

   The copies are kept in a database of their own, `nova-cache`, so the next
   start does not decode every picture again. It is only a cache: without it
   (private mode, a full disk) everything is made afresh, as before. */

const DB = "nova-cache", STORE = "thumbs";
const MAX_BYTES = 60e6, MAX_COUNT = 1500;
const DAY = 864e5;
const LOOK_MS = 400; // a database slower than this is treated as empty

let opening = null;
function open() {
  opening ||= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE).createIndex("age", ["used", "bytes"]);
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); opening = Promise.resolve(null); };
        resolve(req.result);
      };
      req.onerror = req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return opening;
}

/* A picture's name in the cache: its length and a hash of characters taken
   all along it, so half a megabyte is not read for each. */
export function keyOf(src, px) {
  const step = Math.max(1, Math.floor(src.length / 1024));
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = src.length - 1; i >= 0; i -= step) {
    const ch = src.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761); b = Math.imul(b ^ ch, 1597334677);
  }
  return `${src.length.toString(36)}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}-${px}`;
}

/* Everything asked for together is read in one transaction. */
let asked = null;
function lookUp(key) {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  if (!asked) {
    const batch = asked = new Map();
    const answer = (found) => { for (const [k, { done }] of batch) done(found?.get(k) || null); };
    const close = () => { if (asked === batch) asked = null; };
    batch.timer = setTimeout(() => { close(); answer(); }, LOOK_MS);
    queueMicrotask(async () => {
      const db = await open();
      /* opening takes a while the first time: whoever asked meanwhile joins in */
      close();
      const found = new Map();
      const finish = () => { clearTimeout(batch.timer); answer(found); };
      if (!db) { finish(); return; }
      try {
        const tx = db.transaction(STORE, "readonly");
        for (const k of batch.keys()) { const req = tx.objectStore(STORE).get(k); req.onsuccess = () => { if (req.result) found.set(k, req.result); }; }
        tx.oncomplete = tx.onabort = finish;
      } catch { finish(); }
    });
  }
  let entry = asked.get(key);
  if (!entry) {
    let done;
    const wait = new Promise((resolve) => { done = resolve; });
    asked.set(key, entry = { wait, done });
  }
  return entry.wait;
}

/* Which entries go, given [key, bytes] from the newest to the oldest. */
export function overLimit(entries, maxBytes = MAX_BYTES, maxCount = MAX_COUNT) {
  let bytes = 0, count = 0;
  return entries.filter(([, size]) => { bytes += size; count++; return bytes > maxBytes || count > maxCount; }).map(([key]) => key);
}

/* Writes wait for a quiet moment and go together; the oldest leave with them. */
let toWrite = new Map(), writing = 0;
function remember(key, record) {
  if (!globalThis.indexedDB) return;
  toWrite.set(key, { ...record, used: Date.now() });
  writing ||= setTimeout(async () => {
    const batch = toWrite;
    toWrite = new Map(); writing = 0;
    const db = await open();
    if (!db) return;
    try {
      const store = db.transaction(STORE, "readwrite").objectStore(STORE);
      for (const [k, value] of batch) store.put(value, k);
      const all = [];
      store.index("age").openKeyCursor(null, "prev").onsuccess = (e) => {
        const at = e.target.result;
        /* a month unused: its picture was probably deleted, so its copy goes too */
        if (at) { all.push([at.primaryKey, at.key[0] < Date.now() - 30 * DAY ? Infinity : at.key[1]]); at.continue(); return; }
        for (const k of overLimit(all)) store.delete(k);
      };
    } catch { /* a cache: next time */ }
  }, 1500);
}

/* ---------- making one ---------- */

const canMake = () => typeof createImageBitmap === "function" && typeof document !== "undefined";
const still = (src) => src.startsWith("data:image/jpeg") || src.startsWith("data:image/png");
export const thumbable = (src) => typeof src === "string" && src.length > 12000 && still(src) && canMake();

/* a few at a time, so a page of new pictures does not hold the screen */
let busy = 0;
const line = [];
async function turn(job) {
  if (busy >= 3) await new Promise((go) => line.push(go));
  busy++;
  try { return await job(); } finally { busy--; line.shift()?.(); }
}

function hueOf(source, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const s = Math.min(w, h);
  ctx.drawImage(source, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 32, 32);
  return readHue(ctx.getImageData(0, 0, 32, 32));
}

async function make(src, px) {
  /* the load event rather than decode(), which waits for a frame to be
     drawn and so never settles while the WebView is not drawing */
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
  const w = img.naturalWidth, h = img.naturalHeight, s = Math.min(w, h);
  if (!s) return null;
  /* already small, or one that moves: only its hue is worth keeping */
  if (!thumbable(src) || s <= px * 1.25) return { blob: null, ...hueOf(img, w, h) };
  const bmp = await createImageBitmap(img, (w - s) / 2, (h - s) / 2, s, s, { resizeWidth: px, resizeHeight: px, resizeQuality: "high" });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  canvas.getContext("2d").drawImage(bmp, 0, 0);
  bmp.close?.();
  let light = { h: 260, c: 0 };
  try { light = hueOf(canvas, px, px); } catch { /* a neutral light */ }
  return { blob: await new Promise((r) => canvas.toBlob(r, "image/webp", 0.86)), ...light };
}

/* ---------- the ones in use ---------- */

const thumbs = new Map(); // src -> Map(px -> { url, light, looking, look, wait })
const THUMBS_MAX = 300;

export const peekThumb = (src, px) => thumbs.get(src)?.get(px) || null;

export function thumbFor(src, px) {
  let sizes = thumbs.get(src);
  if (!sizes) {
    if (thumbs.size >= THUMBS_MAX) {
      const [oldest, old] = thumbs.entries().next().value;
      for (const t of old.values()) if (t.url) URL.revokeObjectURL(t.url);
      thumbs.delete(oldest);
    }
    sizes = new Map();
    thumbs.set(src, sizes);
  }
  let t = sizes.get(px);
  if (!t) {
    t = { url: null, light: null, looking: !!globalThis.indexedDB };
    const take = (record) => {
      if (!record) return;
      t.light = { h: record.h, c: record.c };
      if (record.blob) t.url = URL.createObjectURL(record.blob);
    };
    /* only what is part of the picture's own data has a lasting name */
    const key = src.startsWith("data:") ? keyOf(src, px) : null;
    t.look = (key ? lookUp(key) : Promise.resolve(null)).catch(() => null).then((record) => {
      t.looking = false;
      take(record);
      if (record && Date.now() - record.used > DAY) remember(key, record);
      return record;
    });
    t.wait = t.look.then(async (kept) => {
      if (kept) return t;
      const record = await turn(() => make(src, px));
      take(record);
      if (record && key) remember(key, { ...record, bytes: record.blob?.size || 0 });
      return t;
    }).catch(() => t);
    sizes.set(px, t);
  }
  return t;
}

/* a picture's light, from whichever small copy there is */
const LIGHT_PX = 160;
export function peekLight(src) {
  for (const t of thumbs.get(src)?.values() || []) if (t.light) return t.light;
  return null;
}
export async function lightOf(src) {
  if (!canMake()) return null;
  const any = thumbs.get(src)?.values().next().value;
  return (await (any || thumbFor(src, LIGHT_PX)).wait).light;
}
