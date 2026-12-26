import { providerFetch } from "../lib/providerTransport.js";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, CircleHelp, ExternalLink, Eye, EyeOff, Plus, RefreshCw, Search, Zap } from "lucide-react";
import { DeleteRow } from "./DeleteRow.jsx";
import { AccBtn, Block, Button, Field, Modal, Row, Segmented, TextArea, TextInput } from "./ui.jsx";
import { Disclosure } from "./motion/Disclosure.jsx";
import { Fold } from "./SettingRows.jsx";
import { fetchProviderModels, textTemplateOf } from "../lib/api.js";
import { localName } from "../lib/localServer.js";
import { findBridgeOnce, findKobold, healthOf, pageHost, probe } from "../lib/bridgeFind.js";
import { LocalServerCard, SetupSteps, useLocalServer, useLocalServers } from "./LocalServer.jsx";
import { SUBSCRIPTION_PROVIDERS } from "../lib/subBridge.js";
import { INSTRUCT_TEMPLATES, instructFrom, templateOf } from "../lib/instruct.js";
import {
  CUSTOM, LOCAL_PRESETS, PROVIDERS, TAG_ORDER, activeProvider, bridgeTrusted, bridgeUrl, isLocalProvider, isLoopbackBase, isPrivateBase, learnBridge,
  newProvider, patchProvider, presetForKey, presetForUrl, presetOf,
} from "../lib/providers.js";

/* ---------- the providers ----------

   Where replies come from, apart from which model writes them. A list of the
   saved providers to set up (tap one to edit it); which one the chat uses
   is picked with its models, in the model picker. Below it, a button opens
   the list of services to add, any of them as often as you like, or a
   Custom address. */

const hostOf = (url) => { try { return new URL(url).host; } catch { return url; } };
const maskKey = (k) => (!k ? "" : k.length <= 10 ? "••••" : `${k.slice(0, 6)}…${k.slice(-4)}`);

/* An address as it is saved: typed without a scheme it gets http for your own
   network, https for anywhere else. "" when it is no address. */
export function addressOf(text) {
  const t = String(text || "").trim();
  if (!t) return "";
  const url = /^https?:\/\//i.test(t) ? t : `${isPrivateBase(`http://${t}`) ? "http" : "https"}://${t}`;
  try { new URL(url); return url; } catch { return ""; }
}

/* `bridgeCard`: Nova Bridge's own card above the list (Settings shows it in
   a frame of its own instead) */
