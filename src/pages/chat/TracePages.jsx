import { useMemo, useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { Disclosure } from "../../components/motion/Disclosure.jsx";
import { Button, TextInput } from "../../components/ui.jsx";
import { money } from "../../lib/api.js";
import { swipeList } from "../../lib/swipes.js";
import { showToast } from "../../lib/toast.js";
import { formatTokens } from "../../lib/tokens.js";
import { addUsage, firstChange, previousOf, segmentsOf, traceText, useRequests } from "../../lib/trace.js";

/* ---------- what a reply took ---------- */

/* "3.2k in (2.9k cached), 310 out, $0.0041, 12 s"; what was not reported is left out */
export const usageLine = (u) => [
  u.in != null && `${formatTokens(u.in)} in${u.cached ? ` (${formatTokens(u.cached)} cached)` : ""}`,
  u.out != null && `${formatTokens(u.out)} out`,
  u.cost != null && money(u.cost),
  u.ms != null && `${u.ms < 9950 ? (u.ms / 1000).toFixed(1) : Math.round(u.ms / 1000)} s`,
].filter(Boolean).join(", ");

/* every version of every reply still in the chat */
export function SpentLine({ messages }) {
  const total = useMemo(() => messages.flatMap(swipeList).reduce((sum, v) => addUsage(sum, v.usage), null), [messages]);
  if (total?.in == null && total?.out == null && total?.cost == null) return null;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="nv-sub">Replies in this chat</span>
      <span className="nv-num text-sm text-right">{usageLine({ ...total, ms: null })}</span>
    </div>
  );
}

/* ---------- what was sent ---------- */

function Segment({ s }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="nv-sent-part">
        <span className="flex-1 min-w-0 truncate">{s.label}</span>
        <span className="nv-meta">{s.role}</span>
        <span className="nv-num">{formatTokens(s.tokens)}</span>
      </button>
      <Disclosure open={open}>{open && <pre className="nv-sent-text">{s.text.trim()}</pre>}</Disclosure>
    </li>
  );
}

function Request({ record, before }) {
  const segments = useMemo(() => segmentsOf(record), [record]);
  const change = useMemo(() => firstChange(before, record), [before, record]);
  const pictures = record.messages.reduce((n, m) => n + (m.images || 0), 0);
  const copy = () => navigator.clipboard.writeText(traceText(record)).then(() => showToast("Copied"), () => showToast("Could not copy.", { tone: "warn" }));
  return (
    <div className="space-y-2 pb-3">
      {change && (
        <p className="nv-sub">
          {change.same
            ? "Everything sent the time before was sent again unchanged."
            : `The first ${formatTokens(change.tokens)} tokens match the request before. The first change is in ${change.label}.`}
        </p>
      )}
      <ul className="nv-sent-list">{segments.map((s, i) => <Segment key={i} s={s} />)}</ul>
      {pictures > 0 && <p className="nv-sub">{pictures === 1 ? "1 picture was sent too." : `${pictures} pictures were sent too.`}</p>}
      <Button size="sm" onClick={copy}><Copy size={15} aria-hidden /> Copy it all</Button>
    </div>
  );
}

/* The last requests for replies, newest first (trace.js). */
export function RequestsPage({ chatId, open, onOpen }) {
  const records = useRequests(chatId);
  return (
    <section className="space-y-2" aria-label="What was sent">
      <h3 className="nv-title">What was sent</h3>
      {!records.length && <p className="nv-sub">The next reply shows here, with every piece of text the model gets.</p>}
      <ul className="nv-lore-list nv-sent-requests">
        {[...records].reverse().map((r) => (
          <li key={r.id}>
            <button type="button" aria-expanded={open === r.id} onClick={() => onOpen(open === r.id ? null : r.id)} className="nv-sent-head">
              <span>{r.kind}, {new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
              <span className="nv-sub truncate">{r.model}</span>
              {r.usage && <span className="nv-sub nv-num">{usageLine(r.usage)}</span>}
            </button>
            <Disclosure open={open === r.id}>{open === r.id && <Request record={r} before={previousOf(records, r)} />}</Disclosure>
          </li>
        ))}
      </ul>
      {records.length > 0 && <p className="nv-sub">The last few requests for replies, kept until Nova closes. Tokens are estimated from the text.</p>}
    </section>
  );
}

/* ---------- Variables ---------- */

export const hasVariables = (chat) => Object.keys(chat.vars || {}).length > 0 || chat.messages.some((m) => m.varDiff);

function Variable({ name, value, onSet }) {
  const [text, setText] = useState(null);   // null while it is not being edited
  const save = () => { if (text != null && text !== String(value)) onSet(name, text); setText(null); };
  return (
    <li className="flex items-center gap-2 py-1.5">
      <span className="flex-1 min-w-0 break-words text-sm">{name}</span>
      <div className="w-1/2">
        <TextInput aria-label={name} value={text ?? String(value ?? "")} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      </div>
      <Button size="sm" variant="ghost" aria-label={`Remove ${name}`} data-tip="Remove" onClick={() => onSet(name, null)}><Trash2 size={16} aria-hidden /></Button>
    </li>
  );
}

export function VariablesPage({ chat, onSet }) {
  const vars = Object.entries(chat.vars || {}).sort(([a], [b]) => a.localeCompare(b));
  const changes = useMemo(
    () => chat.messages.flatMap((m, i) => (m.varDiff ? [{ id: m.id, at: i + 1, who: m.role === "user" ? "Your message" : "Reply", diff: Object.entries(m.varDiff) }] : [])).reverse(),
    [chat.messages],
  );
  const shown = (v) => (v == null ? "nothing" : v === "" ? "empty" : String(v));
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="nv-title">Now</h3>
        {vars.length ? <ul>{vars.map(([k, v]) => <Variable key={k} name={k} value={v} onSet={onSet} />)}</ul> : <p className="nv-sub">Nothing is set.</p>}
      </section>
      {changes.length > 0 && (
        <section className="space-y-2">
          <h3 className="nv-title">Changes</h3>
          <ul className="nv-lore-list">
            {changes.map((c) => (
              <li key={c.id}>
                <span>{c.who}, message {c.at}</span>
                {c.diff.map(([k, [was, now]]) => <span key={k} className="nv-sub break-words">{k}: {shown(was)} → {shown(now)}</span>)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
