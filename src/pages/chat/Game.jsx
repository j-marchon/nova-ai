import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Dices, Gamepad2, Minus, RotateCcw, X } from "lucide-react";
import { Button } from "../../components/ui.jsx";
import { pop } from "../../components/motion/runtime.js";

/* ---------- games ----------

   A <game> tag (play.js readGame) is an attempt, shown in the play area
   above the message box (StoryText.jsx PlayDock), never over the story.
   The player plays it, rolls for it or lets the story decide. To play,
   the game designer's spec (replyJob designGame, kept on the message as
   m.games[key]) runs on the engines in public/game.html, in a sandboxed
   frame (KitGame). How it went shows in the chat as the persona's turn
   (MessageRow.jsx Outcome). */

/* the frame every card shares (StoryText.jsx too): the chat's bubble, apart from any speaker */
export const card = "nv-play my-2 block w-full max-w-[360px] rounded-[18px] px-3.5 py-3 border";
export const cardStyle = { background: "var(--nv-chat-bubble, var(--nv-bubble-ai))", borderColor: "var(--nv-chat-bubble-edge, transparent)", color: "var(--nv-chat-bubble-fg, var(--nv-ink))" };
export const Head = ({ icon: Icon, children }) => (
  <span className="nv-label flex items-center gap-1.5 text-[var(--nv-muted)]"><Icon size={11} aria-hidden />{children}</span>
);
/* how a game or an attempt went: the one place colour means something */
export const WON = "oklch(.7 .17 150)";
export const LOST = "oklch(.62 .21 25)";

