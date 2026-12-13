import { useEffect, useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { fetchCredits, money } from "../lib/api.js";
import { serviceKey, usageOf, usageStore } from "../lib/fallback.js";
import { presetOf } from "../lib/providers.js";
import { BridgeUsage, Card, Note, Row, Bar, Status, Tally, fmtNum } from "./BridgeUsage.jsx";
import { Button } from "./ui.jsx";

/* ---------- Settings → Usage ----------

   The auto fallback for the model in use, then one card per connected
   service: every saved provider with a key, and each subscription of a
   paired Nova Bridge (BridgeUsage). Each says whether it is running out. */

const useTallies = () => useSyncExternalStore(usageStore.subscribe, () => usageStore.version, () => 0);

/* the last limit this app saw, while its cooldown lasts */
function limitLevel(all, now) {
  return all?.limitAt && now - all.limitAt < 60 * 60 * 1000 ? "out" : null;
}

/* ---------- OpenRouter: this session, the account's credit, tokens ---------- */

function OpenRouterCard({ provider }) {
  useTallies();
  const [credits, setCredits] = useState({ status: "loading" });
  const load = () => {
    setCredits((c) => ({ ...c, status: "loading" }));
    fetchCredits(provider.key).then((c) => setCredits(c ? { status: "ok", ...c } : { status: "fail" }), () => setCredits({ status: "fail" }));
  };
  useEffect(load, [provider.key]);
  const { session, all } = usageOf(provider.id);
  const now = Date.now();
  const c = credits.status === "ok" ? credits : null;
  const level = limitLevel(all, now) || (c ? (c.balance <= 0 ? "out" : c.balance < Math.max(0.5, c.bought * 0.1) ? "low" : "ok") : null);
  const avg = session?.replies ? session.spent / session.replies : 0;
  return (
    <Card title={provider.name || "OpenRouter"} status={level}
      action={<Button size="sm" variant="ghost" icon={RefreshCw} aria-label="Check credit again" onClick={load} disabled={credits.status === "loading"} />}>
      <div>
        <Row label="This session" value={money(session?.spent || 0)} />
        <Row label="Credit left" value={c ? money(c.balance) : credits.status === "loading" ? "…" : "—"} />
        {c && c.bought > 0 && <Bar label="Credit left" value={c.balance / c.bought} />}
        {c && avg > 0 && c.balance > 0 && <Row label="At this session's pace" value={`~${fmtNum(Math.floor(c.balance / avg))} more replies`} />}
        <Tally session={session} all={all} />
      </div>
      {credits.status === "fail" && <Note>OpenRouter did not say how much credit is left.</Note>}
      {all?.limitAt && level === "out" && <Note>Ran out at {new Date(all.limitAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}: {all.limitMsg}</Note>}
    </Card>
  );
}

/* ---------- any other provider with a key ---------- */

function ApiCard({ provider }) {
  useTallies();
  const { session, all } = usageOf(serviceKey(provider, provider.model));
  const now = Date.now();
  const google = provider.preset === "google";
  const level = limitLevel(all, now) || (session?.replies ? "ok" : null);
  return (
    <Card title={provider.name || presetOf(provider.preset).name} status={level}>
      <div><Tally session={session} all={all} /></div>
      {all?.limitAt && level === "out" && <Note>Ran out at {new Date(all.limitAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}: {all.limitMsg}</Note>}
      {google ? (
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          <a href="https://aistudio.google.com/rate-limit" target="_blank" rel="noreferrer" className="underline underline-offset-2" style={{ color: "var(--acc)" }}>Rate limits</a>
          {" · "}
          <a href="https://aistudio.google.com/usage" target="_blank" rel="noreferrer" className="underline underline-offset-2" style={{ color: "var(--acc)" }}>Usage</a>
        </p>
      ) : (
        <Note>{provider.name || "This service"} does not report spend to apps; these are the figures it sent with each reply.</Note>
      )}
    </Card>
  );
}

export function UsageTab({ data }) {
  const s = data.settings;
  const providers = s.providers || [];
  const bridge = providers.find((p) => p.preset === "nova-bridge" && (p.key || p.pairedBase));
  const keyed = providers.filter((p) => p.preset !== "nova-bridge" && (p.preset === "custom" ? !!p.base : !!p.key));
  return (
    <div className="space-y-3">
      {keyed.map((p) => (p.preset === "openrouter" ? <OpenRouterCard key={p.id} provider={p} /> : <ApiCard key={p.id} provider={p} />))}
      {bridge && <BridgeUsage settings={s} bridge={bridge} />}
      <div className="p-4 sm:p-5 nv-block">
        <p className="text-[11px] text-zinc-600">
          All services, this device: {fmtNum(data.ledger?.tokensIn)} tokens in · {fmtNum(data.ledger?.tokensOut)} out
        </p>
      </div>
    </div>
  );
}
