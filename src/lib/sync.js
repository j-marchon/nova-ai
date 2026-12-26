import { activeProvider } from "./providers.js";
import { endpointFor, sendTo, unreachable, unwrapError } from "./api.js";
import { CREDENTIAL_KEY, backupParts, backupSummary, readBackup } from "./backup.js";
import { keepDeviceDefaults } from "./data.js";
import { swipeIndex, swipeList } from "./swipes.js";

/* ---------- syncing devices through Nova Bridge ----------

   The Bridge keeps one shared copy (bridge.mjs, "Sync between devices"):
   the last backup any device sent it. Send puts this device's backup there,
   exactly the file Back up now writes, with the same switches (Settings →
   You → Backup): the library, settings, response styles and appearance,
   plus API keys and credentials when Include API keys is on, and the skins
   added on this device when Include skins is on. Get brings the copy here
   to merge into this device or replace it.

   Getting also takes the copy's settings, response styles, appearance and
   name, but never what belongs to this device alone (syncSettings): its
   own Nova Bridge connection (the address and the key it was approved
   with), its UI size, its sync and daily-backup switches. A key the copy
   does not carry (sent without Include API keys) never blanks this
   device's own; providers and response styles only this device has are
   kept. The spend ledger stays per device.

   Sending says which copy this device last got or sent (its revision). If
   another device has synced since, the Bridge refuses, so nobody overwrites
   changes they have not seen; getting and merging first clears it. */

export const SYNCED = ["characters", "universes", "personas", "lorebooks", "chats", "stories"];

/* The saved Nova Bridge, whether or not it is the provider in use. */
export function syncEndpoint(settings) {
  const list = settings?.providers || [];
  const active = activeProvider(settings);
  const p = active?.preset === "nova-bridge" ? active : list.find((x) => x.preset === "nova-bridge");
  return p ? endpointFor({ ...settings, activeProvider: p.id }) : null;
}

export class SyncBehind extends Error {
  constructor(rev) { super("Another device synced since this one last did. Get its changes first."); this.rev = rev; }
}

async function call(settings, path, init = {}) {
  const ep = syncEndpoint(settings);
  if (!ep) throw new Error("Set up Nova Bridge in Settings → Connection to sync this device.");
  const headers = { ...(init.headers || {}), ...(ep.key ? { Authorization: `Bearer ${ep.key}` } : {}) };
  let res;
  try {
    res = await sendTo(ep, settings, path, { ...init, headers });
  } catch (e) {
    if (e.name === "AbortError" || !(e instanceof TypeError)) throw e;
    throw new Error(unreachable(ep));
  }
  if (res.ok) return res;
  const data = await res.json().catch(() => null);
  if (res.status === 409) throw new SyncBehind(Number(data?.rev) || 0);
  if (res.status === 401 || res.status === 403) throw new Error(unwrapError(data)?.error?.message || "The Bridge did not accept this device. Request access again in Settings → Connection.");
  if (res.status === 404 && path === "/sync") throw new Error("This Bridge cannot sync. Update Nova Bridge.");
  throw new Error(unwrapError(data)?.error?.message || `The Bridge answered with error ${res.status}.`);
}

/* What the Bridge holds: { rev, at, device, summary, bytes }, rev 0 when empty. */
export async function syncStatus(settings, { signal } = {}) {
  const meta = await (await call(settings, "/sync", { signal })).json().catch(() => null);
  return meta && typeof meta === "object" ? { ...meta, rev: Number(meta.rev) || 0 } : { rev: 0 };
}

/* Sends this device's library. `baseRev` is the revision it last got or
   sent; null skips the check, for "send anyway". Returns the new note. */
/* onProgress(fraction, phase): "build" while the file is put together,
   then "upload" as it goes to the Bridge. */
export async function syncSend(settings, data, { baseRev = null, version = "", device = "", onProgress, signal, skins = null, includeCredentials = false } = {}) {
  const parts = [...backupParts(data, version, { onProgress: onProgress && ((f) => onProgress(f, "build")), skins, includeCredentials })];
  const headers = {
    "Content-Type": "application/json",
    "X-Nova-Device": encodeURIComponent(device || deviceName()),
    "X-Nova-Summary": encodeURIComponent(backupSummary(data, skins)),
    "X-Nova-Version": encodeURIComponent(version || ""),
  };
  if (baseRev != null) headers["X-Nova-Base-Rev"] = String(baseRev);
  const res = await call(settings, "/sync", { method: "PUT", headers, body: new Blob(parts, { type: "application/json" }), signal, onUploadProgress: onProgress && ((f) => onProgress(f, "upload")) });
  return res.json();
}

