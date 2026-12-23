import { useCallback, useEffect, useReducer, useState } from "react";
import { RefreshCw, Search, Server } from "lucide-react";
import { Button } from "./ui.jsx";
import { fetchLocalServer, localServerOf, subscribeLocal } from "../lib/localServer.js";
import { findKobold } from "../lib/bridgeFind.js";
import { INSTRUCT_TEMPLATES } from "../lib/instruct.js";
import { textTemplateOf } from "../lib/api.js";

/* Redraws when any local server's details arrive, and once when shown:
   Settings is pre-rendered hidden (<Activity>), where the first answer can
   come before anything is listening. A component that reads the cache
   while drawing also needs "use no memo": the React Compiler would keep
   what it drew from the same props. */
export function useLocalServers() {
  const [, bump] = useReducer((n) => n + 1, 0);
  useEffect(() => { bump(); return subscribeLocal(bump); }, []);
}

/* What a local server has loaded, kept fresh while it is on screen. */
export function useLocalServer(base, key = "", { poll = 0 } = {}) {
  useLocalServers();
  const info = localServerOf(base);
  const [checking, setChecking] = useState(false);
  const refresh = useCallback(async (fresh = true) => {
    if (!base) return null;
    setChecking(true);
    try { return await fetchLocalServer(base, key, { fresh }); } finally { setChecking(false); }
  }, [base, key]);
  useEffect(() => { refresh(false); }, [refresh]);
  useEffect(() => {
    if (!poll || !base) return;
    const t = setInterval(() => fetchLocalServer(base, key, { fresh: true }), poll);
    return () => clearInterval(t);
  }, [poll, base, key]);
  return { info, checking, refresh };
}

/* what has to be true for Nova to reach it, for someone who has never run one */
const SETUP_STEPS = ["Open KoboldCpp on your computer and load a model", "Keep this device on the same Wi-Fi", "Allow KoboldCpp if Windows asks about networks"];
export const SetupSteps = () => (
  <ol className="space-y-1.5 text-[12px] text-zinc-400 list-decimal pl-5 marker:text-zinc-500">
    {SETUP_STEPS.map((t) => <li key={t}>{t}</li>)}
  </ol>
);

const hostOf = (u) => { try { return new URL(u).host; } catch { return u || ""; } };
const kTokens = (n) => (n >= 1000 ? `${(n / 1024).toFixed(n % 1024 ? 1 : 0)}k` : String(n));

/* the server line under the model: "KoboldCpp 1.126.2 · 8k context · 14.6 tok/s" */
export function serverLine(info) {
  if (!info?.online) return "";
  return [info.server, info.ctx ? `${kTokens(info.ctx)} context` : "", info.perf?.speed ? `${info.perf.speed.toFixed(1)} tok/s` : ""].filter(Boolean).join(" · ");
}

/* In place of the model list for a server on your own machine: it serves
   the one model it was started with, so this shows that model, the server,
   its context and last speed, and the prompt format, picked from the
   model's name unless chosen by hand. */
export function LocalServerCard({ provider, onChange, bridgeLan }) {
  const { info, checking, refresh } = useLocalServer(provider.base, provider.key, { poll: 15000 });
  const [looking, setLooking] = useState(false);
  const [formats, setFormats] = useState(false);
  const tpl = textTemplateOf(provider);
  const auto = provider.instructAuto !== false;
  const text = provider.protocol === "text";

  const search = async () => {
    setLooking(true);
    try {
      const hit = await findKobold({ saved: provider.base, bridgeLan });
      if (hit) { onChange({ base: hit.base }); await fetchLocalServer(hit.base, provider.key, { fresh: true }); }
    } finally { setLooking(false); }
  };

  return (
    <div className="space-y-3">
      <div className="nv-hair rounded-xl px-3.5 py-3 flex items-center gap-3">
        <Server size={17} strokeWidth={1.6} className="shrink-0" style={{ color: info?.online ? "var(--nv-ink)" : "var(--nv-muted)" }} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-zinc-100 truncate">{info?.online ? info.model || "Model loaded" : checking || looking ? "Connecting…" : "Not answering"}</p>
          <p className="text-[11px] text-zinc-500 truncate">{info?.online ? serverLine(info) : `${hostOf(provider.base)} · start KoboldCpp on the computer`}</p>
        </div>
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => refresh(true)} disabled={checking} aria-label="Check again" />
      </div>
      {!info?.online && !checking && (
        <div className="space-y-3">
          <SetupSteps />
          <Button className="w-full" icon={Search} onClick={search} disabled={looking}>{looking ? "Looking on your Wi-Fi…" : "Find on Wi-Fi"}</Button>
        </div>
      )}
      {text && (
        <div className="nv-hair rounded-xl px-3.5 py-3 space-y-2.5">
          <button type="button" onClick={() => setFormats((o) => !o)} className="w-full flex items-center justify-between gap-3 text-left" aria-expanded={formats}>
            <span className="min-w-0">
              <span className="block text-sm text-zinc-100">Prompt format</span>
              <span className="block text-[11px] text-zinc-500 truncate">{auto ? (info?.model ? `${tpl.name} · from the model's name` : "Automatic") : tpl.name}</span>
            </span>
            <span className="text-[11px] text-zinc-500 shrink-0">{formats ? "Done" : "Change"}</span>
          </button>
          {formats && (
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" selected={auto} onClick={() => onChange({ instructAuto: true })}>Automatic</Button>
              {INSTRUCT_TEMPLATES.map((t) => (
                <Button key={t.name} size="sm" selected={!auto && tpl.name === t.name} onClick={() => onChange({ instructAuto: false, instruct: t })}>{t.name}</Button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
