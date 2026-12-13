import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { fetchBridgeUsage, money } from "../lib/api.js";
import { usageOf, usageStore } from "../lib/fallback.js";
import { timeLeft } from "../lib/timeLeft.js";
import { Button, Skeleton } from "./ui.jsx";

/* ---------- what the Nova Bridge's subscriptions have left ----------

   Asked of the Bridge's /usage when the Usage tab opens and once a minute
   while it stays open. Antigravity reports a fraction left per model, which
   the Bridge sorts into the 5-hour and weekly windows; the Gemini app
   reports nothing, so the Bridge counts what it sent today; Hoplite
   reports its workspace's spend. Claude and ChatGPT report nothing at all.
   Every card adds what this app counted for that service, and the last
   limit it hit through the Bridge. */

const REFRESH_MS = 60 * 1000;
const NAMES = { antigravity: "Google Antigravity", "gemini-web": "Gemini app", claude: "Claude", openai: "ChatGPT", hoplite: "Hoplite", zed: "Zed", opencode: "OpenCode", kilo: "Kilo" };
const ORDER = ["antigravity", "hoplite", "zed", "opencode", "kilo", "gemini-web", "claude", "openai"];

export const fmtNum = (n) =>
  !n ? "0" : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

const clock = (iso) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
};
const pct = (r) => (typeof r === "number" && Number.isFinite(r) ? Math.round(Math.max(0, Math.min(1, r)) * 100) : null);

/* "resets in 3h 20m", with the local clock time on hover */
function Resets({ at, now, lead = "resets" }) {
  if (!at) return null;
  const left = timeLeft(at, now);
  return <span title={clock(at)}>{left ? `${lead} in ${left}` : `${lead} now`}</span>;
}

export function Bar({ label, value, thin = false }) {
  const p = pct(value);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p ?? undefined}
      aria-valuetext={p == null ? "Not reported" : `${p}% left`}
      className={`w-full ${thin ? "h-1" : "h-1.5"} rounded-full bg-[var(--nv-control)] overflow-hidden`}
    >
      <div className="h-full rounded-full" style={{ width: `${p ?? 0}%`, background: "var(--acc)" }} />
    </div>
  );
}

/* "ok" | "low" | "out": is this service running out */
const STATUS = { ok: "OK", low: "Running low", out: "Ran out" };
export function Status({ level }) {
  if (!STATUS[level]) return null;
  return (
    <span className="text-[10px] px-2 py-0.5 rounded-full shrink-0" style={level === "ok" ? { color: "var(--nv-muted)", background: "var(--nv-control)" } : level === "low" ? { color: "var(--nv-ink)", border: "1px solid var(--nv-ink)" } : { color: "var(--nv-bg)", background: "var(--nv-ink)" }}>
      {STATUS[level]}
    </span>
  );
}

export function Card({ title, status, action, children }) {
  return (
    <div className="p-4 rounded-3xl nv-glass space-y-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[11px] font-medium tracking-wide text-zinc-400 uppercase">{title}</p>
        <Status level={status} />
        {action}
      </div>
      {children}
    </div>
  );
}

export const Note = ({ children }) => <p className="text-[11px] text-zinc-500 leading-relaxed">{children}</p>;

