import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus, ShoppingBag, Smartphone, Sparkles, Timer, Zap } from "lucide-react";
import { RP } from "../../components/RP.jsx";
import { Avatar, Button } from "../../components/ui.jsx";
import { phoneTags } from "../../lib/phone.js";
import { hasStoryTags, storyParts } from "../../lib/play.js";
import { splitVoices } from "../../lib/storyVoice.js";

/* ---------- a story message, drawn ----------

   The text of a reply as the reader sees it:
   - its voices apart: a reply with **Name:** blocks (Nova Scope, universes)
     shows one block per speaker, each with their picture and name
     (storyVoice.js splitVoices), so a scene with several people reads like
     one, not like a wall of bold names;
   - its <phone> tags as phone cards (phone.js);
   - its play tags as game cards (play.js): choices, quick-time events,
     shops, gains and losses, pop-ups and next actions.

   `m`: the message ({ id, content, role, played }); `live`: it is the newest
   message and nothing is being written, so its choices and events can be
   played; `streaming`: the reply is still arriving (half a tag is held
   back, nothing can be played). `actions` (ChatPage rowActions): picOf,
   openPhone, playPick, playQte, playBuy. */
export function StoryText({ m, look, depth, actions, live = false, streaming = false }) {
  const text = String(m.content || "");
  const display = look?.display;
  const tagged = hasStoryTags(text);
  const parts = tagged ? storyParts(text, { streaming }) : [{ type: "text", text }];
  /* voices are drawn apart when the reply has more than one block; a preset
     that draws the text as HTML still draws each block, so the scene stays
     one conversation of separate speakers, not a wall of bold names */
  const plain = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
  const blocks = splitVoices(plain);
  const voiced = m.role === "assistant" && blocks.length > 1 && blocks.some((b) => b.name);
  if (!tagged && !voiced) return <RP text={text} display={display} role={m.role} depth={depth} />;

  const out = [];
  let phoneIdx = 0;
  const tags = tagged ? phoneTags(text) : [];
  parts.forEach((p, i) => {
    if (p.type === "text") {
      if (!voiced) { out.push(<RP key={`t${i}`} text={p.text.trim()} display={display} role={m.role} depth={depth} />); return; }
      splitVoices(p.text).forEach((b, k) => out.push(
        <Voice key={`v${i}.${k}`} name={b.name} src={b.name ? actions?.picOf?.(b.name) : null}>
          <RP text={b.text} display={display} role={m.role} depth={depth} />
        </Voice>,
      ));
      return;
    }
    if (p.type === "phone") { const t = tags[phoneIdx++]; if (t) out.push(<PhoneTag key={`p${i}`} tag={t} onOpen={() => actions?.openPhone?.(t.kind === "post" ? { app: "murmur" } : { app: "messages" })} />); return; }
    if (p.type === "gain" || p.type === "lose") out.push(<Effect key={`e${i}`} part={p} />);
    else if (p.type === "popup") out.push(<Popup key={`u${i}`} part={p} />);
    else out.push(<PlayPart key={p.key} m={m} part={p} actions={actions} live={live} streaming={streaming} />);
  });
  return <div className="nv-story space-y-2">{out}</div>;
}

/* One card a player acts on (a choice, a quick-time event, a shop, next
   actions), on its message or in the universe hub (UniverseHub.jsx). */
export function PlayPart({ m, part: p, actions, live = false, streaming = false }) {
  const played = m.played?.[p.key];
  const can = live && !streaming;
  if (p.type === "choice") return <ChoiceCard part={p} played={played} live={can} onPick={(o) => actions?.playPick?.(m, p.key, o, p)} />;
  if (p.type === "qte") return <QteCard part={p} played={played} live={can} onDone={(won) => actions?.playQte?.(m, p.key, won, p)} />;
  if (p.type === "shop") return <ShopCard part={p} busy={streaming} onBuy={(item) => actions?.playBuy?.(m, p, item)} />;
  if (p.type === "actions") return <ActionsCard part={p} played={played} live={can} onPick={(text) => actions?.playPick?.(m, p.key, { text }, p)} />;
  return null;
}

/* one speaker's block: its own bubble with their picture and name, so a
   scene reads as people talking to each other, not one wall of text */