export function ProvidersPanel({ settings, onChange, bridgeCard = true }) {
  "use no memo"; // reads the local server cache while drawing (useLocalServers)
  const list = settings.providers || [];
  const active = activeProvider(settings);
  /* the provider being edited: { id, draft }, or null */
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);

  const save = (entry, isNew) => {
    const providers = isNew ? [...list, entry] : list.map((p) => (p.id === entry.id ? entry : p));
    /* a provider just added is the one you meant to use */
    onChange({ providers, ...(isNew || !active ? { activeProvider: entry.id } : {}) });
    setEditing(null);
    setAdding(false);
  };
  const remove = (id) => {
    const providers = list.filter((p) => p.id !== id);
    onChange({ providers, ...(active?.id === id ? { activeProvider: providers[0]?.id || "" } : {}) });
    setEditing(null);
  };

  /* a local server's row names the format its loaded model points to, so it redraws once that is known */
  useLocalServers();

  return (
    <>
      {bridgeCard && <Block><NovaBridgeCard settings={settings} onChange={onChange} /></Block>}
      <Block title="Providers">
        {/* Nova Bridge has a card of its own and cannot be edited or removed */}
        {list.filter((p) => p.preset !== "nova-bridge").map((p) => {
          const on = active?.id === p.id;
          const pre = presetOf(p.preset);
          const sub = p.preset === "custom"
            ? `${hostOf(p.base)} · ${p.protocol === "anthropic" ? "Anthropic format" : p.protocol === "text" ? `Text completion · ${textTemplateOf(p).name}` : "Chat completion"}`
            : p.key ? maskKey(p.key) : "No key yet";
          const name = isLocalProvider(p) ? localName(p) : p.name || pre.name;
          const open = editing?.id === p.id;
          return (
            <div key={p.id} className="nv-fold">
              <Row label={name} sub={sub} value={on ? "In use" : undefined} aria-expanded={open}
                onClick={() => setEditing(open ? null : { id: p.id, draft: { ...p } })} />
              <Disclosure open={open}>{open ? (
                <div className="nv-fold-body">
                  <ProviderForm
                    bridgeLan={settings.bridgeLan}
                    draft={editing.draft}
                    setDraft={(d) => setEditing({ ...editing, draft: d })}
                    onSave={(entry) => save(entry, false)}
                    onRemove={() => remove(p.id)}
                    onSwitch={null}
                  />
                </div>
              ) : <div />}</Disclosure>
            </div>
          );
        })}
        {list.length ? <Row icon={Plus} label="Add a provider" onClick={() => { setEditing(null); setAdding(true); }} /> : (
          <div className="nv-set-pad">
            <p className="nv-set-note">A provider is the service or computer your model runs on.</p>
            <AccBtn className="justify-self-start" icon={Plus} onClick={() => setAdding(true)}>Add a provider</AccBtn>
          </div>
        )}
      </Block>

      {adding && (
        <AddProvider
          list={list}
          bridgeLan={settings.bridgeLan}
          onSave={(entry) => save(entry, true)}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

/* The add-a-provider sheet. First a list of every service (any of them as
   many times as you like, say two OpenRouter keys), then, on picking one, its
   own form: the key, a link to get one, a connection test. */
function AddProvider({ list, bridgeLan, onSave, onClose }) {
  /* null while choosing, then the provider being filled in */
  const [draft, setDraft] = useState(null);
  const pick = (presetId, key) => setDraft(newProvider(presetId, key ? { key } : {}, list));
  const hasBridge = list.some((p) => p.preset === "nova-bridge");
  /* Nova Bridge finds itself and has its own card above, so one is enough */
  const services = PROVIDERS.filter((p) => !(p.id === "nova-bridge" && hasBridge));
  const count = (id) => list.filter((p) => p.preset === id).length;

  return (
    <Modal title={draft ? `Add ${presetOf(draft.preset) === CUSTOM ? (draft.local ? "a local server" : "a custom address") : presetOf(draft.preset).name}` : "Add a provider"} onClose={onClose}>
      {!draft ? (
        <div className="nv-set-stack">
          {[...TAG_ORDER.slice(0, 1), "On your computer", ...TAG_ORDER.slice(1), "Anything else"].map((tag) => {
            const rows = tag === "On your computer"
              ? [{ id: "local", name: "Local server", sub: "KoboldCpp, LM Studio, Ollama or llama.cpp on your Wi-Fi", added: list.filter((p) => isLocalProvider(p)).length,
                onClick: () => setDraft(newProvider("custom", { name: "KoboldCpp", base: "", protocol: "text", local: true, instructAuto: true }, list)) }]
              : tag === "Anything else"
              ? [{ id: "custom", name: "Custom address", sub: "Any server that speaks like OpenAI or Anthropic", added: count("custom"), onClick: () => pick("custom") }]
              : services.filter((p) => p.tag === tag).map((p) => ({ id: p.id, name: p.name, sub: p.blurb, added: count(p.id), onClick: () => pick(p.id) }));
            return rows.length > 0 && (
              <Block key={tag} title={tag}>
                {rows.map((r) => <Row key={r.id} label={r.name} sub={r.sub} value={r.added ? `${r.added} added` : undefined} onClick={r.onClick} />)}
              </Block>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          <Button variant="ghost" size="sm" icon={ChevronLeft} onClick={() => setDraft(null)} className="-ml-2">
            All services
          </Button>
          <ProviderForm
            key={draft.preset}
            bridgeLan={bridgeLan}
            draft={draft}
            setDraft={setDraft}
            onSave={onSave}
            onSwitch={pick}
            isNew
          />
        </div>
      )}
    </Modal>
  );
}

/* The fields for one provider. A listed service needs only its key; a custom
   one needs an address and the format it speaks, and may list models by hand
   for servers that do not publish their own. */
function ProviderForm(props) {
  /* a saved local server, or a new one picked as local (typing a home
     address into Custom keeps the full form) */
  const d = props.draft;
  if (d.local === true || (!props.isNew && isLocalProvider(d))) return <LocalForm {...props} />;
  return <RemoteForm {...props} />;
}

/* A server on your own machine: found on this device or the Wi-Fi, so there
   is nothing to type. The address, the format and a password (only for a
   KoboldCpp started with --password) are under More. */
function LocalForm({ bridgeLan, draft, setDraft, onSave, onRemove, isNew = false }) {
  /* the search ends after more typing, so it patches the newest draft */
  const latest = useRef(draft);
  latest.current = draft;
  const set = (patch) => setDraft({ ...latest.current, ...patch });
  const { info, refresh } = useLocalServer(draft.base, draft.key);
  const [looking, setLooking] = useState(false);
  const search = async () => {
    setLooking(true);
    try {
      const hit = await findKobold({ saved: draft.base, bridgeLan });
      if (hit) set({ base: hit.base });
    } finally { setLooking(false); }
  };
  /* a new one goes looking straight away */
  useEffect(() => { if (isNew && !draft.base) search(); }, []);
  const base = addressOf(draft.base);
  const ready = !!base;
  return (
    <div className="nv-set-form">
      {draft.base ? (
        <div className="nv-frame nv-rows"><LocalServerCard provider={draft} bridgeLan={bridgeLan} onChange={set} /></div>
      ) : (
        <>
          <div role="status">
            <p className="nv-set-strong">{looking ? "Looking for a model server…" : "No model server found"}</p>
            <p className="nv-set-note">{looking ? "This device, then your Wi-Fi" : "Check these, then search again, or type its address under More."}</p>
          </div>
          {!looking && <><SetupSteps /><Button className="justify-self-start" icon={Search} onClick={search}>Search again</Button></>}
        </>
      )}
      <Fold label="More" sub="Address, name, format and password">
          <Field label="Name">
            <TextInput value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="KoboldCpp" />
          </Field>
          <Field label="Address">
            <TextInput
              value={draft.base}
              onChange={(e) => set({ base: e.target.value.trim() })}
              onBlur={() => { if (base && base !== draft.base) set({ base }); else if (base) refresh(true); }}
              placeholder="http://192.168.1.10:5001/v1"
              inputMode="url" autoCapitalize="off" autoCorrect="off"
            />
          </Field>
          <FormatField>
            <Segmented
              value={draft.protocol === "text" ? "text" : "openai"}
              onChange={(v) => set({ protocol: v })}
              options={[{ id: "text", label: "Text completion" }, { id: "openai", label: "Chat completion" }]}
            />
          </FormatField>
          <Field label="Password (only if the server has one)">
            <KeyInput value={draft.key} onChange={(key) => set({ key })} />
          </Field>
      </Fold>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1" />
        <AccBtn disabled={!ready || (isNew && !info?.online)} onClick={() => onSave({ ...draft, base })} icon={isNew ? Plus : undefined}>{isNew ? "Add" : "Save"}</AccBtn>
      </div>
      {onRemove && <div className="nv-set-remove"><DeleteRow label="Remove this provider" onConfirm={onRemove} /></div>}
    </div>
  );
}

function RemoteForm({ bridgeLan, draft, setDraft, onSave, onRemove, onSwitch, isNew = false }) {
  const pre = presetOf(draft.preset);
  const custom = pre === CUSTOM;
  const isBridge = draft.preset === "nova-bridge";
  const set = (patch) => { setDraft({ ...draft, ...patch }); setTest(null); };
  /* null | { status: "loading" } | { status: "ok", count } | { status: "fail", msg } */
  const [test, setTest] = useState(null);
  const [typed, setTyped] = useState((draft.models || []).join("\n"));

  /* a key or address that belongs to another listed service */
  const keyOwner = presetForKey(draft.key);
  const wrongKey = keyOwner && keyOwner.id !== draft.preset ? keyOwner : null;
  const urlOwner = custom ? presetForUrl(draft.base) : null;

  const runTest = async () => {
    setTest({ status: "loading" });
    try {
      const l = await fetchProviderModels(entry(), { fresh: true });
      setTest({ status: "ok", count: l.length });
    } catch (e) {
      setTest({ status: "fail", msg: e.message });
    }
  };

  const entry = () => (custom || isBridge ? { ...draft, base: addressOf(draft.base) } : draft);
  const ready = (custom || isBridge) ? !!addressOf(draft.base) : !!draft.key.trim();

  return (
    <div className="nv-set-form">
      {/* a name tells two entries of the same service apart */}
      <Field label="Name">
        <TextInput value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={custom ? "e.g. Home PC, My relay" : pre.name} />
      </Field>

      {custom && (
        <>
          <Field label="Address">
            <TextInput
              value={draft.base}
              onChange={(e) => set({ base: e.target.value.trim(), local: undefined })}
              onBlur={() => { const u = addressOf(draft.base); if (u && u !== draft.base) set({ base: u }); }}
              placeholder="https://example.com/v1"
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
            />
          </Field>
          {!draft.base && <div className="nv-set-actions">
            {LOCAL_PRESETS.map((l) => (
              <Button
                key={l.name}
                size="sm"
                onClick={() => set({ base: l.base, name: draft.name && draft.name !== "Custom" ? draft.name : l.name, protocol: draft.protocol === "text" ? "text" : "openai", local: true })}
              >
                {l.name}
              </Button>
            ))}
          </div>}
          {isLoopbackBase(addressOf(draft.base)) && (
            <p className="nv-set-note">
              On a phone, use the computer's network address, not localhost.
            </p>
          )}
          {urlOwner && onSwitch && (
            <Hint>
              That is {urlOwner.name}'s address.{" "}
              <button className="underline underline-offset-2" onClick={() => onSwitch(urlOwner.id, draft.key)}>
                Add {urlOwner.name} instead
              </button>
            </Hint>
          )}
        </>
      )}

      {isBridge && (
        <Field label="Bridge URL">
          <TextInput
            value={draft.base}
            onChange={(e) => set({ base: e.target.value.trim() })}
            onBlur={() => {
              const u = bridgeUrl(draft.base);
              if (u && u !== draft.base) set({ base: u });
            }}
            placeholder="http://localhost:5005/v1"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
          />
        </Field>
      )}

      <Field label={custom ? "API key (optional)" : isBridge ? "Bridge key (advanced)" : `${pre.name} key`}>
        <KeyInput value={draft.key} onChange={(key) => set({ key })} placeholder={pre.keyPlaceholder} />
      </Field>
      {isBridge && <p className="nv-set-note">Save, then request access above and approve the code in the Bridge window.</p>}
      {!custom && !isBridge && pre.keyUrl && (
        <a href={pre.keyUrl} target="_blank" rel="noreferrer" className="nv-set-note inline-flex items-center gap-1 underline underline-offset-2">
          Get a key at {hostOf(pre.keyUrl)} <ExternalLink size={11} />
        </a>
      )}
      {wrongKey && !isBridge && (
        <Hint>
          This key looks like it is for {wrongKey.name}.
          {onSwitch && (
            <>
              {" "}
              <button className="underline underline-offset-2" onClick={() => onSwitch(wrongKey.id, draft.key)}>
                Use {wrongKey.name} instead
              </button>
            </>
          )}
        </Hint>
      )}

      {custom && <Fold label="Advanced" sub="Format and models">
          <FormatField>
            <Segmented
              value={draft.protocol}
              onChange={(v) => set({ protocol: v })}
              /* Anthropic stays only on an address already saved with it */
              options={[{ id: "openai", label: "Chat completion" }, { id: "text", label: "Text completion" }, ...(draft.protocol === "anthropic" ? [{ id: "anthropic", label: "Anthropic" }] : [])]}
            />
          </FormatField>
          {draft.protocol === "text" && <InstructPicker value={templateOf(draft)} onChange={(instruct) => set({ instruct })} />}
        <Field label="Models (optional)">
          <TextArea
            rows={3}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              set({ models: e.target.value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean) });
            }}
            placeholder={"One model id per line.\nLeave empty to use the server's own list."}
          />
        </Field>
      </Fold>}

      {test && (
        <p role={test.status === "fail" ? "alert" : "status"} className={test.status === "fail" ? "nv-form-error" : "nv-set-note"}>
          {test.status === "loading" ? "Connecting…"
            : test.status === "ok" ? `Connected. ${test.count} model${test.count === 1 ? "" : "s"} available.`
            : test.msg}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={runTest} disabled={!ready || test?.status === "loading"}>
          Test connection
        </Button>
        <div className="flex-1" />
        <AccBtn disabled={!ready} onClick={() => onSave(entry())} icon={isNew ? Plus : undefined}>
          {isNew ? "Add" : "Save"}
        </AccBtn>
      </div>
      {onRemove && <div className="nv-set-remove"><DeleteRow label="Remove this provider" onConfirm={onRemove} /></div>}
    </div>
  );
}

/* a key, hidden until asked for */
function KeyInput({ value, onChange, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <div className="nv-key">
      <TextInput type={show ? "text" : "password"} value={value || ""} onChange={(e) => onChange(e.target.value.trim())} placeholder={placeholder} autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} />
      <Button size="sm" variant="ghost" icon={show ? EyeOff : Eye} aria-label={show ? "Hide the key" : "Show the key"} onClick={() => setShow((v) => !v)} />
    </div>
  );
}

const Hint = ({ children }) => <p className="nv-set-note">{children}</p>;

/* ---------- Nova Bridge: the Subscription Hub ----------

   Always there, as one bar that folds open. Finds the bridge by itself (this
   device, then the Wi-Fi) and keeps looking while it is missing. Devices
   request access for approval in the desktop window; only an administrator
   credential can manage subscription sign-ins. */

const rootOf = (base) => healthOf(base).replace(/\/health$/, "");

async function bridgeCall(base, key, path, body) {
  const r = await providerFetch(`${rootOf(base)}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.message || `Nova Bridge answered ${r.status}.`);
  return data;
}

/* Whether the page is on screen. Polling stops while the app is in the
   background (a phone keeps a hidden WebView's timers running) and picks up,
   with a check straight away, when it comes back. */
function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

/* `alwaysOpen`: in Settings the card is not folded */
export function NovaBridgeCard({ settings, onChange, alwaysOpen = false }) {
  const list = settings.providers || [];
  const entry = list.find((p) => p.preset === "nova-bridge");
  const open = alwaysOpen || !!settings.bridgeCardOpen;
  const key = entry && !bridgeTrusted(entry, entry.base) ? "" : entry?.key || "";
  /* { status: "looking" | "found" | "missing", base?, health? } */
  const [found, setFound] = useState({ status: "looking" });
  const [manual, setManual] = useState(false);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState("");
  const [errors, setErrors] = useState({});
  const [tokenInput, setTokenInput] = useState({});
  const [pasteInput, setPasteInput] = useState({});
  const [pairing, setPairing] = useState(null);
  const latest = useRef({ settings, onChange });
  latest.current = { settings, onChange };
  const visible = usePageVisible();
  /* the Nova desktop app: it can start the Bridge, and its own session on
     this computer pairs by itself (the Bridge approves it as it asks) */
  const desktop = typeof window !== "undefined" && !!window.novaDesktop?.startBridge;
  const [launching, setLaunching] = useState(false);
  const autoPaired = useRef(false);

  /* Remember where it was found, so the next search starts there. */
  const settle = (hit) => {
    const now = latest.current.settings;
    const mine = (now.providers || []).find((p) => p.preset === "nova-bridge");
    if (mine?.key && mine.base !== hit.base && !bridgeTrusted(mine, hit.base)) return;
    setFound({ status: "found", ...hit });
    const patch = {};
    if (hit.health?.lan && hit.health.lan !== now.bridgeLan) patch.bridgeLan = hit.health.lan;
    if (hit.health?.tailnet && hit.health.tailnet !== now.bridgeTailnet) patch.bridgeTailnet = hit.health.tailnet;
    const learned = learnBridge(mine, hit.base, hit.health);
    if (mine && (mine.base !== hit.base || learned)) Object.assign(patch, patchProvider(now, mine.id, { base: hit.base, ...learned }));
    if (Object.keys(patch).length) latest.current.onChange(patch);
  };
  const search = (opts) => {
    const s = latest.current.settings;
    const saved = (s.providers || []).find((p) => p.preset === "nova-bridge");
    /* paired: only the addresses this Bridge said it has (home, Tailscale) */
    if (saved?.key) {
      const bases = [...new Set([saved.base, saved.pairedBase, ...(saved.pairedAlso || [])].filter(Boolean))];
      const ts = bridgeUrl(s.bridgeTailnet || "");
      return Promise.all(bases.map((b) => (b === ts ? probe(b, 4000) : probe(b)).then((health) => (health ? { base: b, health } : null))))
        .then((hits) => hits.find(Boolean) || null);
    }
    return findBridgeOnce({ saved: saved?.base, lan: s.bridgeLan, tailnet: s.bridgeTailnet, pageHost: pageHost(), ...opts });
  };

  /* the full search, again whenever "Search again" is tapped */
  useEffect(() => {
    if (found.status === "found" && entry?.base === found.base) return;
    let cancelled = false;
    setFound({ status: "looking" });
    search().then((hit) => {
      if (cancelled) return;
      if (hit) settle(hit);
      else setFound({ status: "missing" });
    }).catch((e) => {
      console.warn("Bridge search failed", e);
      if (!cancelled) setFound({ status: "missing" });
    });
    return () => { cancelled = true; };
  }, [round, entry?.base]);

  /* while missing, keep looking (no network sweep): a bridge started after
     the panel opened, or back after a restart, shows up by itself */
  useEffect(() => {
    if (found.status !== "missing" || !visible) return;
    let cancelled = false;
    const t = setInterval(() => {
      search({ sweep: false }).then((hit) => { if (hit && !cancelled) settle(hit); }).catch((e) => console.warn("Bridge search failed", e));
    }, 6000);
    return () => { cancelled = true; clearInterval(t); };
  }, [found.status, visible]);

  /* while found, keep the status honest (and sign-ins moving) */
  const bridgeKey = entry && !bridgeTrusted(entry, found.base) ? "" : key;
  const refresh = () => found.base && bridgeCall(found.base, bridgeKey, "/health")
    .then((health) => setFound((f) => (f.base !== found.base ? f : { ...f, health })))
    .catch(() => probe(found.base).then((h) => { if (!h) setFound((f) => (f.base !== found.base ? f : { status: "missing" })); }));
  const signingIn = Object.values(found.health?.providers || {}).some((p) => p.flow?.status === "pending");
  useEffect(() => {
    if (found.status !== "found" || !visible) return;
    refresh();
    const t = setInterval(refresh, signingIn ? 3000 : open ? 8000 : 20000);
    return () => clearInterval(t);
  }, [found.status, found.base, bridgeKey, signingIn, open, visible]);

  /* a subscription just connected: its models belong in the picker */
  const connected = SUBSCRIPTION_PROVIDERS.filter((p) => found.health?.providers?.[p.id]?.connected);
  const connectedIds = connected.map((p) => p.id).join(",");
  useEffect(() => {
    if (entry && found.status === "found") fetchProviderModels({ ...entry, base: found.base, key: bridgeKey }, { fresh: true }).catch(() => {});
  }, [connectedIds]);

  const { status, base, health } = found;
  const addBridge = () => {
    const fresh = newProvider("nova-bridge", { base });
    onChange({ providers: [...list, fresh], activeProvider: fresh.id });
  };
  const inUse = !!entry && activeProvider(settings)?.id === entry.id;
  const onThisComputer = base && isLoopbackBase(base);
  /* a locked bridge tells a device without its key nothing about its sign-ins */
  const locked = health?.locked && !Object.keys(health?.providers || {}).length;
  const canManage = health?.management !== false;

  const startBridge = async () => {
    setLaunching(true);
    try { await window.novaDesktop.startBridge(); } catch (e) { console.warn("Could not start Nova Bridge", e); }
    /* the window opens and starts hosting in a moment: look again then */
    setTimeout(() => { setLaunching(false); setRound((r) => r + 1); }, 2500);
  };

  /* `auto`: this computer's own session pairing by itself; it does not
     switch away from a provider already in use */
  const requestAccess = (auto = false) => {
    try {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
      const now = latest.current.settings;
      const saved = (now.providers || []).find((p) => p.preset === "nova-bridge");
      const fresh = saved ? { ...saved, base, pairedBase: base, pairedAlso: [], key: token } : newProvider("nova-bridge", { base, pairedBase: base, key: token }, now.providers || []);
      setPairing({ status: "requesting" });
      const keepActive = auto && now.activeProvider && (now.providers || []).some((p) => p.id === now.activeProvider);
      latest.current.onChange({ providers: saved ? now.providers.map((p) => p.id === saved.id ? fresh : p) : [...(now.providers || []), fresh], ...(keepActive ? {} : { activeProvider: fresh.id }) });
    } catch {
      setPairing({ status: "error", message: "Cannot create a secure device key. Open Nova over HTTPS or on localhost and try again." });
    }
  };

  /* this computer's own session asks once by itself; no code to compare */
  useEffect(() => {
    if (!desktop || autoPaired.current || status !== "found" || !onThisComputer || !locked) return;
    if (/^[a-f0-9]{64}$/.test(key) && entry?.pairedBase && bridgeTrusted(entry, base)) return;
    autoPaired.current = true;
    requestAccess(true);
  }, [desktop, status, onThisComputer, locked, base]);

  useEffect(() => {
    if (!entry?.pairedBase || !bridgeTrusted(entry, base)) { setPairing(null); return; }
    if (!locked || !base || entry?.base !== base || !/^[a-f0-9]{64}$/.test(key) || (!open && !(desktop && onThisComputer)) || !visible) return;
    let cancelled = false, timer;
    const check = async (request) => {
      try {
        const next = await bridgeCall(base, "", request ? "/pair/status" : "/pair/request", request ? { id: request.id, token: key } : { token: key, name: desktop ? "Nova desktop" : /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? "Nova mobile" : "Nova browser" });
        if (cancelled) return;
        const current = { ...request, ...next };
        setPairing(current);
        if (current.status === "pending") timer = setTimeout(() => check(current), 2000);
        if (current.status === "approved") refresh();
      } catch (error) {
        if (!cancelled) setPairing({ status: "error", message: error.message });
      }
    };
    setPairing({ status: "requesting" });
    check();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [locked, base, entry?.base, entry?.pairedBase, key, open, visible]);

  const act = async (id, path, body = {}) => {
    setBusy(id);
    setErrors((e) => ({ ...e, [id]: "" }));
    try {
      await bridgeCall(base, bridgeKey, path, body);
      if (path.endsWith("/token")) setTokenInput((t) => ({ ...t, [id]: "" }));
      if (path.endsWith("/callback")) setPasteInput((t) => ({ ...t, [id]: "" }));
    } catch (e) {
      setErrors((x) => ({ ...x, [id]: e.message }));
    }
    await refresh();
    setBusy("");
  };

  const summary = status === "looking" ? "Looking…"
    : status === "missing" ? "Not found"
    : locked ? pairing?.status === "pending" ? "Awaiting approval" : "Access required"
    : connected.length ? `${connected.length} connected` : "Running";

  return (
    <div className="nv-fold">
      <Row icon={Zap} label="Nova Bridge" sub={summary}
        {...(alwaysOpen ? {} : { onClick: () => onChange({ bridgeCardOpen: !open }), "aria-expanded": open })} />

      {open && (
        <div className="nv-fold-body nv-set-form">
          {status === "looking" && (
            <p className="nv-set-note">Checking the saved address and this device…</p>
          )}

          {status === "missing" && desktop && (
            <Button variant="primary" icon={Zap} onClick={startBridge} disabled={launching} className="justify-self-start">
              {launching ? "Starting…" : "Start Bridge"}
            </Button>
          )}
          {status === "missing" && !desktop && <Hint>Open Nova Bridge on your computer, on the same Wi-Fi as this device.</Hint>}

          {status === "found" && locked && (
            <div className="space-y-2">
              {!(desktop && onThisComputer) && <Hint>Request access here, then approve the matching code in the Nova Bridge window on your computer.</Hint>}
              {pairing?.status === "pending" && (
                <p role="status" className="nv-set-note">Comparison code: <code className="font-mono text-lg tracking-widest select-all">{pairing.code}</code><br />Only approve a matching code in the Bridge window.{pairing.expiresAt && ` Expires ${new Date(pairing.expiresAt).toLocaleTimeString()}.`}</p>
              )}
              {pairing?.status === "requesting" && <p role="status" className="nv-set-note">Requesting access…</p>}
              {pairing?.status === "approved" && <p role="status" className="nv-set-note">Approved. Connecting…</p>}
              {pairing?.status === "expired" && <p role="alert" className="nv-form-error">This request expired. Request access again to get a new comparison code.</p>}
              {pairing?.status === "rejected" && <p role="alert" className="nv-form-error">Access was rejected or revoked in the Bridge window. Request access again if needed.</p>}
              {pairing?.status === "error" && <p role="alert" className="nv-form-error">{pairing.message}</p>}
              <Button onClick={() => requestAccess()} disabled={pairing?.status === "pending" || pairing?.status === "requesting" || pairing?.status === "approved"} className="self-start">{pairing ? "Request access again" : "Request access"}</Button>
            </div>
          )}

          {status === "found" && !locked && (
            <div className="nv-bridge-subs">
              {SUBSCRIPTION_PROVIDERS.map((p) => {
                const st = health?.providers?.[p.id] || {};
                const flow = st.flow;
                const pending = !st.connected && flow?.status === "pending";
                const err = errors[p.id] || (flow?.status === "error" ? flow.message : "");
                return (
                  <div key={p.id} className="nv-bridge-sub">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="nv-set-strong truncate">{p.name}</p>
                        <p data-motion-state={st.connected ? "connected" : "disconnected"} className={"nv-meta truncate"}>
                          {st.connected ? `Connected${st.source ? ` · ${st.source}` : ""}` : ""}
                        </p>
                      </div>
                      {canManage && p.auth !== "bridge" && <Button
                        variant={st.connected ? "ghost" : "secondary"}
                        size="sm"
                        onClick={() => act(p.id, st.connected ? `/auth/${p.id}/logout` : `/auth/${p.id}/start`)}
                        disabled={busy === p.id}
                        className={"shrink-0"}
                      >
                        {busy === p.id ? "…" : st.connected ? "Disconnect" : pending ? "Restart" : "Connect"}
                      </Button>}
                    </div>

                    {canManage && pending && flow.user_code && (
                      <p className="nv-set-note [overflow-wrap:anywhere]">
                        Enter <code className="font-mono font-medium px-1.5 py-0.5 rounded bg-[var(--nv-control)] select-all">{flow.user_code}</code> at{" "}
                        <a href={flow.verification_uri} target="_blank" rel="noreferrer" className="underline">{hostOf(flow.verification_uri)}</a>
                      </p>
                    )}

                    {canManage && pending && flow.message && !flow.user_code && !flow.url && (
                      <p role="status" className="nv-set-note">{flow.message}</p>
                    )}

                    {canManage && pending && flow.url && onThisComputer && (
                      <p className="nv-set-note">
                        Finish signing in in the browser tab that opened (or <a href={flow.url} target="_blank" rel="noreferrer" className="underline">open it again</a>).
                      </p>
                    )}

                    {canManage && pending && flow.url && !onThisComputer && (
                      <div className="space-y-2 nv-set-note">
                        <a
                          href={flow.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium"
                          style={{ background: "var(--nv-key)", color: "var(--nv-on-key)" }}
                        >
                          1. Sign in with Google <ExternalLink size={11} />
                        </a>
                        <p>2. Google then opens a page that does not load. Copy that page's whole address and paste it here:</p>
                        <div className="flex items-center gap-1.5">
                          <input
                            value={pasteInput[p.id] || ""}
                            onChange={(e) => setPasteInput((prev) => ({ ...prev, [p.id]: e.target.value }))}
                            placeholder="http://localhost:51121/oauth-callback?…"
                            autoCapitalize="off"
                            autoCorrect="off"
                            className="flex-1 min-w-0 bg-[var(--nv-control)] border border-[var(--nv-line)] rounded-lg px-2 py-2 text-[13px] outline-none"
                          />
                          <Button
                            size="sm"
                            onClick={() => act(p.id, `/auth/${p.id}/callback`, { url: (pasteInput[p.id] || "").trim() })}
                            disabled={!pasteInput[p.id]?.trim() || busy === p.id}
                            className="shrink-0"
                          >
                            Done
                          </Button>
                        </div>
                      </div>
                    )}

                    {(err || (st.connected && st.problem)) && (
                      <p role="alert" className="nv-fade nv-set-note [overflow-wrap:anywhere]">{err || st.problem}</p>
                    )}

                    {canManage && !st.connected && !pending && p.tokenHint && (
                      <div className="flex items-center gap-1.5">
                        <input
                          value={tokenInput[p.id] || ""}
                          onChange={(e) => setTokenInput((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          placeholder={p.tokenHint}
                          type="password"
                          className="flex-1 min-w-0 bg-[var(--nv-control)] border border-[var(--nv-line)] rounded-lg px-2 py-2 text-[13px] outline-none"
                        />
                        <Button
                          size="sm"
                          onClick={() => act(p.id, `/auth/${p.id}/token`, { token: (tokenInput[p.id] || "").trim() })}
                          disabled={!tokenInput[p.id]?.trim() || busy === p.id}
                          className="shrink-0"
                        >
                          Save
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {status === "found" && !locked && (
            !entry ? (
              <Button variant="primary" icon={Plus} onClick={addBridge} className="justify-self-start">
                Add Nova Bridge
              </Button>
            ) : (
              <p className="nv-set-note">{inUse ? "In use" : "Added"}</p>
            )
          )}

          {status === "missing" && (
            <>
              <div className="nv-set-note">
                <p>Use your Google (including the Gemini app), Claude or ChatGPT subscription like OpenRouter, at no API cost.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button icon={RefreshCw} onClick={() => setRound((r) => r + 1)}>
                  Search again
                </Button>
                {!manual && (
                  <Button variant="ghost" size="sm" onClick={() => setManual(true)} >
                    Enter address
                  </Button>
                )}
              </div>
              {entry?.key && <p className="nv-set-note">Only this Bridge's own addresses are checked. Computer moved? Enter its new address.</p>}
              {/* away from home: Tailscale reaches it with nothing to forward */}
              <p className="nv-set-note" data-testid="bridge-tailscale">
                {settings.bridgeTailnet
                  ? "Away from home? Turn Tailscale on here; Nova finds the computer through it."
                  : <>Away from home? Install <a href="https://tailscale.com/download" target="_blank" rel="noreferrer" className="underline">Tailscale</a> on this device and the computer, same account.</>}
              </p>
              {manual && (
                <ManualAddress onFound={(hit) => {
                  setManual(false);
                  /* a moved, paired bridge: save the address; the old key no longer counts there (pairedBase) */
                  if (entry?.key && entry.base !== hit.base) onChange(patchProvider(settings, entry.id, { base: hit.base }));
                  else settle(hit);
                }} />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* For a bridge that cannot be found by itself (another network, a VPN). */
function ManualAddress({ onFound }) {
  const [text, setText] = useState("");
  const [state, setState] = useState(null);
  const tryIt = async () => {
    const u = bridgeUrl(text);
    if (!u) return;
    setState("trying");
    const health = await probe(u, 4000);
    if (health) onFound({ base: u, health });
    else setState("fail");
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <TextInput
            value={text}
            onChange={(e) => { setText(e.target.value.trim()); setState(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); tryIt(); } }}
            placeholder="e.g. 192.168.1.5 or a Tailscale name"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
          />
        </div>
        <AccBtn disabled={!bridgeUrl(text) || state === "trying"} onClick={tryIt} className="shrink-0">Connect</AccBtn>
      </div>
      {state === "fail" && <p className="nv-set-note">Nothing answered at {hostOf(bridgeUrl(text))}.</p>}
    </div>
  );
}

/* The Format row's label, with a "?" that opens a short explanation. */
function FormatField({ children }) {
  const [help, setHelp] = useState(false);
  return (
    <div>
      <div className="flex items-center gap-1 mb-2">
        <span className="nv-label">Format</span>
        <button type="button" onClick={() => setHelp(true)} aria-label="What do these mean?" className="p-2 -m-2 text-zinc-500 hover:text-zinc-300 inline-flex">
          <CircleHelp size={14} />
        </button>
      </div>
      {children}
      {help && (
        <Modal title="Which format?" popup onClose={() => setHelp(false)}>
          <ul className="space-y-3 text-sm text-zinc-300 leading-relaxed list-disc pl-5">
            <li><b className="text-zinc-100">Chat completion</b>: Nova sends the chat as a list of messages, and the server gets it ready for the model. Pick this if unsure.</li>
            <li><b className="text-zinc-100">Text completion</b>: Nova sends one block of text and gets it ready itself. More control, and it works with any local server.</li>
            <li><b className="text-zinc-100">Prompt format</b>: only for text completion. Each model family expects its own tags around every message. Pick the one that matches your model.</li>
            <li>A wrong prompt format still replies, but with stray tags or replies that never stop.</li>
          </ul>
        </Modal>
      )}
    </div>
  );
}

/* The instruct template a text-completion server is written to: the
   families SillyTavern ships, or an instruct file exported from it. */
function InstructPicker({ value, onChange }) {
  const fileRef = useRef(null);
  const [err, setErr] = useState("");
  const load = async (file) => {
    const t = instructFrom(await file.text());
    if (!t) { setErr(`${file.name} is not an instruct template.`); return; }
    setErr("");
    onChange(t);
  };
  const imported = !INSTRUCT_TEMPLATES.some((t) => t.name === value.name);
  return (
    <div>
      <span className="nv-label block mb-2">Prompt format</span>
      <div className="flex flex-wrap gap-1.5">
        {INSTRUCT_TEMPLATES.map((t) => (
          <Button key={t.name} size="sm" selected={value.name === t.name} onClick={() => onChange(t)}>{t.name}</Button>
        ))}
        {imported && <Button size="sm" selected>{value.name}</Button>}
        <Button size="sm" icon={Plus} onClick={() => fileRef.current?.click()}>Load</Button>
      </div>
      {err && <p role="alert" className="nv-form-error mt-2">{err}</p>}
      <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) load(f); }} />
    </div>
  );
}
