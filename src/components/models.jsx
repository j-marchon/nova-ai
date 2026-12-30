import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronRight, RefreshCw, Search, Star, X } from "lucide-react";
import { AccBtn, Button, Modal, Popover, Row, Skeleton, inputCls } from "./ui.jsx";
import { activeModel, fetchOpenAIModels, fetchProviderModels, priceLabel, providerOf, savedProviderModels, sourceOf } from "../lib/api.js";
import { LOCAL_PRESETS, activeProvider, isLocalProvider, patchProvider } from "../lib/providers.js";
import { forgetHealth, healthRev, loadHealth, peekHealth, retirement, subscribeHealth } from "../lib/modelHealth.js";
import { cleanModelName, fetchLocalServer, localName, localServerOf, subscribeLocal } from "../lib/localServer.js";
import { findLocalServers } from "../lib/bridgeFind.js";
import { withThinking } from "../lib/styles.js";
import { isWide } from "../lib/wide.js";
import { modelLabel } from "../lib/models.js";
import { SERVICES, serviceOf } from "./serviceMarks.jsx";
import { useLocalServers } from "./LocalServer.jsx";
import { ThinkingRow } from "./ThinkingRow.jsx";
export { modelLabel };

/* What is actually answering right now. A local server runs whatever it has
   loaded, whatever was picked, so it is asked. */
export function useEndpointLabel(settings) {
  const [loaded, setLoaded] = useState(null);
  /* "loading" | "ok" | "fail" — only meaningful for a local server */
  const [status, setStatus] = useState("loading");
  const p = providerOf(settings);
  const src = sourceOf(settings);
  const id = activeModel(settings);
  /* only a local server with nothing picked is asked what it has loaded */
  const ask = src === "local" ? p.base : "";
  /* a server that comes back is asked again */
  const online = useSyncExternalStore(subscribeLocal, () => (ask ? !!localServerOf(ask)?.online : false));

  useEffect(() => {
    if (!ask) { setLoaded(null); setStatus("loading"); return; }
    let alive = true;
    setLoaded(null);
    setStatus("loading");
    fetchOpenAIModels(ask, p.key)
      .then((l) => {
        if (!alive) return;
        /* LM Studio and Ollama list every model they have: the picked one is the one that answers */
        const m = l?.find((x) => x.id === p.model) || l?.[0];
        /* KoboldCpp reports things like "koboldcpp/L3-8B-Stheno-v3.2.Q4_K_M" */
        setLoaded(cleanModelName(m?.name || m?.id) || "Local server");
        setStatus("ok");
      })
      .catch(() => { if (alive) { setLoaded("Local server"); setStatus("fail"); } });
    return () => { alive = false; };
  }, [ask, p.key, p.model, online]);

  const base = { isLocal: src === "local" || src === "nova-bridge", isGoogle: src === "google", provider: p.name, src };
  /* `picked`: a model is set (or a local server reports one loaded) */
  if (ask) return { ...base, status, picked: status === "ok", label: loaded || "Local server", full: loaded ? `${loaded} · ${p.name}` : p.base };
  return { ...base, status: "ok", picked: !!id, label: id ? modelLabel(id, src) : "Choose a model", full: id ? `${id} · ${p.name}` : p.name };
}

/* ============================================================
   the model picker
   ============================================================

   One picker for every provider: its own live list, nothing curated and no
   descriptions. Search (every word must match), a price sort, a free filter
   and, on OpenRouter, a real availability check: a row shows whether
   anything is serving the model right now (asked per model as it scrolls
   into view, kept five minutes), whether the key's account may use it, and
   whether it is being retired. Sync asks for the list and every check
   again. Favourites, sort and filters belong to the provider entry.

   `current` and `onPick` let a caller pick for something other than the chat
   (the card writer, pictures, voice); `kind` ("text", "image", "speech")
   says which list, and `providerId` which saved provider's. */

const SORTS = [
  { id: "default", label: "Default" },
  { id: "price-asc", label: "Price: low to high" },
  { id: "price-desc", label: "Price: high to low" },
];

const PAGE = 50;
const noop = () => () => {};