function Voice({ name, src, children }) {
  if (!name) return <div className="nv-voice" data-voice="">{children}</div>;
  return (
    <div className="nv-voice rounded-2xl px-3 py-2.5 border border-[var(--nv-line)]" style={{ background: "var(--nv-control)" }} data-voice={name}>
      <div className="flex items-center gap-2 mb-1.5">
        <Avatar src={src} name={name} size="w-7 h-7" />
        <span className="nv-label leading-none" data-voice-name="">{name}</span>
      </div>
      {children}
    </div>
  );
}

/* the frame every game card shares: a hairline card on the control surface */
const card = "nv-play my-2 block w-full max-w-[360px] rounded-[18px] px-3.5 py-3 border border-[var(--nv-line)]";
const cardStyle = { background: "var(--nv-control)" };
const Head = ({ icon: Icon, children }) => (
  <span className="nv-label flex items-center gap-1.5 text-[var(--nv-muted)]"><Icon size={11} aria-hidden />{children}</span>
);

function PhoneTag({ tag, onOpen }) {
  const head = tag.kind === "post" ? `${tag.from || "Someone"} posted` : tag.kind === "notify" ? (tag.from || "Notification") : `${tag.from || "Text"}${tag.to ? ` → ${tag.to}` : ""}`;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className={`${card} text-left`} style={cardStyle} data-testid="phone-tag" data-kind={tag.kind}>
      <Head icon={Smartphone}>{head}</Head>
      <span className="mt-1 block text-[14px] leading-snug whitespace-pre-wrap break-words text-[var(--nv-ink)]">{tag.text}</span>
    </button>
  );
}

/* A timer that runs while `on`: { left (s), frac (1 → 0) }, calling `onEnd` once at zero. */
function useCountdown(seconds, on, onEnd) {
  const [left, setLeft] = useState(seconds);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (!on || !seconds) return undefined;
    const t0 = Date.now();
    const id = setInterval(() => {
      const l = Math.max(0, seconds - (Date.now() - t0) / 1000);
      setLeft(l);
      if (l <= 0) { clearInterval(id); end.current?.(); }
    }, 100);
    return () => clearInterval(id);
  }, [on, seconds]);
  return { left, frac: seconds ? left / seconds : 1 };
}

/* the draining bar of a timed choice or a quick-time event (transform only) */
const Drain = ({ frac }) => (
  <span aria-hidden className="mt-2 block h-1 rounded-full overflow-hidden" style={{ background: "var(--nv-line)" }}>
    <span className="block h-full origin-left" style={{ background: "var(--nv-ink)", transform: `scaleX(${frac})`, transition: "transform .1s linear" }} />
  </span>
);

/* A decision: the options as buttons; the one taken stays marked, with
   "… will remember that." under it. Timed: when the bar runs out the
   default option (or silence) is taken. Choices on older messages show
   what was chosen, or that the moment passed. */
/* what a timed choice records when nobody chose */
export const SILENT = "(silence)";
function ChoiceCard({ part, played, live, onPick }) {
  const open = live && played == null;
  const { left, frac } = useCountdown(part.timer || 0, open && !!part.timer, () => onPick(part.options.find((o) => o.fallback) || { text: SILENT, silent: true }));
  const taken = played ? part.options.find((o) => o.text === played) : null;
  return (
    <section className={card} style={cardStyle} aria-label="Choice" data-testid="play-choice">
      <Head icon={part.timer ? Timer : Sparkles}>{part.title || "Your choice"}{open && part.timer ? ` · ${Math.ceil(left)}s` : ""}</Head>
      <div className="mt-2 space-y-1.5" role="group">
        {part.options.map((o) => {
          const mine = played === o.text;
          return (
            <Button
              key={o.text}
              type="button"
              variant="secondary"
              size="md"
              selected={mine}
              disabled={!open}
              onClick={(e) => { e.stopPropagation(); onPick(o); }}
              className={`w-full !justify-start text-left !h-auto min-h-11 py-2 whitespace-normal ${played && !mine ? "opacity-50" : ""}`}
              data-option=""
            >
              {mine && <Check size={14} aria-hidden className="shrink-0" />}
              <span className="min-w-0"><RP text={o.text} /></span>
            </Button>
          );
        })}
      </div>
      {open && part.timer ? <Drain frac={frac} /> : null}
      {taken?.remember && <p className="mt-2 text-xs italic text-[var(--nv-muted)]" data-testid="play-remember">{taken.remember}</p>}
      {played === SILENT && <p className="mt-2 text-xs italic text-[var(--nv-muted)]">You said nothing.</p>}
      {!live && played == null && <p className="mt-2 text-xs text-[var(--nv-faint)]">The moment passed.</p>}
    </section>
  );
}