/* A timer that runs while `on`: { left (s), frac (1 → 0) }, calling `onEnd` once at zero. */
export function useCountdown(seconds, on, onEnd) {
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

/* the draining bar of anything timed (transform only) */
export const Drain = ({ frac }) => (
  <span aria-hidden className="mt-2 block h-1 rounded-full overflow-hidden" style={{ background: "var(--nv-line)" }}>
    <span className="block h-full origin-left" style={{ background: "var(--nv-ink)", transform: `scaleX(${frac})`, transition: "transform .1s linear" }} />
  </span>
);

/* The attempt waiting on the newest reply: play it (the designer's game,
   asked for as soon as the card shows), roll for it, or let the story
   decide. `spec`: m.games[key] once designed; `onDesign(again)` asks for
   it; `onDone(won, result)`: a game or a roll ended; `onStory()`: left to
   the story. `cast`: [{ name, src }] whose pictures the game may show;
   `you`: the persona's name; `stats`: everyone's numbers (play.js gameStats). */
export function GameCard({ part, spec, played, live, cast, you, stats, onDesign, onDone, onStory }) {
  const [playing, setPlaying] = useState(false);
  const open = live && played == null;
  useEffect(() => { if (open && !spec) onDesign?.(false); }, [open, !!spec]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  const choice = "!h-auto min-h-11 py-2 whitespace-normal";
  return (
    <section className={card} style={cardStyle} aria-label={part.title || "Game"} data-testid="play-game">
      <Head icon={Gamepad2}>{part.title || "Your move"}</Head>
      {part.stakes && !playing && <p className="mt-1 text-[14px] leading-snug">{part.stakes}</p>}
      <div className="mt-2" onClick={(e) => e.stopPropagation()}>
        {playing && spec ? <KitGame title={part.title} spec={spec} cast={cast} you={you} stats={stats} onDone={onDone} /> : (
          <div className="space-y-2">
            <Button type="button" variant="primary" size="lg" icon={Gamepad2} className="w-full" disabled={!spec} onClick={() => setPlaying(true)} data-testid="play-game-start">
              {spec ? "Play it" : <span className="nv-breathe" role="status">Building the game…</span>}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" icon={Dices} className={choice} onClick={() => onDone(Math.random() < 0.5, { said: "left it to chance" })} data-testid="play-roll-for-it">Roll for it</Button>
              <Button type="button" icon={BookOpen} className={choice} onClick={onStory} data-testid="play-story">Let the story decide</Button>
            </div>
            {spec?.fallback && (
              <p className="flex items-center gap-2 text-xs text-[var(--nv-muted)]">
                Plain version
                <button type="button" onClick={() => onDesign?.(true)} className="min-h-[32px] inline-flex items-center gap-1 font-medium hover:text-[var(--nv-ink)]" data-testid="play-redesign"><RotateCcw size={12} aria-hidden />Build again</button>
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* The stage: about 360×340 on a phone, never more than half the screen, so
   the story stays readable above it. */
const STAGE = "h-[min(46dvh,400px)] min-h-[240px]";

/* A picture as a small Blob the sandboxed game can show (its own origin
   cannot load the chat's blob: URLs). Null when there is none. */
async function picBlob(src) {
  if (!src || typeof Image === "undefined") return null;
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const k = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, "image/webp", 0.86));
  } catch { return null; }
}

/* A designed game (its spec, play.js readSpec) run in public/game.html: a
   sandboxed frame with no network, no storage and nothing of the app,
   talking only by messages (ready → start with the spec and the people →
   end or error). A game that breaks is left to a roll. The result
   ({ said, ending, changes, notes }; won true, false or null for neither)
   shows on the stage a moment, then goes as the persona's turn. */
export function KitGame({ title = "", spec, cast = [], you = "", stats = null, onDone }) {
  const frame = useRef(null);
  const [broken, setBroken] = useState(false);
  const [end, setEnd] = useState(null);
  const latest = useRef({ cast, you, stats, onDone });
  latest.current = { cast, you, stats, onDone };
  const pending = useRef(null);
  const finish = (won, r = {}) => {
    if (pending.current || end) return;
    const result = { said: r.said ? [r.said] : [], ending: r.ending || "", changes: r.changes || [], notes: r.notes || [] };
    const run = () => { pending.current = null; latest.current.onDone(won, result); };
    setEnd({ won, ...result });
    /* longer when there is more to read; a tap on it goes at once */
    const ms = result.ending || result.changes.length || result.notes.length ? 2400 : 900;
    pending.current = { run, id: setTimeout(run, ms) };
  };
  const skip = () => { if (pending.current) { clearTimeout(pending.current.id); pending.current.run(); } };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => { if (pending.current) { clearTimeout(pending.current.id); pending.current.run(); } }, []);
  useEffect(() => {
    const on = (e) => {
      const f = frame.current;
      const d = e.data;
      if (!f || e.source !== f.contentWindow || !d || d.nova !== 1) return;
      if (d.type === "ready") {
        const { cast: people, you: me, stats: nums } = latest.current;
        /* the game follows Look → motion (Full / Calm / Off) */
        const motion = document.querySelector("[data-motion]")?.getAttribute("data-motion") || "full";
        void Promise.all(people.map(async (p) => ({ name: p.name, pic: await picBlob(p.src) })))
          .then((pics) => f.contentWindow?.postMessage({ nova: 1, type: "start", spec, you: me, cast: pics, motion, stats: nums || undefined }, "*"));
      } else if (d.type === "end") {
        /* what the frame says is checked here: a custom stage is the model's code */
        const text = (x, n) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, n) : "");
        finishRef.current(d.won === true ? true : d.won === false ? false : null, {
          said: text(d.said, 200),
          ending: text(d.ending, 80),
          changes: (Array.isArray(d.changes) ? d.changes : []).slice(0, 16).map((c) => ({ thing: text(c?.thing, 40), n: Math.round(Number(c?.n)), who: text(c?.who, 60) })).filter((c) => c.thing && Number.isFinite(c.n) && c.n && Math.abs(c.n) <= 1e6),
          notes: (Array.isArray(d.notes) ? d.notes : []).slice(0, 8).map((x) => text(x, 160)).filter(Boolean),
        });
      }
      else if (d.type === "error") setBroken(true);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [spec]);
  const roll = () => finish(Math.random() < 0.5, { said: "left it to chance" });
  return (
    <div className="space-y-2">
      <div className={`relative ${STAGE} rounded-[14px] overflow-hidden`}>
        <iframe ref={frame} src="/game.html" sandbox="allow-scripts" title={title || spec?.title || "Game"} className="absolute inset-0 w-full h-full border-0" data-testid="play-kit" />
        {end && <Result end={end} onSkip={skip} />}
      </div>
      {broken ? (
        <>
          {broken && <p className="text-xs text-[var(--nv-muted)]" role="status">Something in this game broke.</p>}
          <Button type="button" variant="primary" size="lg" icon={Dices} className="w-full" disabled={!!end} onClick={roll} data-testid="play-roll-for-it">Roll for it</Button>
        </>
      ) : (
        <button type="button" onClick={roll} disabled={!!end} className="min-h-[44px] -my-2 text-xs text-[var(--nv-faint)] hover:text-[var(--nv-ink)]" data-testid="play-skip">Skip: roll for it</button>
      )}
    </div>
  );
}

/* won, lost or neither (MIXED), for the stamp and the chat's result card */
export const MIXED = "oklch(.74 .14 80)";
export const resultOf = (won) => (won === true ? { color: WON, Icon: Check, label: "Made it" } : won === false ? { color: LOST, Icon: X, label: "Failed" } : { color: MIXED, Icon: Minus, label: "Mixed" });
/* "+20 Gold", "Mira −5 Trust" */
export const changeText = (c) => `${c.who ? `${c.who} ` : ""}${c.n > 0 ? "+" : "−"}${Math.abs(c.n)} ${c.thing}`;

/* the result over the stage: the mark, the ending, what changed */
function Result({ end, onSkip }) {
  const ref = useRef(null);
  useEffect(() => { pop(ref.current); }, []);
  const { color, Icon, label } = resultOf(end.won);
  return (
    <button type="button" onClick={onSkip} className="absolute inset-0 grid place-items-center content-center gap-2 px-4 text-center text-white" style={{ background: "rgb(0 0 0 / .55)" }} data-testid="play-stamp" data-won={end.won === true ? "1" : end.won === false ? "0" : "mixed"} aria-label={`${label}${end.ending ? `: ${end.ending}` : ""}. Continue`}>
      <span ref={ref} className="w-16 h-16 rounded-full grid place-items-center" style={{ background: color }}>
        <Icon size={32} strokeWidth={3} aria-hidden />
      </span>
      {end.ending && <span className="text-lg font-semibold leading-tight">{end.ending}</span>}
      {end.said?.[0] && <span className="text-sm leading-snug opacity-90 max-w-[34ch]">{end.said[0]}</span>}
      {end.changes?.length > 0 && (
        <span className="flex flex-wrap justify-center gap-1.5">
          {end.changes.map((c, i) => <span key={i} className="text-xs font-semibold rounded-full px-2 py-0.5" style={{ background: c.n > 0 ? WON : LOST }}>{changeText(c)}</span>)}
        </span>
      )}
    </button>
  );
}
