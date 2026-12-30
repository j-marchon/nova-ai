import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Flag, Gauge, Minus, Plus, ShoppingBag, Signpost, Smartphone, Timer, Zap } from "lucide-react";
import { LinkedPicture } from "../../components/linked.jsx";
import { RP } from "../../components/RP.jsx";
import { Button, Pic } from "../../components/ui.jsx";
import { pop } from "../../components/motion/runtime.js";
import { phoneTags } from "../../lib/phone.js";
import { splitPictures } from "../../lib/pictures.js";
import { hasStoryTags, storyParts } from "../../lib/play.js";
import { Drain, GameCard, Head, card, cardStyle, useCountdown } from "./Game.jsx";

/* ---------- a story message, drawn ----------

   The text of a reply as the reader sees it: its <phone> tags as phone
   cards (phone.js) and what the story marked (play.js): pop-ups and
   gauges. What the persona can do (choices, games, quick-time events,
   shops, next actions) is never in the message: the play area above the
   message box holds it (PlayDock), so reading stays one column of story.
   A scene's voices are split into bubbles before this (MessageRow.jsx,
   storyVoice.js voiceSegments).

   `m`: the message ({ id, content, role, played }); `streaming`: the reply
   is still arriving (half a tag is held back). `actions` (ChatPage
   rowActions): openPhone, playPick, playQte, playBuy, playGame,
   designGame, playStory. */
export function StoryText({ m, look, depth, actions, streaming = false }) {
  const text = String(m.content || "");
  const display = look?.display;
  const words = (t, key) => {
    const parts = look?.pictures?.size ? splitPictures(t, look.pictures) : [t];
    return parts.map((p, i) => (typeof p === "string"
      ? <RP key={`${key}${i}`} text={p} display={display} role={m.role} depth={depth} />
      : <LinkedPicture key={`${key}${i}`} {...p} onOpen={actions?.preview} />));
  };
  if (!hasStoryTags(text)) return words(text, "t");

  const out = [];
  let phoneIdx = 0;
  const tags = phoneTags(text);
  storyParts(text, { streaming }).forEach((p, i) => {
    if (p.type === "text") { out.push(...words(p.text.trim(), `t${i}-`)); return; }
    if (p.type === "phone") { const t = tags[phoneIdx++]; if (t) out.push(<PhoneTag key={`p${i}`} tag={t} onOpen={() => actions?.openPhone?.(t.kind === "post" ? { app: "murmur" } : { app: "messages" })} />); return; }
    /* gains and losses are gathered under the turn, person by person (TurnStats) */
    if (p.type === "popup") out.push(<Popup key={`u${i}`} part={p} />);
    else if (p.type === "bar") out.push(<Bar key={`b${i}`} part={p} />);
  });
  return out.length ? <div className="nv-story space-y-2">{out}</div> : null;
}

/* What the newest reply waits on, above the message box: its choices,
   game, quick-time event, shop and next actions, each on the chat's bubble
   colour, all in one column that never grows past about half the screen
   (the story above stays in view). The head folds it away to read, without
   stopping a game. `open`: play.js openPlays. */
export function PlayDock({ open, actions, busy, pick = null }) {
  const [folded, setFolded] = useState(false);
  if (!open?.parts.length) return null;
  const first = open.parts.find((p) => p.type !== "shop") || open.parts[0];
  const label = first.type === "game" ? first.title || "Your move" : first.type === "choice" ? first.title || "Your choice" : first.type === "shop" ? first.name || "Shop" : "Your move";
  return (
    <section className="nv-play-dock mb-2" aria-label="Your move" data-testid="play-dock" data-noswipe>
      <button type="button" onClick={() => setFolded((f) => !f)} aria-expanded={!folded}
        className="nv-label inline-flex items-center gap-1.5 min-h-[44px] -my-2 px-1 text-[var(--nv-muted)]" data-testid="play-dock-fold">
        {/* open, the card says what it is; folded, this does */}
        <span className="truncate max-w-[16rem]">{folded ? label : "Hide"}</span>
        <ChevronDown size={12} className="nv-chevron" data-open={folded ? "0" : "1"} aria-hidden />
      </button>
      {/* folded by hiding, not unmounting: a game keeps its place */}
      <div hidden={folded} className="-mx-2 px-2 py-2 -my-1 max-h-[min(60dvh,560px)] overflow-y-auto overscroll-contain space-y-2 [&_.nv-play]:max-w-none [&_.nv-play]:my-0">
        {open.parts.map((p) => <PlayPart key={p.key} m={open.m} part={p} actions={actions} live={!busy} streaming={busy} pending={pick && pick.mid === open.m.id && pick.key === p.key ? pick.text : null} />)}
      </div>
    </section>
  );
}

