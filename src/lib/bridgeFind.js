import { providerFetch } from "./providerTransport.js";
import { BRIDGE_LOCAL, bridgeCandidates, bridgeUrl } from "./providers.js";

/* ---------- finding Nova Bridge ----------

   Nobody should have to type the computer's address. In order, fastest
   first:
     1. the addresses it is likely at (saved, the page's host, last seen LAN
        address, its Tailscale address, localhost), all at once;
     2. in the Android app, a UDP broadcast the bridge answers (NovaLan, a
        small native plugin, since a web page cannot send UDP);
     3. a sweep of this phone's own network, then of the usual home ones,
        for networks that drop broadcasts.
   Resolves to { base, health } for the first bridge that answers, or null.
   With deep: false only the first step runs: cheap enough to repeat
   every few seconds while the bridge is missing. */

export const healthOf = (base) => `${String(base).replace(/\/+$/, "").replace(/\/v1$/, "")}/health`;

/* the bridge's /health reply, or null when nothing answers in time */
export function probe(base, ms = 1800, signal) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  const stop = () => ctl.abort();
  if (signal?.aborted) ctl.abort();
  signal?.addEventListener("abort", stop, { once: true });
  return providerFetch(healthOf(base), { signal: ctl.signal })
    .then((r) => (r.ok ? r.json().catch(() => ({})) : null))
    .then((h) => (h && h.ok !== false ? h : null))
    .catch(() => null)
    .finally(() => { clearTimeout(t); signal?.removeEventListener("abort", stop); });
}

const isNative = () => !!globalThis.window?.Capacitor?.isNativePlatform?.();
const novaLan = () => (isNative() ? globalThis.window.Capacitor.Plugins?.NovaLan || null : null);

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const prefix24 = (ip) => (PRIVATE.test(ip) ? ip.split(".").slice(0, 3).join(".") : "");
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };

/* the most common home router networks, swept last */
const USUAL = ["192.168.1", "192.168.0", "10.0.0", "192.168.68", "192.168.86", "192.168.178", "192.168.50", "192.168.31", "192.168.2", "10.0.1"];

/* Which /24 networks to sweep: the phone's own first, then the networks of
   addresses already known, then the usual ones. */
export function sweepPlan({ own = [], known = [] } = {}) {
  const nets = [...own.map(prefix24), ...known.map((u) => prefix24(hostOf(u) || u)), ...USUAL].filter(Boolean);
  return [...new Set(nets)];
}

/* Probe every address on the networks, a batch at a time, until one
   answers. Unused addresses never answer, so the timeout is kept short:
   on a home network a real reply takes a few milliseconds. */
async function sweep(nets, { port = 5005, signal, onProgress } = {}) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal?.aborted) ctl.abort();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    for (const net of nets) {
      if (ctl.signal.aborted) return null;
      onProgress?.(net);
      const hosts = Array.from({ length: 254 }, (_, i) => `${net}.${i + 1}`);
      let hit = null;
      const BATCH = 64;
      for (let i = 0; i < hosts.length && !hit && !ctl.signal.aborted; i += BATCH) {
        const batch = hosts.slice(i, i + BATCH).map((h) => `http://${h}:${port}/v1`);
        const replies = await Promise.all(batch.map((b) => probe(b, 900, ctl.signal)));
        const at = replies.findIndex(Boolean);
        if (at >= 0) hit = { base: batch[at], health: replies[at] };
      }
      if (hit) return hit;
    }
    return null;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

/* First answer among several addresses, in their given order of preference.
   `slow`: an address given longer (Tailscale, which may go through a relay). */
const TAILNET_MS = 4000;
async function firstOf(bases, ms, signal, slow = "") {
  if (!bases.length) return null;
  /* settled as soon as the best answer is known: one that answered with
     every address ranked above it already failed (so a slow Tailscale
     probe never holds up a Bridge found at home) */
  return new Promise((resolve) => {
    const replies = bases.map(() => undefined);
    const settle = () => {
      for (let i = 0; i < bases.length; i++) {
        if (replies[i] === undefined) return;
        if (replies[i]) return resolve({ base: bases[i], health: replies[i] });
      }
      resolve(null);
    };
    bases.forEach((b, i) => probe(b, b === slow ? TAILNET_MS : ms, signal).then((h) => { replies[i] = h || null; settle(); }));
  });
}

