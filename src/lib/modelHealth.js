/* ============================================================
   Is this model really there right now?

   OpenRouter's catalogue lists a model long after nothing serves it, so a
   row in the list says nothing about whether a reply will come. Each model's
   endpoints say it: the providers serving it, each with a status (0 is
   healthy, below 0 is degraded or down) and its uptime over the last 30
   minutes. Asked per model, so only for the rows a person is looking at,
   never the whole catalogue; answers are kept for five minutes.

   state: "ok" | "degraded" | "down" (nothing serves it, or everything that
   does is failing). A model that cannot be asked about is simply unknown
   (no entry), never shown as down.
   ============================================================ */

import { send } from "./api.js";

const TTL = 5 * 60 * 1000;
const WIDTH = 4;
const entries = new Map();   // id -> { at, value }
const waiting = new Map();   // id -> Promise
const listeners = new Set();
let queue = [];
let running = 0;

/* { state, up, total, uptime, reason } from OpenRouter's endpoint list */
export function readHealth(endpoints) {
  const list = Array.isArray(endpoints) ? endpoints : [];
  if (!list.length) return { state: "down", up: 0, total: 0, uptime: 0, reason: "No provider is serving it" };
  const up = list.filter((e) => e.status === 0 || e.status == null);
  const uptimes = up.map((e) => Number(e.uptime_last_30m)).filter(Number.isFinite);
  const uptime = uptimes.length ? Math.max(...uptimes) : null;
  if (!up.length) return { state: "down", up: 0, total: list.length, uptime: 0, reason: `Failing · ${list.length} provider${list.length === 1 ? "" : "s"} down` };
  if (uptime != null && uptime < 50) return { state: "down", up: up.length, total: list.length, uptime, reason: `Failing · ${Math.round(uptime)}% uptime` };
  const shaky = (uptime != null && uptime < 90) || up.length < list.length / 2;
  return {
    state: shaky ? "degraded" : "ok",
    up: up.length,
    total: list.length,
    uptime,
    reason: shaky ? `Degraded · ${up.length} of ${list.length} up${uptime != null ? `, ${Math.round(uptime)}% uptime` : ""}` : `Available · ${up.length} provider${up.length === 1 ? "" : "s"}`,
  };
}

/* "Retires Dec 11" for a model OpenRouter has dated; "" when it has not. A
   date already gone counts as gone. */
export function retirement(model, now = Date.now()) {
  const at = Date.parse(model?.expires || "");
  if (!Number.isFinite(at)) return null;
  const days = Math.ceil((at - now) / 86400000);
  if (days < 0) return { gone: true, label: "Retired" };
  if (days > 45) return null;
  return { gone: false, label: days <= 1 ? "Retires tomorrow" : `Retires in ${days} days` };
}

export const peekHealth = (id) => {
  const e = entries.get(id);
  return e && Date.now() - e.at < TTL ? e.value : undefined;
};
export const healthAge = (id) => entries.get(id)?.at || 0;

export function subscribeHealth(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let rev = 0;
export const healthRev = () => rev;
const announce = () => { rev++; listeners.forEach((fn) => fn()); };

function pump() {
  while (running < WIDTH && queue.length) {
    const job = queue.shift();
    running++;
    job().finally(() => { running--; pump(); });
  }
}

/* Ask about one model (once at a time per id). `fresh` ignores what is kept.
   Resolves to the health, or null when OpenRouter would not say. */
export function loadHealth(id, { fresh = false } = {}) {
  if (!fresh && peekHealth(id)) return Promise.resolve(peekHealth(id));
  if (waiting.has(id)) return waiting.get(id);
  const p = new Promise((resolve) => {
    queue.push(async () => {
      try {
        const res = await send(`https://openrouter.ai/api/v1/models/${id.split("/").map(encodeURIComponent).join("/")}/endpoints`);
        if (!res.ok) return resolve(null);
        const data = await res.json().catch(() => null);
        if (!data?.data) return resolve(null);
        const value = readHealth(data.data.endpoints);
        entries.set(id, { at: Date.now(), value });
        announce();
        resolve(value);
      } catch { resolve(null); }
      finally { waiting.delete(id); }
    });
    pump();
  });
  waiting.set(id, p);
  return p;
}

/* a person left the list: what has not started yet is not worth asking */
export function dropQueued() { queue = []; }

/* forget everything (Sync) */
export function forgetHealth() { entries.clear(); announce(); }