/* The Bridge's copy, read like a backup file: { state, rev, skins }. */
export async function syncGet(settings, { signal } = {}) {
  const res = await call(settings, "/sync/data", { signal });
  const rev = Number(res.headers.get("X-Nova-Rev")) || 0;
  const { state, skins, gen } = readBackup(await res.text());
  return { state: keepDeviceDefaults({ settings }, state, gen), rev, skins };
}

export const deviceName = () => {
  const ua = globalThis.navigator?.userAgent || "";
  if (/Electron/i.test(ua)) return "Nova desktop";
  if (/Android/i.test(ua)) return "Nova on Android";
  if (/iPhone|iPad/i.test(ua)) return "Nova on iPhone";
  return "Nova in a browser";
};

const stamp = (x) => Number(x?.updatedAt) || 0;

/* A value in a few letters (FNV-1a), to tell later whether it was changed
   since: "" for nothing there. */
function digest(v) {
  if (v == null) return "";
  const s = JSON.stringify(v) || "";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
const digests = (o, skip = []) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => v != null && !skip.includes(k)).map(([k, v]) => [k, digest(v)]));
/* `was`: the digests at the last sync, or nothing when there was none */
const moved = (was, k, v) => !!was && digest(v) !== (was[k] ?? "");

/* What each chat in the Bridge's copy was, noted at every Send and Get
   (settings.syncSeen): when it last changed and a digest of each field. It
   tells which device has changed what since. An older Nova noted only the
   time. */
const CHAT_CORE = ["id", "messages", "updatedAt"];
export const chatStamps = (chats) => Object.fromEntries((chats || []).filter((c) => c?.id).map((c) => [c.id, [stamp(c), digests(c, CHAT_CORE)]]));

/* A message reworded on one device or both. With both, the newer wording
   shows and the other is kept as a version of it. */
const written = (m) => Math.max(Number(m?.at) || 0, Number(m?.editedAt) || 0);
function mergeMessage(a, b, at) {
  if (digest(a) === digest(b)) return a;
  const [top, other] = written(b) > written(a) ? [b, a] : [a, b];
  const list = swipeList(top);
  const extra = swipeList(other).filter((v) => v.text && !list.some((x) => x.text === v.text));
  if (!extra.length || (at != null && written(top) > at && written(other) <= at)) return top;
  return { ...top, swipes: [...extra, ...list], swipeIdx: extra.length + swipeIndex(top) };
}

/* A chat's fields (note, memory, scene, bookmarks, phone and the rest): what
   only one device changed since the last sync is that device's. Changed on
   both, bookmarks are joined, a field that carries its own time takes the
   newer, and any other the newer chat's. */
function mergeField(k, a, b, was, olderMoved) {
  if (digest(a) === digest(b)) return a;
  const movedA = moved(was, k, a), movedB = moved(was, k, b);
  if (movedA !== movedB) return movedA ? a : b;
  if (k === "bookmarks" && olderMoved) return unionById(b, a);
  return (Number(b?.at) || 0) > (Number(a?.at) || 0) ? b : a;
}

/* A chat on both devices: the newer copy, with the messages only the older
   one has put back after the one they followed there, and what was changed
   by hand on the older one. updatedAt orders Chats, so it moves only when
   the messages do. */