/* Cost of a typical turn, for sorting: prompts are most of the tokens, so
   input price is weighted the way a chat actually spends. */
const turnCost = (m) => m.pricing.prompt * 4 + m.pricing.completion;

const ago = (at, now) => {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

/* What is known about one model's availability: { tone, label } or null */
function statusOf(m, health) {
  if (m.missing) return { tone: "down", label: "Not in this provider's list" };
  if (m.blocked) return { tone: "down", label: "Your OpenRouter settings rule it out" };
  const gone = retirement(m);
  if (gone?.gone) return { tone: "down", label: "Retired" };
  if (health?.state === "down") return { tone: "down", label: health.reason };
  if (health?.state === "degraded") return { tone: "warn", label: health.reason };
  if (gone) return { tone: "warn", label: gone.label };
  if (health?.state === "ok") return { tone: "ok", label: health.reason };
  return null;
}

/* one model in the list; outside the list and memoised, so typing in the
   search or ticking a filter redraws only the rows that changed */
const Item = memo(function Item({ m, on, fav, onPick, onToggleFav, priced, live, bridge }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!live || seen) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: "240px" });
    io.observe(el);
    return () => io.disconnect();
  }, [live, seen]);
  useEffect(() => { if (live && seen && !m.blocked && !m.missing) loadHealth(m.id); }, [live, seen, m.id, m.blocked, m.missing]);
  const health = useSyncExternalStore(live ? subscribeHealth : noop, () => (live ? peekHealth(m.id) : undefined));
  const status = statusOf(m, health);
  const price = priced ? (m.pricing ? priceLabel(m.pricing) : m.free ? "Free" : null) : null;
  const svc = bridge ? serviceOf(m.id) : null;
  const tone = status?.tone === "down" ? "var(--nv-danger)" : undefined;
  return (
    <Row
      ref={ref}
      className="nv-pick-model"
      pic={svc ? <svc.Mark size={18} /> : null}
      label={m.name}
      sub={price || status ? <>{price}{price && status && " · "}{status && <span style={{ color: tone }}>{status.label}</span>}</> : null}
      data-on={on ? "1" : undefined}
      data-service={svc?.id}
      data-down={status?.tone === "down" ? "1" : undefined}
      onClick={() => onPick(m.id)}
      aria-label={`${m.name}${svc ? `, ${svc.name}` : ""}${status ? `, ${status.label}` : ""}`}
      aria-current={on || undefined}
      trailing={(
        <Button
          variant="icon"
          onClick={() => onToggleFav(m.id)}
          aria-pressed={fav}
          aria-label={fav ? "Remove from favourites" : "Add to favourites"}
        >
          <Star size={16} style={fav ? { color: "var(--nv-key)", fill: "var(--nv-key)" } : { color: "var(--nv-faint)" }} />
        </Button>
      )}
    />
  );
});

/* The picker in its own window: at the button that opened it on a computer
   (`anchor`), in the middle without one, a page of its own on a phone.
   `bare` leaves the window out: the list fills its container and scrolls
   by itself, for a panel that is already there. */
export function ModelPicker({ settings, onChange, onClose, onProviders, current, onPick, kind, providerId, title, anchor, bare = false }) {
  const list = <ModelList settings={settings} onChange={onChange} onDone={onClose} onProviders={onProviders} current={current} onPick={onPick} kind={kind} providerId={providerId} />;
  const name = title || (kind === "image" ? "Choose a picture model" : kind === "speech" ? "Choose a voice model" : "Choose a model");
  if (bare) return <div className="nv-picker-bare">{list}</div>;
  return anchor && isWide()
    ? <Popover anchor={anchor} title={name} width={380} onClose={onClose}>{list}</Popover>
    : <Modal title={name} onClose={onClose} screen={!isWide()}>{list}</Modal>;
}

/* The picker itself, with no window around it. Picking for the chat it shows
   every provider as a group, the one in use first and open; a pick in
   another group moves the chat to that provider. Picking for something else
   (`onPick`, `providerId`) shows that one provider and moves nothing.
   `onDone` runs after a pick (a window closes itself there). */
