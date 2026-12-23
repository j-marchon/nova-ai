import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDownUp, Ban, Check, ChevronRight, CircleAlert, CircleCheck, RefreshCw, Search, Star, X } from "lucide-react";
import { AccBtn, Button, Modal, Segmented, Skeleton, TextInput, ToggleRow, selStyle } from "./ui.jsx";
import { activeModel, fetchOpenAIModels, fetchProviderModels, priceLabel, providerOf, savedProviderModels, sourceOf } from "../lib/api.js";
import { activeProvider, isLocalProvider, patchProvider } from "../lib/providers.js";
import { forgetHealth, healthRev, loadHealth, peekHealth, retirement, subscribeHealth } from "../lib/modelHealth.js";

import { modelLabel } from "../lib/models.js";
import { SERVICES, serviceOf } from "./serviceMarks.jsx";
import { LocalServerCard } from "./LocalServer.jsx";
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

  useEffect(() => {
    if (!ask) { setLoaded(null); setStatus("loading"); return; }
    let alive = true;
    setLoaded(null);
    setStatus("loading");
    fetchOpenAIModels(ask, p.key)
      .then((l) => {
        if (!alive) return;
        const raw = l?.[0]?.name || l?.[0]?.id || "";
        /* KoboldCpp reports things like "koboldcpp/L3-8B-Stheno-v3.2.Q4_K_M" */
        const clean = raw.split(/[\\/]/).pop().replace(/\.gguf$/i, "").trim();
        setLoaded(clean || "Local server");
        setStatus("ok");
      })
      .catch(() => { if (alive) { setLoaded("Local server"); setStatus("fail"); } });
    return () => { alive = false; };
  }, [ask, p.key]);

  const base = { isLocal: src === "local" || src === "nova-bridge", isGoogle: src === "google", provider: p.name, src };
  /* `picked`: a model is set (or a local server reports one loaded) */
  if (ask) return { ...base, status, picked: status === "ok", label: loaded || "Local server", full: loaded ? `${loaded} · ${p.name}` : p.base };
  return { ...base, status: "ok", picked: !!id, label: id ? modelLabel(id, src) : "Choose a model", full: id ? `${id} · ${p.name}` : p.name };
}

/* ============================================================
   the model picker
   ============================================================

   One picker for every provider: the provider's own live list, nothing
   curated and no descriptions. Two tabs, Models and Favorites, with search
   (every word must match), a price sort, a free filter and, on OpenRouter,
   a real availability check: a row shows whether anything is serving the
   model right now (asked per model as it scrolls into view, kept five
   minutes), whether the key's account may use it, and whether it is being
   retired. Sync asks for the list and every check again. Favourites, sort and
   filters belong to the provider entry, so a star on OpenRouter shows only
   when picking for OpenRouter.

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

/* one model in the list; outside ModelList and memoised, so typing in the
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
  const Icon = status?.tone === "down" ? Ban : status?.tone === "warn" ? CircleAlert : CircleCheck;
  /* a Bridge model wears its service: its mark, and a tint of its colour */
  const svc = bridge ? serviceOf(m.id) : null;
  /* mixed in sRGB over transparent: OKLCH against the white-based control colour pulls every hue toward red */
  const tint = svc && `color-mix(in srgb, ${svc.color} 12%, transparent)`;
  const themed = svc && !on ? { background: `linear-gradient(${tint}, ${tint}), var(--nv-control)`, borderColor: `color-mix(in srgb, ${svc.color} 38%, transparent)` } : {};
  return (
    <div
      ref={ref}
      style={on ? selStyle(true) : { ...themed, ...(status?.tone === "down" ? { opacity: 0.6 } : {}) }}
      className={`w-full flex items-center rounded-xl border ${on ? "" : "border-zinc-800 bg-[var(--nv-control)] hover:border-zinc-700"}`}
      data-service={svc?.id}
    >
      {svc && <span className="pl-3.5 flex items-center"><svc.Mark size={18} /></span>}
      <button onClick={() => onPick(m.id)} className={`min-w-0 flex-1 text-left ${svc ? "pl-2.5" : "pl-3.5"} py-2.5`} aria-label={`${m.name}${svc ? `, ${svc.name}` : ""}${status ? `, ${status.label}` : ""}`}>
        <div className="flex items-center gap-1.5">
          <p className="text-sm text-zinc-100 truncate">{m.name}</p>
          {on && <Check size={14} style={{ color: "var(--acc)" }} className="shrink-0" />}
        </div>
        {(price || status) && (
          <p className="text-[11px] mt-0.5 flex items-center gap-1.5 min-w-0" style={{ color: "var(--nv-ink)" }}>
            {price && <span className="shrink-0">{price}</span>}
            {status && (
              <span className="flex items-center gap-1 min-w-0" style={{ color: on ? "inherit" : status.tone === "down" ? "var(--nv-danger)" : "var(--nv-muted)" }}>
                <Icon size={11} className="shrink-0" />
                <span className="truncate">{status.label}</span>
              </span>
            )}
          </p>
        )}
      </button>
      <Button
        variant="icon"
        onClick={() => onToggleFav(m.id)}
        aria-pressed={fav}
        aria-label={fav ? "Remove from favourites" : "Add to favourites"}
        title={fav ? "Remove from favourites" : "Add to favourites"}
      >
        <Star size={16} style={fav ? { color: "var(--acc)", fill: "var(--acc)" } : {}} className={fav ? "" : "text-zinc-600 hover:text-zinc-300"} />
      </Button>
    </div>
  );
});