/* A quick-time event: tap the button `taps` times before the bar runs out. */
function QteCard({ part, played, live, onDone }) {
  const open = live && played == null;
  const [n, setN] = useState(0);
  const settled = useRef(false);
  const finish = (won) => { if (settled.current) return; settled.current = true; onDone(won); };
  const { frac } = useCountdown(part.time, open, () => finish(false));
  const tap = (e) => {
    e.stopPropagation();
    if (!open) return;
    const next = n + 1;
    setN(next);
    if (next >= part.taps) finish(true);
  };
  return (
    <section className={card} style={cardStyle} aria-label="Quick-time event" data-testid="play-qte">
      <Head icon={Zap}>{played ? (played === "won" ? "Made it" : "Too slow") : open ? `Tap ${part.taps - n}×` : "Quick-time event"}</Head>
      <Button type="button" variant={open ? "primary" : "secondary"} size="lg" disabled={!open} onClick={tap} className="mt-2 w-full" data-testid="play-qte-tap">
        {part.label}
      </Button>
      {open && <Drain frac={frac} />}
    </section>
  );
}

/* A shop: each item with its price and Buy. Buying writes one narrator line
   with the cost and the item (ChatPage playBuy), no reply. */
function ShopCard({ part, busy, onBuy }) {
  return (
    <section className={card} style={cardStyle} aria-label={part.name || "Shop"} data-testid="play-shop">
      <Head icon={ShoppingBag}>{part.name || "Shop"}</Head>
      <ul className="mt-2 divide-y divide-[var(--nv-line)]">
        {part.items.map((it) => (
          <li key={it.name} className="flex items-center gap-3 py-2 min-w-0">
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-[var(--nv-ink)] truncate">{it.name}</span>
              {it.note && <span className="block text-xs text-[var(--nv-muted)] truncate">{it.note}</span>}
            </span>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={(e) => { e.stopPropagation(); onBuy(it); }} data-testid="play-buy">
              {it.price ? `${it.price}${part.currency ? ` ${part.currency}` : ""}` : "Free"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* +20 Gold / −10 Health, inline */
function Effect({ part }) {
  const gain = part.type === "gain";
  return (
    <span className="nv-play-pill inline-flex items-center gap-1 mr-1.5 my-0.5 px-2 h-6 rounded-full border border-[var(--nv-line)] text-xs tabular-nums text-[var(--nv-ink)]" data-testid="play-effect" data-kind={part.type}>
      {gain ? <Plus size={11} aria-hidden /> : <Minus size={11} aria-hidden />}
      {part.n !== 1 || /^\d/.test(part.thing) ? `${part.n} ` : ""}{part.thing}
    </span>
  );
}

/* a notable moment, set apart */
function Popup({ part }) {
  return (
    <aside className={`${card} border-[var(--nv-line-strong)]`} style={cardStyle} data-testid="play-popup">
      <Head icon={Sparkles}>{part.title || "Moment"}</Head>
      <p className="mt-1 text-[14px] leading-snug text-[var(--nv-ink)]">{part.text}</p>
    </aside>
  );
}

/* what the persona could do next: chips that send it as their turn */
function ActionsCard({ part, played, live, onPick }) {
  const open = live && played == null;
  return (
    <div className="my-2 flex flex-wrap gap-1.5" role="group" aria-label="What you could do" data-testid="play-actions">
      {part.list.map((a) => (
        <Button key={a} type="button" size="sm" variant="secondary" selected={played === a} disabled={!open} onClick={(e) => { e.stopPropagation(); onPick(a); }} className={`!h-auto min-h-9 py-1.5 whitespace-normal text-left ${played && played !== a ? "opacity-50" : ""}`}>
          <RP text={a} />
        </Button>
      ))}
    </div>
  );
}