export async function findBridge({ saved, lan, tailnet, pageHost, deep = true, signal, onProgress } = {}) {
  const near = await firstOf(bridgeCandidates({ saved, lan, tailnet, pageHost }), 1800, signal, tailnet && bridgeUrl(tailnet));
  if (near || !deep || signal?.aborted) return near;

  /* In a browser the bridge is at localhost or the page's own host, both
     already tried; only the phone app has a network to search. */
  if (!isNative()) return null;

  const port = Number(new URL(saved || lan || BRIDGE_LOCAL).port) || 5005;
  let own = [];
  const plugin = novaLan();
  if (plugin) {
    onProgress?.("broadcast");
    try {
      const r = await plugin.discover({ port, timeout: 1500 });
      own = (r?.addresses || []).map((a) => a.address).filter((a) => PRIVATE.test(a));
      const heard = (r?.found || []).map((f) => bridgeUrl(`${f.host}:${f.port || port}`));
      const hit = await firstOf(heard, 2500, signal);
      if (hit) return hit;
    } catch { /* an app build without the plugin: sweep instead */ }
  }
  if (signal?.aborted) return null;
  /* Knowing the phone's own network, that is the one to sweep. Not knowing
     it (no plugin), the known ones and the three most common. */
  const known = [saved, lan, pageHost].filter(Boolean);
  const nets = own.length ? sweepPlan({ own }).slice(0, own.length) : sweepPlan({ known }).slice(0, known.length + 3);
  return sweep(nets, { port, signal, onProgress });
}

/* One search at a time, shared: the Providers card, the launch check and a
   failed chat request can all ask at once without three sweeps running. */
let running = null;
export function findBridgeOnce(opts) {
  // A stopped chat must not cancel discovery for other callers.
  if (opts?.signal) return findBridge(opts);
  if (!running) running = findBridge(opts).finally(() => { running = null; });
  return running;
}

/* The page's host, when the app was opened from a computer's address. */
export const pageHost = () => (typeof location !== "undefined" && /^https?:$/.test(location.protocol) ? location.hostname : "");

/* ---------- finding a local model server ----------

   Looks on this device, at the saved address and on the computer the Bridge
   was last seen on, then on the home network: a server that hosts for the
   phone may answer only at the computer's network address. */
const LOCAL_PORTS = [
  { port: 5001, name: "KoboldCpp", protocol: "text" },
  { port: 8080, name: "llama.cpp", protocol: "openai" },
  { port: 11434, name: "Ollama", protocol: "openai" },
  { port: 1234, name: "LM Studio", protocol: "openai" },
];
const rootOf = (base) => String(base).replace(/\/+$/, "").replace(/\/v1$/, "");
const portOf = (u) => { try { return Number(new URL(u).port); } catch { return 0; } };
const known = (port) => LOCAL_PORTS.find((p) => p.port === port);

/* `run(signal)` with a time limit; null when it fails or runs out */
async function within(ms, signal, run) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  const stop = () => ctl.abort();
  if (signal?.aborted) ctl.abort();
  signal?.addEventListener("abort", stop, { once: true });
  try { return await run(ctl.signal); } catch { return null; } finally {
    clearTimeout(t);
    signal?.removeEventListener("abort", stop);
  }
}

/* PolyStrata is a fork of Strata and both call themselves "strata"; only the
   title of their page tells them apart. */
export const strataName = (base, ms = 1400, signal) => within(ms, signal, async (sig) =>
  /<title>\s*PolyStrata/i.test(await (await providerFetch(`${rootOf(base)}/`, { signal: sig })).text()) ? "PolyStrata" : "Strata").then((n) => n || "Strata");