export function ModelPicker({ settings, onChange, onClose, onProviders, current, onPick, kind, providerId, title }) {
  return (
    <Modal title={title || (kind === "image" ? "Choose a picture model" : kind === "speech" ? "Choose a voice model" : "Choose a model")} onClose={onClose} fixed>
      <ModelList settings={settings} onChange={onChange} onDone={onClose} onProviders={onProviders} current={current} onPick={onPick} kind={kind} providerId={providerId} />
    </Modal>
  );
}

/* The picker itself, with no sheet around it, so the Model tab can be the
   list. `onDone` runs after a pick (a sheet closes itself there). The
   provider row is a dropdown that switches the active provider in place;
   it is left out when picking for something other than the chat, because
   that pick must not move the chat's own provider. */
/* A server on your own machine has one model, the one it loaded: it gets
   its server card in place of a list to pick from. */
export function ModelList(props) {
  const { settings, onChange, kind = "text", providerId } = props;
  const providers = settings.providers || [];
  const provider = (providerId && providers.find((p) => p.id === providerId)) || activeProvider(settings);
  if (isLocalProvider(provider) && kind === "text" && !props.onPick) {
    return <LocalServerCard provider={provider} bridgeLan={settings.bridgeLan} onChange={(patch) => onChange(patchProvider(settings, provider.id, patch))} />;
  }
  return <ProviderModelList {...props} />;
}

