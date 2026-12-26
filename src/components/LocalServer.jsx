import { useCallback, useEffect, useReducer, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Button, Row } from "./ui.jsx";
import { SelectRow } from "./SettingRows.jsx";
import { fetchLocalServer, localName, localServerOf, subscribeLocal, templateForModel } from "../lib/localServer.js";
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
export const SetupSteps = ({ name = "KoboldCpp" }) => (
  <ol className="nv-set-note list-decimal pl-5 space-y-1">
    <li>Open {name} on your computer and load a model</li>
    <li>Keep this device on the same Wi-Fi</li>
    <li>Allow {name} if Windows asks about networks</li>
  </ol>
);

const hostOf = (u) => { try { return new URL(u).host; } catch { return u || ""; } };
const kTokens = (n) => (n >= 1000 ? `${(n / 1024).toFixed(n % 1024 ? 1 : 0)}k` : String(n));

/* the server line under the model: "KoboldCpp 1.126.2 · 8k context · 14.6 tok/s" */
export function serverLine(info) {
  if (!info?.online) return "";
  return [info.server, info.ctx ? `${kTokens(info.ctx)} context` : "", info.perf?.speed ? `${info.perf.speed.toFixed(1)} tok/s` : ""].filter(Boolean).join(" · ");
}

/* Rows for a Block, under the model of a server on your own machine: it serves
   the one model it was started with, so this shows that model, the server,
   its context and last speed, and the prompt format, picked from the
   model's own template or its name unless chosen by hand. */
export function LocalServerCard({ provider, onChange, bridgeLan }) {
  const { info, checking, refresh } = useLocalServer(provider.base, provider.key, { poll: 15000 });
  const [looking, setLooking] = useState(false);
  const tpl = textTemplateOf(provider);
  const auto = provider.instructAuto !== false;
  const text = provider.protocol === "text";
  const format = !info?.model ? "Automatic"
    : info.template ? `${tpl.name} · from the model`
    : templateForModel(info.model) ? `${tpl.name} · from the model's name`
    : `Model not recognised, using ${tpl.name}`;

  const search = async () => {
    setLooking(true);
    try {
      const hit = await findKobold({ saved: provider.base, bridgeLan });
      if (hit) { onChange({ base: hit.base }); await fetchLocalServer(hit.base, provider.key, { fresh: true }); }
    } finally { setLooking(false); }
  };

  const name = localName(provider);
  return (
    <>
      <Row
        label={info?.online ? info.model || "Model loaded" : checking || looking ? "Connecting…" : `${name} is not answering`}
        sub={info?.online ? serverLine(info) : `${hostOf(provider.base)} · start ${name === "Local server" ? "it" : name} on the computer`}
        trailing={<Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => refresh(true)} disabled={checking} aria-label="Check again" />}
      />
      {!info?.online && !checking && (
        <div className="nv-set-pad">
          <SetupSteps name={name === "Local server" ? "the server" : name} />
          <Button className="justify-self-start" icon={Search} onClick={search} disabled={looking}>{looking ? "Looking on your Wi-Fi…" : "Find on Wi-Fi"}</Button>
        </div>
      )}
      {text && <SelectRow label="Prompt format" sub={auto ? format : null} value={auto ? "" : tpl.name}
        onChange={(v) => onChange(v ? { instructAuto: false, instruct: INSTRUCT_TEMPLATES.find((t) => t.name === v) } : { instructAuto: true })}
        options={[{ value: "", label: "Automatic" }, ...(auto || INSTRUCT_TEMPLATES.some((t) => t.name === tpl.name) ? [] : [{ value: tpl.name, label: tpl.name }]), ...INSTRUCT_TEMPLATES.map((t) => ({ value: t.name, label: t.name }))]} />}
    </>
  );
}