export function ModelList({ settings, onChange, onDone, onProviders, current, onPick, kind = "text", providerId }) {
  const all = settings.providers || [];
  const forChat = !onPick && !providerId && kind === "text";
  const [first] = useState(() => (providerId && all.find((p) => p.id === providerId)) || activeProvider(settings));
  /* the order holds while the list is open: a pick must not move the rows under the finger */
  const provider = all.find((p) => p.id === first?.id) || activeProvider(settings);
  const providers = forChat ? [provider, ...all.filter((p) => p.id !== provider?.id)].filter(Boolean) : provider ? [provider] : [];
  const active = activeProvider(settings);
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [open, setOpen] = useState(() => new Set([provider?.id]));
  const body = useRef(null);
  /* Each change builds on the one before it, even two in the same frame: the
     settings in props only catch up on the next render. */
  const latest = useRef(settings);
  latest.current = settings;
  const save = useCallback((id, patch, more) => {
    const next = { ...patchProvider(latest.current, id, patch), ...more };
    latest.current = { ...latest.current, ...next };
    onChange(next);
  }, [onChange]);
  const pick = (id, patch, p) => {
    if (onPick) onPick(id);
    else save(p.id, patch, forChat && active?.id !== p.id ? { activeProvider: p.id } : null);
    onDone?.();
  };

  if (!provider) {
    return (
      <div className="py-6 text-center space-y-3">
        <p className="text-sm text-zinc-300">No provider added yet.</p>
        {onProviders && <AccBtn onClick={onProviders}>Add a provider</AccBtn>}
      </div>
    );
  }
  return (
    <div className="nv-picker">
      <div className="nv-picker-head">
        <div className="relative">
          <Search size={16} className="nv-picker-glass" aria-hidden="true" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) body.current.querySelector(".nv-pick-model button")?.click(); }}
            placeholder="Search, or type a model id"
            aria-label="Search models"
            className={`${inputCls} w-full`}
            style={{ paddingInline: 38 }}
          />
          {q && <Button variant="icon" icon={X} onClick={() => setQ("")} aria-label="Clear search" className="absolute right-0 top-1/2 -translate-y-1/2" />}
        </div>
      </div>
      <div ref={body} className="nv-picker-body">
        {forChat && !dq.trim() && <ThinkingRow settings={settings} onChange={(v) => onChange({ modelThinking: withThinking(latest.current, v).modelThinking })} />}
        {providers.map((p) => (
          <ProviderGroup
            key={p.id}
            provider={p}
            kind={kind}
            picked={current ?? (kind === "text" && (!forChat || p.id === active?.id) ? activeModel(settings) : "")}
            lead={p.id === provider.id}
            open={open.has(p.id)}
            onToggle={providers.length > 1 ? () => setOpen((s) => { const n = new Set(s); if (!n.delete(p.id)) n.add(p.id); return n; }) : null}
            query={dq.trim()}
            latest={latest}
            onSave={save}
            onPick={pick}
            onServer={!onPick ? (patch) => save(p.id, patch) : null}
            onProviders={onProviders}
            bridgeLan={settings.bridgeLan}
          />
        ))}
      </div>
    </div>
  );
}

/* what a model list for chatting leaves out: ids that only take jobs in bulk */
const BATCH = /\(batch\)|[-:/]batch$/i;