function ProviderModelList({ settings, onChange, onDone, onProviders, current, onPick, kind = "text", providerId }) {
  const providers = settings.providers || [];
  const provider = (providerId && providers.find((p) => p.id === providerId)) || activeProvider(settings);
  const isOR = provider?.preset === "openrouter";
  const [list, setList] = useState(null);
  const [err, setErr] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [custom, setCustom] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [tab, setTab] = useState("models");
  /* stars are kept per kind of model, so a picture model never lands among the chat ones */
  const favKey = kind === "text" ? "favorites" : `favorites_${kind}`;
  const favs = provider?.[favKey] || [];
  const sort = provider?.sort || "default";
  const bridge = provider?.preset === "nova-bridge";
  /* the Bridge is subscriptions, not prices: its filter is the service */
  const freeOnly = !bridge && !!provider?.freeOnly;
  const service = bridge && SERVICES[provider?.service] ? provider.service : "all";
  const availOnly = !!provider?.availableOnly;
  const picked = current ?? (provider && kind === "text" ? activeModel(settings) : "");

  /* Each change builds on the one before it, even two in the same frame: the
     settings in props only catch up on the next render. */
  const latest = useRef(settings);
  latest.current = settings;
  const save = useCallback((patch) => {
    const pid = provider?.id;
    if (!pid) return;
    const next = patchProvider(latest.current, pid, patch);
    latest.current = { ...latest.current, ...next };
    onChange(next);
  }, [provider?.id, onChange]);

  const pickRef = useRef(null);
  pickRef.current = (id) => {
    if (onPick) onPick(id);
    else {
      const ctx = list?.find((m) => m.id === id)?.ctx;
      save({ model: id, ...(ctx ? { modelContexts: { ...provider.modelContexts, [id]: ctx } } : {}) });
    }
    onDone?.();
  };
  const pick = useCallback((id) => pickRef.current(id), []);

  /* asked again whenever the provider, its address or its key changes */
  const listKey = provider ? `${provider.id}|${provider.base}|${provider.key}|${provider.protocol}|${kind}|${(provider.models || []).join(",")}` : "";
  const load = useCallback((fresh) => {
    if (!provider) return () => {};
    let alive = true;
    setErr(null);
    /* the list this provider gave last time shows straight away, marked as syncing until the new one is in */
    const saved = fresh ? null : savedProviderModels(provider, kind);
    if (fresh || saved) setSyncing(true);
    if (!fresh) setList(saved);
    fetchProviderModels(provider, { fresh, kind })
      .then((l) => { if (alive) { setList(l); setNow(Date.now()); } })
      .catch((e) => { if (alive) setErr(e.message); })
      .finally(() => { if (alive) setSyncing(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);
  useEffect(() => load(false), [load]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const sync = () => { forgetHealth(); load(true); };

  /* only OpenRouter can be asked who serves a model */
  const live = isOR && (kind === "text" || kind === "image");
  const rev = useSyncExternalStore(live && availOnly ? subscribeHealth : noop, () => (live && availOnly ? healthRev() : 0));

  const byId = useMemo(() => new Map((list || []).map((m) => [m.id, m])), [list]);
  const hasPrices = useMemo(() => !bridge && !!list?.some((m) => m.pricing), [list, bridge]);
  const canFilterFree = !bridge && (hasPrices || !!list?.some((m) => m.free));
  /* the services the Bridge offers right now, in its own order */
  const services = useMemo(() => (bridge ? [...new Set((list || []).map((m) => serviceOf(m.id)?.id).filter(Boolean))] : []), [list, bridge]);
  /* lower-cased once per list, not once per keystroke */
  const hay = useMemo(() => (list || []).map((m) => ({ m, h: `${m.name} ${m.id}`.toLowerCase() })), [list]);

  const rows = useMemo(() => {
    const listed = !!list?.length;
    const info = (id) => byId.get(id) || { id, name: id, ctx: null, pricing: null, free: id.endsWith(":free"), missing: listed };
    let r = tab === "favorites" ? favs.map(info) : hay.map((x) => x.m);
    if (freeOnly && canFilterFree) r = r.filter((m) => m.free);
    if (live && availOnly) r = r.filter((m) => statusOf(m, peekHealth(m.id))?.tone !== "down");
    /* a saved service the list lacks right now filters nothing: it would empty the list and hide its own switch */
    if (service !== "all" && services.includes(service)) r = r.filter((m) => serviceOf(m.id)?.id === service);
    const terms = dq.trim().toLowerCase().split(/\s+/).filter(Boolean);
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
    if (picked) {
      const at = r.findIndex((m) => m.id === picked);
      if (at > 0) r = [r[at], ...r.slice(0, at), ...r.slice(at + 1)];
      else if (at < 0 && !terms.length && (tab === "models" ? list : true)) r = [info(picked), ...r];
    }
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hay, byId, list, tab, favs, freeOnly, canFilterFree, availOnly, live, dq, sort, hasPrices, picked, rev, service, services]);

  const shown = rows.slice(0, limit);

  /* with "hide unavailable" on, the first screens of the result are checked
     without waiting for each row to scroll into view */
  const watch = live && availOnly ? rows.slice(0, 80).map((m) => m.id).join("\n") : "";
  useEffect(() => { if (watch) watch.split("\n").forEach((id) => loadHealth(id)); }, [watch]);

  const toggleFav = useCallback((id) => {
    const cur = latest.current.providers?.find((p) => p.id === provider?.id)?.[favKey] || [];
    save({ [favKey]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  }, [save, provider?.id, favKey]);

  if (!provider) {
    return (
      <div className="py-6 text-center space-y-3">
        <p className="text-sm text-zinc-300">No provider added yet.</p>
        {onProviders && <AccBtn onClick={onProviders}>Add a provider</AccBtn>}
      </div>
    );
  }

  const TABS = [
    { id: "models", label: "Models" },
    { id: "favorites", label: "Favorites", icon: Star },
  ];
  const sortLabel = SORTS.find((x) => x.id === sort)?.label || "Default";
  const priced = provider.preset !== "nova-bridge";
  const total = tab === "favorites" ? favs.length : list?.length || 0;
  const filtered = rows.length !== total && !!list;

  return (
    <div className="space-y-3">
      {/* which provider this list belongs to; a dropdown to pick another */}
      <div className="relative flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[var(--nv-control)] border border-[var(--nv-line)]">
        <p className="text-xs text-zinc-500 shrink-0">Provider</p>
        {!onPick && !providerId && providers.length > 1 ? (
          <>
            <select
              aria-label="Provider"
              value={provider.id}
              onChange={(e) => { onChange({ activeProvider: e.target.value }); setQ(""); setLimit(PAGE); }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            >
              {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <p className="text-sm text-zinc-100 truncate flex-1">{provider.name}</p>
            <ChevronRight size={14} className="rotate-90 text-zinc-500 shrink-0 pointer-events-none" />
          </>
        ) : (
          <p className="text-sm text-zinc-100 truncate flex-1">{provider.name}</p>
        )}
      </div>

      <Segmented value={tab} onChange={(id) => { setTab(id); setLimit(PAGE); }} options={TABS} />

      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none" />
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }}
            placeholder={tab === "favorites" ? "Search favourites" : "Search by name or id"}
            aria-label="Search models"
            className="w-full rounded-lg bg-zinc-900 border border-zinc-800 pl-9 pr-8 py-2 text-sm text-zinc-100 placeholder-zinc-600 outline-none  focus:border-[var(--nv-edge-ink)]"
          />
          {q && (
            <button onClick={() => { setQ(""); setLimit(PAGE); }} aria-label="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-zinc-500 hover:text-zinc-200">
              <X size={14} />
            </button>
          )}
        </div>
        {hasPrices && (
          <Button
            size="sm"
            icon={ArrowDownUp}
            onClick={() => save({ sort: SORTS[(SORTS.findIndex((x) => x.id === sort) + 1) % SORTS.length].id })}
            className="shrink-0"
            title="Sort by price"
          >
            {sortLabel}
          </Button>
        )}
      </div>

      {/* on a phone the marks alone: five names do not fit */}
      {services.length > 1 && (
        <Segmented
          value={service}
          onChange={(id) => { save({ service: id }); setLimit(PAGE); }}
          options={[{ id: "all", label: "All" }, ...services.map((id) => ({ id, label: <span className="hidden sm:inline">{SERVICES[id].name}</span>, icon: SERVICES[id].Mark, aria: `${SERVICES[id].name} only` }))]}
        />
      )}

      {(canFilterFree || live) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {canFilterFree && <ToggleRow on={freeOnly} onClick={() => { save({ freeOnly: !freeOnly }); setLimit(PAGE); }} title="Free only" />}
          {live && <ToggleRow on={availOnly} onClick={() => { save({ availableOnly: !availOnly }); setLimit(PAGE); }} title="Hide unavailable" sub="Checked as you scroll" />}
        </div>
      )}

      {/* how many, and how fresh: what the status of each row rests on */}
      <div className="flex items-center gap-2 min-h-[32px]" role="status" aria-live="polite">
        <p className="text-[11px] text-zinc-500 flex-1 min-w-0 truncate">
          {err ? "Could not load the list" : !list ? "Loading models…" : syncing ? "Syncing…" : `${filtered ? `${rows.length} of ${total}` : total} model${total === 1 ? "" : "s"}${list.syncedAt ? ` · synced ${ago(list.syncedAt, now)}` : ""}`}
        </p>
        <Button size="sm" icon={RefreshCw} onClick={sync} disabled={syncing || (!list && !err)} className="shrink-0" title="Ask the provider again, and check availability again">
          {syncing ? "Syncing" : "Sync"}
        </Button>
      </div>

      {!list && !err && (
        <div className="space-y-1.5" aria-busy="true" aria-label={`Loading ${provider.name}'s models`}>
          {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[54px] w-full rounded-xl" />)}
        </div>
      )}
      {err && <p className="text-[11px] text-zinc-100 leading-relaxed">{err}</p>}

      {tab === "favorites" && favs.length === 0 && (
        <p className="text-xs text-zinc-500 py-4 text-center leading-relaxed">
          Nothing starred yet. Tap the star on any model in Models to keep it here.
        </p>
      )}

      <div className="space-y-1.5">
        {shown.map((m) => <Item key={m.id} m={m} on={picked === m.id} fav={favs.includes(m.id)} onPick={pick} onToggleFav={toggleFav} priced={priced} live={live} bridge={bridge} />)}
      </div>
      {rows.length > shown.length && (
        <Button onClick={() => setLimit((n) => n + 100)} className="w-full text-xs text-zinc-400">
          Show more ({rows.length - shown.length} left)
        </Button>
      )}
      {rows.length === 0 && (tab === "models" ? list : favs.length > 0) && (
        <p className="text-xs text-zinc-600 py-3 text-center">
          {availOnly || freeOnly || service !== "all" ? "Nothing matched. A filter is on." : "Nothing matched."}
        </p>
      )}

      {/* any id the list does not show: a brand-new model, or a server
          that does not publish its list */}
      <div className="pt-1 border-t border-[var(--nv-edge-ink)]">
        <div className="flex items-center gap-2 pt-3">
          <TextInput value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={isOR ? "Any model id, e.g. author/model" : "Any model id"} />
          <AccBtn disabled={!custom.trim()} onClick={() => pick(custom.trim().replace(/^models\//, ""))} className="shrink-0">
            Use
          </AccBtn>
        </div>
      </div>
    </div>
  );
}