function mergeChat(mine, theirs, seen) {
  const [at, was] = Array.isArray(seen) ? seen : [seen, null];
  const [newer, older] = stamp(theirs) > stamp(mine) ? [theirs, mine] : [mine, theirs];
  const olderMoved = at == null || stamp(older) !== at;
  const out = { ...newer };
  for (const k of new Set([...Object.keys(newer), ...Object.keys(older)])) {
    if (CHAT_CORE.includes(k)) continue;
    const v = mergeField(k, newer[k], older[k], was, olderMoved);
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  if (olderMoved) {
    const theirOwn = new Map((older.messages || []).filter((m) => m?.id).map((m) => [m.id, m]));
    const messages = (newer.messages || []).map((m) => (theirOwn.has(m?.id) ? mergeMessage(m, theirOwn.get(m.id), at) : m));
    const have = new Set(messages.map((m) => m?.id));
    let last = null;
    for (const m of older.messages || []) {
      if (!m?.id) continue;
      if (!have.has(m.id)) messages.splice(last ? messages.findIndex((x) => x?.id === last) + 1 : 0, 0, m);
      last = m.id;
    }
    /* newer than both, so every device takes the merged one */
    if (messages.length !== (newer.messages || []).length || messages.some((m, i) => m !== newer.messages[i])) Object.assign(out, { messages, updatedAt: stamp(newer) + 1 });
  }
  return Object.keys(out).length === Object.keys(newer).length && Object.keys(out).every((k) => out[k] === newer[k]) ? newer : out;
}

/* Merging: everything on either device is kept. Something on both keeps the
   copy changed more recently (chats, and anything saved in an editor from
   now on, carry updatedAt); with no way to tell, this device's own copy. A
   chat on both keeps what was written and changed on either (mergeChat).
   Nothing is deleted, so something deleted on one device comes back from
   the other's copy; Replace is for making a device match exactly.
   Returns the patch for update() and what changed, for the note. */
export function mergeLibrary(local, remote, seen = {}) {
  const patch = {};
  let added = 0, updated = 0;
  for (const key of SYNCED) {
    const mine = Array.isArray(local[key]) ? local[key] : [];
    const theirs = Array.isArray(remote[key]) ? remote[key] : [];
    const at = new Map(mine.map((x, i) => [x?.id, i]));
    const out = [...mine];
    let changed = false;
    for (const item of theirs) {
      if (!item?.id) continue;
      const i = at.get(item.id);
      if (i == null) { out.push(item); at.set(item.id, out.length - 1); added++; changed = true; }
      else {
        const next = key === "chats" ? mergeChat(out[i], item, seen?.[item.id]) : stamp(item) > stamp(out[i]) ? item : out[i];
        if (next !== out[i]) { out[i] = next; updated++; changed = true; }
      }
    }
    if (changed) patch[key] = out;
  }
  return { patch, added, updated };
}

/* Replacing: this device's library becomes the copy. */
export function replaceLibrary(remote) {
  return Object.fromEntries(SYNCED.map((k) => [k, Array.isArray(remote[k]) ? remote[k] : []]));
}

/* settings that belong to this device, whatever the copy says */
export const DEVICE_SETTINGS = ["syncRev", "syncAt", "syncSeen", "syncBase", "bridgeLan", "bridgeTailnet", "bridgeCardOpen", "dailyBackup", "updateCheck", "defaultsGen"];
const isBridge = (p) => p?.preset === "nova-bridge";
const filled = (v) => v != null && v !== "";

/* The copy's value, with every credential it left blank (a backup sent
   without Include API keys) filled from this device's own. */
export function keepSecrets(theirs, mine) {
  if (Array.isArray(theirs)) return theirs.map((v, i) => keepSecrets(v, !Array.isArray(mine) ? undefined : v?.id ? mine.find((x) => x?.id === v.id) : mine[i]));
  if (!theirs || typeof theirs !== "object") return theirs;
  const out = {};
  for (const [k, v] of Object.entries(theirs)) {
    const own = mine && typeof mine === "object" ? mine[k] : undefined;
    out[k] = CREDENTIAL_KEY.test(k) && typeof v === "string" ? (filled(v) ? v : (own ?? v)) : keepSecrets(v, own);
  }
  return out;
}

/* Union by id: the copy's version of each, or this device's where `ours`
   says so, either with the other's keys where it has none; then what only
   this device has. */
function unionById(mine, theirs, ours = () => false) {
  const own = new Map((mine || []).filter((x) => x?.id).map((x) => [x.id, x]));
  const out = (theirs || []).filter(Boolean).map((x) => {
    const o = own.get(x.id);
    return !o ? x : ours(o, x) ? keepSecrets(o, x) : keepSecrets(x, o);
  });
  const seen = new Set(out.map((x) => x.id || digest(x)));
  for (const x of mine || []) if (x && !seen.has(x.id || digest(x))) out.push(x);
  return out;
}

/* ---------- what this device changed since the last sync ----------

   settings.syncBase: a digest of each setting, of each entry in the lists
   below, and of the appearance, as they were then. A change made here and
   not sent yet is kept through a merge; the rest comes from the copy. */
const LISTS = ["customStyles", "quickReplies", "authorNotePresets", "providers"];
const listDigests = (list) => (Array.isArray(list) ? digests(Object.fromEntries(list.filter((x) => x?.id).map((x) => [x.id, x]))) : {});
const baseOf = (data) => ({
  settings: digests(data.settings, [...LISTS, ...DEVICE_SETTINGS]),
  appearance: digests(data.appearance),
  profile: digests({ username: data.username }),
  ...Object.fromEntries(LISTS.map((k) => [k, listDigests(data.settings?.[k])])),
});
/* What a Send notes: the Bridge's copy is this device now. */
export const syncNote = (data) => ({ syncSeen: chatStamps(data.chats), syncBase: baseOf(data) });
/* What a Get notes. Something kept here over the copy keeps its old digest:
   it still counts as changed here until it is sent. */
function baseAfter(local, remote, out, how) {
  const was = how === "merge" && local.settings?.syncBase;
  const now = baseOf(out);
  if (!was) return now;
  const here = baseOf(local), copy = baseOf(remote);
  for (const [part, of] of Object.entries(now)) for (const [k, d] of Object.entries(of)) {
    const before = was[part]?.[k] ?? "";
    if (d === here[part][k] && d !== copy[part][k] && d !== before) of[k] = before || "-";
  }
  return now;
}

/* The settings a device ends up with after getting the copy. `how` is
   "merge" or "replace". Replacing takes the copy's. Merging takes them too,
   but for what this device changed since the last sync, and joins the lists:
   of an entry on both, the one saved later, else the one changed here. */
export function syncSettings(mine = {}, theirs = {}, how = "merge") {
  const out = keepSecrets({ ...mine, ...theirs }, mine);
  const was = how === "merge" ? mine.syncBase : null;
  for (const k of Object.keys(mine)) if (!LISTS.includes(k) && moved(was?.settings, k, mine[k])) out[k] = mine[k];
  const ours = (k) => (o, x) => how === "merge" && (stamp(o) && stamp(x) && stamp(o) !== stamp(x) ? stamp(o) > stamp(x) : moved(was && (was[k] || {}), o.id, o));
  /* providers: the copy's, this device's keys where it has none, and this
     device's own Nova Bridge (its address and the key it was approved
     with; another device's is no use here) */
  const ownBridges = (mine.providers || []).filter(isBridge);
  out.providers = [...unionById((mine.providers || []).filter((p) => !isBridge(p)), (theirs.providers || []).filter((p) => !isBridge(p)), ours("providers")), ...ownBridges];
  if (!out.providers.some((p) => p.id === out.activeProvider)) {
    const was = (theirs.providers || []).find((p) => p.id === theirs.activeProvider);
    out.activeProvider = (isBridge(was) && ownBridges[0]?.id) || mine.activeProvider || out.providers[0]?.id;
  }
  for (const k of LISTS) if (k !== "providers" && Array.isArray(theirs[k])) out[k] = how === "merge" ? unionById(mine[k], theirs[k], ours(k)) : theirs[k];
  if (out.customStyleId && !(out.customStyles || []).some((x) => x.id === out.customStyleId)) out.customStyleId = "";
  for (const k of DEVICE_SETTINGS) {
    if (k in mine) out[k] = mine[k];
    else delete out[k];
  }
  return out;
}

/* Everything getting the copy changes on this device: the library (merged
   or replaced), settings, appearance (but its UI size) and name. */
export function applySync(local, remote, how = "merge") {
  const library = how === "merge" ? mergeLibrary(local, remote, local.settings?.syncSeen).patch : replaceLibrary(remote);
  const was = how === "merge" ? local.settings?.syncBase : null;
  const changedHere = Object.fromEntries(Object.entries(local.appearance || {}).filter(([k, v]) => moved(was?.appearance, k, v)));
  const appearance = remote.appearance ? { ...local.appearance, ...remote.appearance, ...changedHere, uiScale: local.appearance?.uiScale, bubbleScale: local.appearance?.bubbleScale, skinInChat: local.appearance?.skinInChat } : local.appearance;
  const username = (moved(was?.profile, "username", local.username) && local.username) || remote.username || local.username;
  const settings = syncSettings(local.settings, remote.settings, how);
  settings.syncBase = baseAfter(local, remote, { settings, appearance, username }, how);
  return { ...library, settings, appearance, username };
}