/* What runs at an address: { base, name, protocol, kind }, or null */
async function identify(base, { key = "", ms = 1400, signal } = {}) {
  const root = rootOf(base);
  const [ver, health, models] = await within(ms, signal, (sig) => Promise.all(["/api/extra/version", "/health", "/v1/models"].map((path) =>
    providerFetch(`${root}${path}`, { signal: sig, ...(key ? { headers: { Authorization: `Bearer ${key}` } } : {}) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)))) || [];
  const found = (name, protocol, kind) => ({ base: `${root}/v1`, name, protocol, kind });
  if (ver?.result === "KoboldCpp") return found("KoboldCpp", "text", "koboldcpp");
  if (health?.service === "strata") {
    const name = await strataName(root, ms, signal);
    return found(name, "openai", name.toLowerCase());
  }
  if (!models?.data && !models?.models) return null;
  const usual = known(portOf(root));
  return found(usual && usual.port !== 5001 ? usual.name : "Local server", "openai", { 8080: "llama.cpp", 11434: "ollama", 1234: "lmstudio" }[usual?.port] || "server");
}

/* A typed address. Without a port, every usual port is tried. */
export async function findServerAt(address, key = "") {
  let u;
  try { u = new URL(address); } catch { return []; }
  const bases = u.port || u.protocol === "https:" ? [address] : LOCAL_PORTS.map((p) => `http://${u.hostname}:${p.port}`);
  return (await Promise.all(bases.map((b) => identify(b, { key, ms: 4000 })))).filter(Boolean);
}

/* this device's own addresses on the network; a plain browser cannot know them */
async function ownAddresses() {
  try {
    const list = isNative()
      ? ((await novaLan()?.discover({ port: 5005, timeout: 800 }))?.addresses || []).map((a) => a.address)
      : await globalThis.window?.novaDesktop?.addresses?.();
    return (list || []).filter((a) => PRIVATE.test(a));
  } catch { return []; }
}

/* Every server found, this device's first. Stops at the nearby ones when
   there are any, unless `all`. `onFound` gets the list as it grows. */
export async function findLocalServers({ saved, bridgeLan, all = false, signal, onFound } = {}) {
  const own = await ownAddresses();
  const hits = [];
  const add = (hit) => {
    if (!hit || hits.some((h) => h.base === hit.base)) return;
    /* the same server, seen again at this device's network address */
    const twin = (a, b) => own.includes(hostOf(a.base)) && hostOf(b.base) === "localhost" && portOf(a.base) === portOf(b.base);
    if (hits.some((h) => twin(hit, h))) return;
    hits.push(hit);
    onFound?.([...hits]);
  };
  const hosts = [...new Set(["localhost", pageHost().replace("127.0.0.1", "localhost"), hostOf(bridgeLan)].filter(Boolean))];
  const near = [...new Set([saved && rootOf(saved), ...hosts.flatMap((h) => LOCAL_PORTS.map((p) => `http://${h}:${p.port}`))].filter(Boolean))];
  (await Promise.all(near.map((b) => identify(b, { signal })))).forEach(add);
  if (hits.length && !all) return hits;

  /* the usual networks are a guess, so they are tried only until one has a server */
  const seen = [saved, bridgeLan, pageHost()].filter(Boolean);
  const nets = own.length ? sweepPlan({ own }).slice(0, new Set(own.map(prefix24)).size) : sweepPlan({ known: seen }).slice(0, seen.length + 3);
  const before = hits.length;
  for (const net of nets) {
    if (signal?.aborted || (!own.length && hits.length > before)) break;
    const queue = LOCAL_PORTS.flatMap((p) => Array.from({ length: 254 }, (_, i) => `http://${net}.${i + 1}:${p.port}`)).filter((b) => !near.includes(b));
    /* one cheap request each: an unused address never answers, a real one takes milliseconds */
    await Promise.all(Array.from({ length: 128 }, async () => {
      while (queue.length && !signal?.aborted) {
        const root = queue.shift();
        if (await within(900, signal, (sig) => providerFetch(`${root}/v1/models`, { signal: sig }))) add(await identify(root, { signal }));
      }
    }));
  }
  return hits;
}