/* One card a player acts on (a choice, a game, a quick-time event, a shop,
   next actions), in the play area (PlayDock). */
export function PlayPart({ m, part: p, actions, live = false, streaming = false, pending = null }) {
  const played = m.played?.[p.key];
  const can = live && !streaming;
  if (p.type === "game") return <GameCard part={p} spec={m.games?.[p.key]} played={played} live={can} cast={actions?.gameCast?.() || []} you={actions?.you?.() || ""} stats={actions?.gameStats?.()} onDesign={(again) => actions?.designGame?.(m, p.key, again)} onDone={(won, result) => actions?.playGame?.(m, p.key, won, p, result)} onStory={() => actions?.playStory?.(m, p.key, p)} />;
  if (p.type === "choice") return <ChoiceCard part={p} played={played} live={can} pending={pending} onPick={(o, now) => (now ? actions?.playPick?.(m, p.key, o, p, true) : actions?.playPick?.(m, p.key, o, p))} />;
  if (p.type === "qte") return <QteCard part={p} played={played} live={can} onDone={(won) => actions?.playQte?.(m, p.key, won, p)} />;
  if (p.type === "shop") return <ShopCard part={p} busy={streaming} onBuy={(item) => actions?.playBuy?.(m, p, item)} />;
  if (p.type === "actions") return <ActionsCard part={p} played={played} live={can} pending={pending} onPick={(text) => actions?.playPick?.(m, p.key, { text }, p)} />;
  return null;
}

function PhoneTag({ tag, onOpen }) {
  const head = tag.kind === "post" ? `${tag.from || "Someone"} posted` : tag.kind === "notify" ? (tag.from || "Notification") : `${tag.from || "Text"}${tag.to ? ` → ${tag.to}` : ""}`;
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className={`${card} text-left`} style={cardStyle} data-testid="phone-tag" data-kind={tag.kind}>
      <Head icon={Smartphone}>{head}</Head>
      <span className="mt-1 block text-[14px] leading-snug whitespace-pre-wrap break-words text-[var(--nv-ink)]">{tag.text}</span>
    </button>
  );
}

/* A decision: the options as buttons; the one taken stays marked, with
   "… will remember that." under it. Timed: when the bar runs out the
   default option (or silence) is taken. Choices on older messages show
   what was chosen, or that the moment passed. */