/* one label and figure, joined by a rule */
export function Row({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-[11px] text-zinc-500 shrink-0">{label}</span>
      <span className="h-px flex-1 bg-[var(--nv-control)]" />
      <span className="text-xs text-zinc-200 shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

/* what this app counted for one service: this session, and on this device */
export function Tally({ session, all }) {
  return (
    <>
      <Row label="Tokens, this session" value={`${fmtNum(session?.tokensIn)} in · ${fmtNum(session?.tokensOut)} out`} />
      <Row label="Replies, this session" value={String(session?.replies || 0)} />
      <Row label="Tokens, on this device" value={`${fmtNum(all?.tokensIn)} in · ${fmtNum(all?.tokensOut)} out`} />
    </>
  );
}

const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/* the last time the Bridge said this service ran out, within the hour */
const recentHit = (u, now) => (u.limitHit?.at && now - Date.parse(u.limitHit.at) < 3600e3 ? u.limitHit : null);
function LimitHit({ u, now }) {
  const hit = recentHit(u, now);
  return hit ? <p className="text-xs text-zinc-100">Ran out at {hhmm(hit.at)}{hit.message ? `: ${hit.message}` : ""}</p> : null;
}

function Antigravity({ name, u, now, extra }) {
  const [open, setOpen] = useState(false);
  const windows = Array.isArray(u.windows) ? u.windows : [];
  const models = Array.isArray(u.models) ? u.models : [];
  const lowest = windows.length ? Math.min(...windows.map((w) => Number(w.remaining) || 0)) : null;
  const level = recentHit(u, now) || lowest === 0 ? "out" : lowest == null ? null : lowest < 0.2 ? "low" : "ok";
  return (
    <Card title={name} status={level}>
      {u.error && <p className="text-[11px] text-zinc-100">{u.error}</p>}
      <LimitHit u={u} now={now} />
      {windows.length ? windows.map((w) => (
        <div key={w.id || w.label} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-zinc-200">{w.label || w.id}</span>
            <span className="text-zinc-400 tabular-nums">{pct(w.remaining) ?? "–"}% left</span>
          </div>
          <Bar label={`${w.label || w.id} allowance left`} value={w.remaining} />
          <p className="text-[11px] text-zinc-500">
            <Resets at={w.resetsAt} now={now} lead="Resets" />
            {w.models ? `${w.resetsAt ? " · " : ""}lowest of ${w.models} model${w.models === 1 ? "" : "s"}` : ""}
          </p>
        </div>
      )) : <Note>Google did not report a quota for this account.</Note>}

      {models.length > 0 && (
        <div>
          <Button size="sm" variant="ghost" iconRight={ChevronDown} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="-ml-2">
            Per model
          </Button>
          {open && (
            <ul className="pt-2 space-y-2.5">
              {models.map((m) => {
                const p = pct(m.remaining);
                return (
                  <li key={m.id} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-[11px]">
                      <span className="text-zinc-200 truncate">{m.name || m.id}</span>
                      <span className="text-zinc-500 shrink-0 tabular-nums">
                        {p == null ? "Not reported" : `${p}%`}
                        {m.resetsAt && <> · <Resets at={m.resetsAt} now={now} /></>}
                      </span>
                    </div>
                    <Bar label={`${m.name || m.id} allowance left`} value={m.remaining} thin />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {extra}
      <Note>5-hour and weekly allowances, per model.</Note>
    </Card>
  );
}

function GeminiApp({ name, u, now, extra }) {
  const n = Number(u.requests) || 0;
  const byModel = Object.entries(u.byModel || {}).sort((a, b) => b[1] - a[1]);
  const left = timeLeft(u.resetsAt, now);
  const hit = u.limitHitAt ? new Date(u.limitHitAt).getTime() : NaN;
  const reset = u.resetsAt ? new Date(u.resetsAt).getTime() : NaN;
  /* the counted day is the 24 hours before the next reset */
  const hitToday = Number.isFinite(hit) && (Number.isFinite(reset) ? hit > reset - 864e5 && hit <= reset : new Date(hit).toDateString() === new Date(now).toDateString());
  return (
    <Card title={name} status={hitToday ? "out" : "ok"}>
      <div>
        <p className="text-sm text-zinc-100 tabular-nums">{n} prompt{n === 1 ? "" : "s"} today</p>
        <p className="text-[11px] text-zinc-500 tabular-nums">~{fmtNum(u.tokensIn)} tokens in · ~{fmtNum(u.tokensOut)} out (estimated)</p>
      </div>
      {byModel.length > 0 && (
        <ul className="space-y-1">
          {byModel.map(([id, count]) => (
            <li key={id} className="flex items-baseline justify-between gap-3 text-[11px]">
              <span className="text-zinc-400 truncate">{id === "default" ? "Default" : id}</span>
              <span className="text-zinc-200 tabular-nums">{count}</span>
            </li>
          ))}
        </ul>
      )}
      {hitToday && <p className="text-xs text-zinc-100">Limit reached at {new Date(hit).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>}
      <p className="text-[11px] text-zinc-500" title={u.resetsAt ? clock(u.resetsAt) : undefined}>
        Resets at midnight Pacific time{left ? ` (in ${left})` : ""}
      </p>
      {extra}
      <Note>Google does not report this allowance. Counted from Bridge traffic.</Note>
    </Card>
  );
}

/* Hoplite: the workspace's spend from its API, and a limit its CLI reported */
function Hoplite({ name, u, now, extra }) {
  const limit = u.limit;
  const out = recentHit(u, now) || (limit && (!limit.resetsAt || Date.parse(limit.resetsAt) > now));
  return (
    <Card title={name} status={out ? "out" : "ok"}>
      {u.error && <p className="text-[11px] text-zinc-100">{u.error}</p>}
      {limit && out && (
        <p className="text-xs text-zinc-100">
          {limit.message || "Usage limit reached."}{limit.resetsAt ? <> · <Resets at={limit.resetsAt} now={now} /></> : null}
        </p>
      )}
      {!limit && <LimitHit u={u} now={now} />}
      {u.costUsd != null ? (
        <div>
          <Row label="Workspace spend" value={money(u.costUsd)} />
          <Row label="Workspace tokens" value={`${fmtNum(u.tokensIn)} in · ${fmtNum(u.tokensOut)} out`} />
          {u.events ? <Row label="Requests" value={fmtNum(u.events)} /> : null}
        </div>
      ) : <Note>Hoplite's spend shows here once its CLI's key can be read (or HOPLITE_API_KEY is set on the Bridge's computer).</Note>}
      {extra}
      <Note>
        Included allowance and credits:{" "}
        <a href="https://app.hoplite.sh" target="_blank" rel="noreferrer" className="underline underline-offset-2" style={{ color: "var(--acc)" }}>Hoplite</a>
      </Note>
    </Card>
  );
}

/* Claude, ChatGPT: nothing reported, so what this app counted */
function Silent({ name, u, now, extra }) {
  return (
    <Card title={name} status={recentHit(u, now) ? "out" : "ok"}>
      <LimitHit u={u} now={now} />
      {extra}
      <Note>{name} does not report usage.</Note>
    </Card>
  );
}

/* the Bridge itself: what it served since it started */
function BridgeCard({ b, now }) {
  const up = b.startedAt ? timeLeft(new Date(2 * now - b.startedAt).toISOString(), now) : "";
  return (
    <Card title="Nova Bridge" status={b.connected ? "ok" : null}>
      <div>
        <Row label="Subscriptions connected" value={String(b.connected || 0)} />
        <Row label="Requests answered" value={fmtNum(b.requests)} />
        <Row label="Failed" value={fmtNum(b.errors)} />
        {b.active ? <Row label="Writing now" value={String(b.active)} /> : null}
        {up && <Row label="Running for" value={up} />}
      </div>
    </Card>
  );
}

export function BridgeUsage({ settings, bridge }) {
  /* { status: "loading" | "ok" | "fail", providers?, msg? }; a refresh keeps
     the last figures on screen */
  const [state, setState] = useState({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const p = bridge;
  useSyncExternalStore(usageStore.subscribe, () => usageStore.version, () => 0);
  /* the Bridge is asked even when another provider is the one in use */
  const live = useRef(settings);
  live.current = { ...settings, activeProvider: bridge.id };
  const ask = useRef(null);

  const load = () => {
    ask.current?.abort();
    const ctl = new AbortController();
    ask.current = ctl;
    setBusy(true);
    fetchBridgeUsage(live.current, { signal: ctl.signal })
      .then((r) => { if (!ctl.signal.aborted) setState({ status: "ok", providers: r.providers, bridge: r.bridge }); })
      .catch((e) => { if (!ctl.signal.aborted) setState({ status: "fail", msg: e.message }); })
      .finally(() => { if (!ctl.signal.aborted) { setBusy(false); setNow(Date.now()); } });
  };

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => { clearInterval(timer); ask.current?.abort(); };
  }, [p.id, p.base, p.key, p.pairedBase]);

  const providers = state.providers || {};
  const ids = Object.keys(providers).filter((id) => providers[id]?.connected !== false)
    .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));

  return (
    <section aria-label="Bridge limits" aria-busy={busy} className="space-y-3">
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">Bridge limits</p>
        <Button size="sm" icon={RefreshCw} onClick={load} disabled={busy}>{busy ? "Checking…" : "Refresh"}</Button>
      </div>

      {state.status === "loading" && (
        <div className="p-4 rounded-3xl nv-glass space-y-3">
          <p className="text-[11px] text-zinc-500">Checking the Bridge…</p>
          <Skeleton className="h-1.5 rounded-full" />
          <Skeleton className="h-1.5 rounded-full w-2/3" />
        </div>
      )}

      {state.status === "fail" && (
        <div className="p-4 rounded-3xl nv-glass" role="alert">
          <p className="text-xs text-zinc-100">{state.msg}</p>
        </div>
      )}

      {state.status === "ok" && !ids.length && (
        <div className="p-4 rounded-3xl nv-glass">
          <Note>Connect a subscription in Settings → Nova Bridge.</Note>
        </div>
      )}

      {state.status === "ok" && state.bridge && <BridgeCard b={state.bridge} now={now} />}

      {state.status === "ok" && ids.map((id) => {
        const u = providers[id];
        const name = NAMES[id] || id;
        const { session, all } = usageOf(`bridge:${id}`);
        const extra = session || all ? <div><Tally session={session} all={all} /></div> : null;
        const Kind = u.kind === "quota" ? Antigravity : u.kind === "counted" ? GeminiApp : u.kind === "spend" ? Hoplite : Silent;
        return <Kind key={id} name={name} u={u} now={now} extra={extra} />;
      })}
    </section>
  );
}
