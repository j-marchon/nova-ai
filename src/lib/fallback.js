/* ---------- the fallback list ----------

   When a reply fails (a used-up quota, no credit, a rate limit), is refused
   (a content filter, a safety stop) or comes back empty, it is asked of the
   next model in the user's list, from any saved provider or Nova Bridge
   service. The list is settings.fallbackList ([{ providerId, model }]), tried
   in order or at random (settings.fallbackMode), and rides in backups and
   sync. A service that ran out is skipped for a while (its Retry-After, else
   ten minutes), so the next reply does not wait on it again.

   This file also keeps the session's tally per service for the Usage tab
   (reset when the app starts; the all-time figures are kept on the device). */

export const COOLDOWN_MS = 10 * 60 * 1000;

export const candidateKey = (c) => `${c.providerId}|${c.model}`;

/* A Bridge reply is counted per subscription ("bridge:hoplite"), anything
   else per saved provider */
export const serviceKey = (provider, model) =>
  provider?.preset === "nova-bridge" ? `bridge:${String(model || "").split("/")[0]}` : provider?.id || "";

/* Ran out, as opposed to failed: worth asking another service */
export function isExhausted(e) {
  if (!e || e.name === "AbortError") return false;
  if (e.status === 429 || e.status === 402 || e.rateLimited) return true;
  return /quota|exhaust|rate.?limit|usage limit|out of credit|insufficient (credit|balance|funds)|limit reached|resource_exhausted/i.test(String(e.message || ""));
}

/* Turned down on purpose (a content filter, a safety stop), as opposed to failed */
export function isRefusal(e) {
  if (!e || e.name === "AbortError") return false;
  if (e.status === 451) return true;
  if (e.status && ![400, 403, 422].includes(e.status)) return false;
  return /refus|content.?filter|safety|moderation|prohibited|blocked|against (our|the) polic/i.test(String(e.message || ""));
}

/* candidate key → until (ms) */
const cooling = new Map();
export function markExhausted(key, retryAfterSec) {
  const ms = Number(retryAfterSec) > 0 ? Number(retryAfterSec) * 1000 : COOLDOWN_MS;
  cooling.set(key, Date.now() + ms);
}
export const coolingUntil = (key) => {
  const t = cooling.get(key) || 0;
  if (t && t <= Date.now()) cooling.delete(key);
  return t > Date.now() ? t : 0;
};
export const clearCooling = (key) => cooling.delete(key);

/* ---------- the session's tally, per service ---------- */

const ALL_KEY = "nova-usage-by-service";
const session = {};
const subs = new Set();
const bump = () => { for (const fn of subs) fn(); };
export const usageStore = {
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  version: 0,
};

function readAll() {
  try { return JSON.parse(localStorage.getItem(ALL_KEY) || "{}") || {}; } catch { return {}; }
}
const add = (row = {}, r, n) => ({
  replies: (row.replies || 0) + n,
  spent: (row.spent || 0) + (Number(r.cost) || 0),
  tokensIn: (row.tokensIn || 0) + (Number(r.tokensIn) || 0),
  tokensOut: (row.tokensOut || 0) + (Number(r.tokensOut) || 0),
  limitAt: row.limitAt || null,
  limitMsg: row.limitMsg || "",
});

/* One finished request's figures (what streamChat and the one-shot calls
   return: cost, tokensIn, tokensOut) */
export function tally(key, r) {
  if (!key || !r || typeof r !== "object") return;
  session[key] = { ...add(session[key], r, 1), limitAt: null, limitMsg: "" };
  const all = readAll();
  all[key] = { ...add(all[key], r, 1), limitAt: null, limitMsg: "" };
  try { localStorage.setItem(ALL_KEY, JSON.stringify(all)); } catch { /* private mode */ }
  usageStore.version++;
  bump();
}

export function noteLimit(key, message) {
  if (!key) return;
  const at = Date.now();
  session[key] = { ...add(session[key], {}, 0), limitAt: at, limitMsg: String(message || "").slice(0, 200) };
  const all = readAll();
  all[key] = { ...add(all[key], {}, 0), limitAt: at, limitMsg: session[key].limitMsg };
  try { localStorage.setItem(ALL_KEY, JSON.stringify(all)); } catch { /* private mode */ }
  usageStore.version++;
  bump();
}

/* { session, all } for one service key */
export const usageOf = (key) => ({ session: session[key] || null, all: readAll()[key] || null });

/* ---------- getting to the fallback list ---------- */

/* the notice's button: App opens the fallback list as a pop-up, wherever we are */
export function openFallbackCard() {
  globalThis.window?.dispatchEvent?.(new CustomEvent("nova-open-fallback"));
}