function ProviderGroup({ provider, kind, picked, lead, open, onToggle, query, latest, onSave, onPick, onServer, onProviders, bridgeLan }) {
  "use no memo"; // a local server's details change without the props
  useLocalServers();
  const isOR = provider.preset === "openrouter";
  const bridge = provider.preset === "nova-bridge";
  const local = kind === "text" && isLocalProvider(provider);
  const name = local ? localName(provider) : provider.name;
  const wanted = open || !!query;
  const [list, setList] = useState(() => savedProviderModels(provider, kind));
  const [err, setErr] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [limit, setLimit] = useState(PAGE);
  const [onlyFavs, setOnlyFavs] = useState(false);
  useEffect(() => setLimit(PAGE), [query]);
  /* stars are kept per kind of model, so a picture model never lands among the chat ones */
  const favKey = kind === "text" ? "favorites" : `favorites_${kind}`;
  const favs = provider[favKey] || EMPTY;
  const sort = provider.sort || "default";
  /* the Bridge is subscriptions, not prices: its filter is the service */
  const freeOnly = !bridge && !!provider.freeOnly;
  const service = bridge && SERVICES[provider.service] ? provider.service : "all";
  const availOnly = !!provider.availableOnly;
  const save = useCallback((patch) => onSave(provider.id, patch), [onSave, provider.id]);

  /* asked again whenever the provider, its address or its key changes */
  const listKey = `${provider.id}|${provider.base}|${provider.key}|${provider.protocol}|${kind}|${(provider.models || []).join(",")}`;
  const load = useCallback((fresh) => {
    let alive = true;
    setErr(null);
    setSyncing(true);
    /* the list this provider gave last time shows straight away, until the new one is in */
    if (!fresh) setList(savedProviderModels(provider, kind));
    if (local) fetchLocalServer(provider.base, provider.key, { fresh });
    fetchProviderModels(provider, { fresh, kind })
      .then((l) => { if (alive) { setList(l); setNow(Date.now()); } })
      .catch((e) => { if (alive) setErr(e.message); })
      .finally(() => { if (alive) setSyncing(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);
  useEffect(() => (wanted ? load(false) : undefined), [load, wanted]);
  useEffect(() => { if (!open) return; const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, [open]);
  const sync = () => { forgetHealth(); load(true); };

  /* only OpenRouter can be asked who serves a model */
  const live = isOR && (kind === "text" || kind === "image");
  const rev = useSyncExternalStore(live && availOnly ? subscribeHealth : noop, () => (live && availOnly ? healthRev() : 0));

  /* lower-cased once per list, not once per keystroke */
  const hay = useMemo(() => (list || []).filter((m) => kind !== "text" || !BATCH.test(m.name) && !BATCH.test(m.id)).map((m) => ({ m, h: `${m.name} ${m.id}`.toLowerCase() })), [list, kind]);
  const byId = useMemo(() => new Map((list || []).map((m) => [m.id, m])), [list]);
  const hasPrices = useMemo(() => !bridge && !!list?.some((m) => m.pricing), [list, bridge]);
  const canFilterFree = !bridge && (hasPrices || !!list?.some((m) => m.free));
  /* the services the Bridge offers right now, in its own order */
  const services = useMemo(() => (bridge ? [...new Set((list || []).map((m) => serviceOf(m.id)?.id).filter(Boolean))] : []), [list, bridge]);
  /* a local server with no model picked runs the one it loaded */
  const inUse = local && picked === "local" ? hay[0]?.m.id || "" : picked;

  const rows = useMemo(() => {
    const listed = !!list?.length;
    const info = (id) => byId.get(id) || { id, name: id, ctx: null, pricing: null, free: id.endsWith(":free"), missing: listed };
    let r = onlyFavs ? favs.map(info) : hay.map((x) => x.m);
    if (freeOnly && canFilterFree) r = r.filter((m) => m.free);
    if (live && availOnly) r = r.filter((m) => statusOf(m, peekHealth(m.id))?.tone !== "down");
    /* a saved service the list lacks right now filters nothing: it would empty the list and hide its own switch */
    if (service !== "all" && services.includes(service)) r = r.filter((m) => serviceOf(m.id)?.id === service);
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length) {
      const text = new Map(hay.map((x) => [x.m.id, x.h]));
      const phrase = terms.join(" ");
      const hayOf = (m) => text.get(m.id) || `${m.name} ${m.id}`.toLowerCase();
      const score = (m) => (m.name.toLowerCase().startsWith(phrase) ? 0 : hayOf(m).includes(phrase) ? 1 : 2);
      r = r.filter((m) => { const t = hayOf(m); return terms.every((w) => t.includes(w)); });
      r = r.map((m) => [score(m), m]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    }
    if (hasPrices && sort !== "default") {
      const dir = sort === "price-asc" ? 1 : -1;
      /* unknown prices last either way */
      r = [...r].sort((a, b) => (!a.pricing - !b.pricing) || (a.pricing && b.pricing ? dir * (turnCost(a) - turnCost(b)) : 0));
    }
    /* the model in use always leads the list */
    if (inUse) {
      const at = r.findIndex((m) => m.id === inUse);
      if (at > 0) r = [r[at], ...r.slice(0, at), ...r.slice(at + 1)];
      else if (at < 0 && !terms.length && inUse !== "local" && list) r = [info(inUse), ...r];
    }
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hay, byId, list, onlyFavs, favs, freeOnly, canFilterFree, availOnly, live, query, sort, hasPrices, inUse, rev, service, services]);

  const shown = rows.slice(0, limit);

  /* with "available" on, the first screens of the result are checked
     without waiting for each row to scroll into view */
  const watch = wanted && live && availOnly ? rows.slice(0, 80).map((m) => m.id).join("\n") : "";
  useEffect(() => { if (watch) watch.split("\n").forEach((id) => loadHealth(id)); }, [watch]);

  const toggleFav = useCallback((id) => {
    const cur = latest.current.providers?.find((p) => p.id === provider.id)?.[favKey] || [];
    save({ [favKey]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  }, [save, latest, provider.id, favKey]);

  const pickRef = useRef(null);
  pickRef.current = (id) => {
    const ctx = byId.get(id)?.ctx;
    /* KoboldCpp and llama.cpp answer with whatever they loaded: naming today's file would be wrong tomorrow */
    const one = local && ["koboldcpp", "llama.cpp"].includes(localServerOf(provider.base)?.kind);
    onPick(id, { model: one ? "" : id, ...(ctx ? { modelContexts: { ...provider.modelContexts, [id]: ctx } } : {}) }, provider);
  };
  const pick = useCallback((id) => pickRef.current(id), []);

  /* while searching, only groups with something to show */
  if (query && !rows.length && !lead) return null;
  const total = hay.length;
  const filtered = rows.length !== total;
  const state = err ? (local ? "Not answering" : "No answer")
    : !list ? (wanted ? "Loading" : "")
    : `${query || (open && filtered) ? `${rows.length} of ${total}` : total} model${total === 1 ? "" : "s"}`;
  const many = services.length > 1 || total > 7 || favs.length > 0 || freeOnly || availOnly || service !== "all";
  const Head = onToggle && !query ? "button" : "div";
  const flat = query || open;
  return (
    <section className="nv-pick-group" aria-label={name}>
      <div className="nv-pick-head">
        <Head {...(Head === "button" ? { type: "button", onClick: onToggle, "aria-expanded": open } : {})} className="nv-pick-name">
          {Head === "button" && <ChevronRight size={14} aria-hidden="true" data-open={open ? "1" : undefined} />}
          <span className="truncate">{name}</span>
          <span className="nv-pick-count" role="status">{state}</span>
        </Head>
        {flat && !err && (
          <Button variant="icon" onClick={sync} disabled={syncing} aria-label={`Sync ${name}'s models`} data-tip={list?.syncedAt ? `Synced ${ago(list.syncedAt, now)}` : "Sync"}>
            <RefreshCw size={14} />
          </Button>
        )}
      </div>
      {flat && (
        <>
          {many && !err && (
            <div className="nv-pick-filters">
              {services.length > 1 && [["all", "All"], ...services.map((id) => [id])].map(([id, label]) => {
                const Mark = SERVICES[id]?.Mark;
                return <Button key={id} size="sm" selected={service === id} aria-pressed={service === id} aria-label={label ? "All services" : `${SERVICES[id].name} only`} onClick={() => { save({ service: id }); setLimit(PAGE); }}>{label || <Mark size={15} />}</Button>;
              })}
              {(favs.length > 0 || onlyFavs) && <Button size="sm" selected={onlyFavs} aria-pressed={onlyFavs} icon={Star} aria-label="Favourites only" onClick={() => { setOnlyFavs(!onlyFavs); setLimit(PAGE); }} />}
              {canFilterFree && <Button size="sm" selected={freeOnly} aria-pressed={freeOnly} aria-label="Free only" onClick={() => { save({ freeOnly: !freeOnly }); setLimit(PAGE); }}>Free</Button>}
              {live && <Button size="sm" selected={availOnly} aria-pressed={availOnly} aria-label="Hide unavailable" data-tip="Checked as you scroll" onClick={() => { save({ availableOnly: !availOnly }); setLimit(PAGE); }}>Available</Button>}
              {hasPrices && (
                <Button
                  size="sm" selected={sort !== "default"}
                  icon={sort === "price-asc" ? ArrowUp : sort === "price-desc" ? ArrowDown : ArrowDownUp}
                  aria-label={`Sort by price, now ${SORTS.find((x) => x.id === sort)?.label.toLowerCase()}`}
                  onClick={() => save({ sort: SORTS[(SORTS.findIndex((x) => x.id === sort) + 1) % SORTS.length].id })}
                >Price</Button>
              )}
            </div>
          )}

          {!list && !err && (
            <div className="space-y-1.5 py-1" aria-busy="true" aria-label={`Loading ${name}'s models`}>
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[44px] w-full rounded-xl" />)}
            </div>
          )}
          {err && !query && (local
            ? <NoServer provider={provider} name={name} busy={syncing} onRetry={sync} bridgeLan={bridgeLan} onFound={onServer} />
            : (
              <div className="nv-pick-note">
                <p>{err}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" icon={RefreshCw} onClick={sync} disabled={syncing}>Try again</Button>
                  {onProviders && <Button size="sm" onClick={onProviders}>Open providers</Button>}
                </div>
              </div>
            ))}

          {/* a server that is off keeps no list worth picking from */}
          {!(err && local) && shown.map((m) => <Item key={m.id} m={m} on={inUse === m.id} fav={favs.includes(m.id)} onPick={pick} onToggleFav={toggleFav} priced={!bridge} live={live} bridge={bridge} />)}
          {rows.length > shown.length && (
            <Button size="sm" variant="ghost" onClick={() => setLimit((n) => n + 100)} className="w-full">Show {Math.min(100, rows.length - shown.length)} more</Button>
          )}
          {!rows.length && !query && list && !err && (
            <p className="nv-pick-note">{onlyFavs && !favs.length ? "Nothing starred yet." : total ? "Nothing matched. A filter is on." : "This provider gives no list. Type a model id in the search."}</p>
          )}
          {/* any id the list does not show: a brand-new model, or a server that does not publish its list */}
          {query && lead && !byId.has(query) && !/\s/.test(query) && (
            <Row className="nv-pick-model" label={`Use "${query}"`} sub={`As a model id on ${name}`} onClick={() => pick(query.replace(/^models\//, ""))} chevron={false} />
          )}
          {query && !rows.length && /\s/.test(query) && <p className="nv-pick-note">Nothing matched.</p>}
        </>
      )}
    </section>
  );
}

const EMPTY = [];

/* A local server that is off: what was asked, what to look at, and again. */
function NoServer({ provider, name, busy, onRetry, bridgeLan, onFound }) {
  const [looking, setLooking] = useState(false);
  const app = name === "Local server" || !LOCAL_PRESETS.some((p) => p.name === name) ? "the server" : name;
  const search = async () => {
    setLooking(true);
    try {
      const [hit] = await findLocalServers({ saved: provider.base, bridgeLan });
      if (hit) onFound({ base: hit.base, protocol: hit.protocol });
    } finally { setLooking(false); }
  };
  return (
    <div className="nv-pick-note" role="alert">
      <p>Asked <span className="nv-pick-address">{provider.base || "no address"}</span> and got no answer.</p>
      <ul>
        <li>Is {app} running, with a model loaded?</li>
        <li>Is this device on the same network?</li>
        <li>Is the address still right?</li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={RefreshCw} onClick={onRetry} disabled={busy}>{busy ? "Asking" : "Try again"}</Button>
        {onFound && <Button size="sm" icon={Search} onClick={search} disabled={looking}>{looking ? "Searching" : "Search network"}</Button>}
      </div>
    </div>
  );
}