/* what a timed choice records when nobody chose */
export const SILENT = "(silence)";
function ChoiceCard({ part, played, live, pending = null, onPick }) {
  const open = live && played == null;
  const { left, frac } = useCountdown(part.timer || 0, open && !!part.timer, () => onPick(part.options.find((o) => o.fallback) || { text: SILENT, silent: true }, true));
  const taken = played ? part.options.find((o) => o.text === played) : null;
  return (
    <section className={card} style={cardStyle} aria-label="Choice" data-testid="play-choice">
      <Head icon={part.timer ? Timer : Signpost}>{part.title || "Your choice"}{open && part.timer ? ` · ${Math.ceil(left)}s` : ""}</Head>
      <div className="mt-2 space-y-1.5" role="group">
        {part.options.map((o) => {
          const mine = played === o.text || (played == null && pending === o.text);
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
              data-await={open ? "" : undefined}
              style={{ "--i": part.options.indexOf(o) }}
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

/* What a turn moved, person by person, under the reply (play.js playState
   turns): each name, then every change and where it stands now. A stat that
   hit 100 or 0 stands out, and springs in on the newest turn. A tap on a
   name opens their numbers. Its own bubble, the chat's colour, with no
   speaker; everyone flows in one wrapping row (a picture stands for the
   name on a phone), so a turn takes a line or two. */
export function TurnStats({ turn, actions, fresh = false, end = false }) {
  return (
    <ul className={`nv-turn-stats mt-2 flex max-w-full flex-col gap-y-1.5 rounded-2xl border px-2.5 py-1.5 ${end ? "self-end" : "self-start"}`} style={cardStyle} aria-label="Stats this turn" data-testid="turn-stats">
      {turn.map((p) => {
        const open = actions?.openStats?.(p.you ? "" : p.who);
        const src = actions?.picOf?.(p.who);
        /* no picture of theirs yet: the empty circle picks one, as in Nova Scope */
        const pick = !src && !p.you ? actions?.castPic?.(p.who) : null;
        const pic = <Pic src={src} name={p.who} size="w-5 h-5" />;
        const name = <>{pick ? null : pic}<span className={`truncate ${src ? "max-sm:sr-only" : ""}`}>{p.who}</span></>;
        const who = "inline-flex items-center gap-1.5 min-w-0 max-w-[9rem] text-xs font-medium";
        return (
          <li key={p.who} className="flex flex-wrap items-center gap-1 min-w-0" data-who={p.who}>
            {pick && (
              <button type="button" onClick={(e) => { e.stopPropagation(); pick(); }} aria-label={`Add a picture for ${p.who}`} className="relative shrink-0 rounded-full after:absolute after:-inset-2.5 after:content-['']">{pic}</button>
            )}
            {open ? (
              <button type="button" onClick={(e) => { e.stopPropagation(); open(); }} aria-label={`${p.who}: stats`} className={`relative ${who} after:absolute after:-inset-y-2.5 after:-inset-x-1 after:content-['']`}>{name}</button>
            ) : (
              <span className={who}>{name}</span>
            )}
            {p.changes.map((c) => <Change key={c.thing} c={c} fresh={fresh} />)}
          </li>
        );
      })}
    </ul>
  );
}

/* a gain reads green, a loss red; readable on dark and light */
const GAIN = "#3fb26b";
const LOSS = "#e5584f";

function Change({ c, fresh }) {
  const ref = useRef(null);
  const limit = c.peak || c.bottom;
  useEffect(() => { if (limit && fresh) pop(ref.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /* "Rope", not "1 Rope"; a stat always shows its amount */
  const shown = c.stat || Math.abs(c.n) !== 1 || /^\d/.test(c.thing);
  return (
    <span
      ref={ref}
      className="nv-play-pill inline-flex items-center gap-1 px-1.5 h-6 rounded-full border text-xs tabular-nums whitespace-nowrap"
      style={limit ? { background: "var(--nv-ink)", color: "var(--nv-bg)", borderColor: "var(--nv-ink)" } : { color: c.n > 0 ? GAIN : LOSS, borderColor: `color-mix(in srgb, ${c.n > 0 ? GAIN : LOSS} 40%, transparent)` }}
      data-testid="play-effect"
      data-kind={c.n > 0 ? "gain" : "lose"}
      data-limit={limit ? (c.peak ? "peak" : "bottom") : undefined}
    >
      {limit ? <Zap size={11} aria-hidden /> : c.n > 0 ? <Plus size={11} aria-hidden /> : <Minus size={11} aria-hidden />}
      {limit ? `${c.thing} ${c.now}` : `${shown ? `${Math.abs(c.n)} ` : ""}${c.thing}`}
      {c.stat && !limit && <span className="text-[var(--nv-faint)]">→ {c.now}</span>}
      {limit && <span className="sr-only">{c.peak ? ", at its peak" : ", at zero"}</span>}
    </span>
  );
}

/* a notable moment, set apart */
function Popup({ part }) {
  return (
    <aside className={card} style={cardStyle} data-testid="play-popup">
      <Head icon={Flag}>{part.title || "Moment"}</Head>
      <p className="mt-1 text-[14px] leading-snug">{part.text}</p>
    </aside>
  );
}

/* a gauge the scene tracks (a fuse, a ritual, trust): the model moves it reply by reply */
function Bar({ part }) {
  const frac = Math.max(0, Math.min(1, part.value / part.max));
  return (
    <div className={card} style={cardStyle} role="meter" aria-label={part.label} aria-valuenow={part.value} aria-valuemin={0} aria-valuemax={part.max} data-testid="play-bar">
      <p className="flex items-center justify-between gap-2">
        <Head icon={Gauge}>{part.label}</Head>
        <span className="text-xs tabular-nums text-[var(--nv-muted)]">{part.value} / {part.max}</span>
      </p>
      <span aria-hidden className="mt-2 block h-2 rounded-full overflow-hidden" style={{ background: "var(--nv-line)" }}>
        <span className="block h-full origin-left" style={{ background: "currentColor", transform: `scaleX(${frac})` }} />
      </span>
    </div>
  );
}

/* what the persona could do next: chips that send it as their turn */
function ActionsCard({ part, played, live, pending = null, onPick }) {
  const open = live && played == null;
  return (
    <div className="my-2 flex flex-wrap gap-1.5" role="group" aria-label="What you could do" data-testid="play-actions">
      {part.list.map((a, i) => (
        <Button key={a} type="button" data-await={open ? "" : undefined} style={{ "--i": i }} size="sm" variant="secondary" selected={played === a || (played == null && pending === a)} disabled={!open} onClick={(e) => { e.stopPropagation(); onPick(a); }} className={`!h-auto min-h-9 py-1.5 whitespace-normal text-left ${played && played !== a ? "opacity-50" : ""}`}>
          <RP text={a} />
        </Button>
      ))}
    </div>
  );
}
