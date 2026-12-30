import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { StoryText } from "./StoryText.jsx";
import { Voice } from "./bubbles.jsx";
import { PhaseSign } from "../../components/PhaseSign.jsx";
import { voiceSegments } from "../../lib/storyVoice.js";
import { useStream } from "./streamStore.js";

/* the words carry a slow light across them */
const SHIMMER = {
  backgroundImage: "linear-gradient(90deg, var(--nv-muted) 35%, var(--nv-ink) 50%, var(--nv-muted) 65%)",
  backgroundSize: "200% 100%", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent",
};

const num = (n) => Math.round(n).toLocaleString();
const rate = (n) => (n >= 10 ? num(n) : n.toFixed(1));

/* How long the reading should take and how far it has got (0 to 1). The
   server's own count is carried on at its speed between two reports; a guess
   from the time leads it a little, and stands alone where no count comes. It
   slows as it nears the end, so the bar never stops and never starts at zero.
   shortcut: a speed nobody has measured is taken as 250 tok/s on your own
   machine and 3 s in all elsewhere, until the first reply has taught it. */
export function readingOf(stats, now = Date.now()) {
  const secs = Math.max(0, (now - stats.at) / 1000);
  const unread = stats.readTokens ?? stats.promptTokens;
  const eta = stats.ppSpeed > 0 ? unread / stats.ppSpeed : 0;
  const wait = eta || (stats.approx ? 3 : unread / 250);
  const guess = 1 - Math.exp(-1.8 * (secs + .3) / wait);
  const read = stats.readDone > 0 && unread > 0 ? (stats.readDone + (stats.ppSpeed || 0) * Math.min(3, Math.max(0, now - (stats.readAt ?? now)) / 1000)) / unread : null;
  return { secs, unread, eta, part: wait < 1 ? null : Math.min(.97, read == null ? guess : Math.max(read, Math.min(guess, read + .12))) };
}

/* The reply's stage in words, the same for every provider: sending (no
   numbers yet), reading the prompt (what the server has not kept from the
   last turn, its speed and how long it should take), thinking, writing,
   each with tokens and speed. A number worked out here is marked ~. */
export function stageLine(stats, { now = Date.now() } = {}) {
  if (!stats || stats.stage === "sending") return "Sending";
  if (stats.stage === "reading") {
    const about = stats.estimated ? "~" : "";
    const { secs, unread, eta } = readingOf(stats, now);
    const size = stats.readDone > 0 ? `${num(stats.readDone)} of ${num(unread)} tokens`
      : unread >= stats.promptTokens * .95 ? `${about}${num(stats.promptTokens)} tokens`
      : unread < 20 ? `${about}${num(stats.promptTokens)} tokens cached` : `~${num(unread)} new tokens`;
    return ["Reading prompt", size, stats.ppSpeed > 0 ? `${stats.guessed ? "~" : ""}${rate(stats.ppSpeed)} tok/s` : "", `${Math.floor(secs)} s${eta >= 1 && secs < eta ? ` of ~${Math.ceil(eta)}` : ""}`].filter(Boolean).join(" · ");
  }
  const writing = stats.stage !== "thinking";
  const about = stats.approx ? "~" : "";
  return [writing ? (stats.stage === "done" ? "Done" : "Writing") : "Thinking", `${about}${num(writing ? stats.tokens : stats.thinkTokens)} tokens`, stats.tps > 0 ? `${about}${rate(stats.tps)} tok/s` : ""].filter(Boolean).join(" · ");
}

/* the reading-the-prompt line counts its seconds up while it waits */
function useTicking(on) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

/* ---------- the reply arriving ----------

   The only part of the chat that re-renders while a reply streams: it reads
   the text straight from the stream store. In a scene (`voiced`) each
   voice gets its own bubble as it arrives, as the saved reply will
   (MessageRow.jsx), and game and phone cards show once each tag is
   complete (StoryText). */
export function StreamingBubble({
  store, look, streamSpeaker, title, isUni, universe, character, voiced = false,
  isThinking, thinkOpen, onToggleThink, actions, showActivity = true,
}) {
  const streamText = useStream(store, "text");
  const thinkText = useStream(store, "think") || "";
  /* what Nova Bridge says the request waits on ("Waiting for a free Gemini slot") */
  const status = useStream(store, "status") || "";
  const stats = useStream(store, "stats");
  /* sending, reading, thinking or writing: whichever the provider has got to */
  const phase = streamText ? "writing" : isThinking || stats?.stage === "thinking" ? "thinking" : stats?.stage === "reading" ? "reading" : "sending";
  useTicking(showActivity && phase === "reading");
  /* a model that thinks without sending thoughts is only known to be thinking */
  const stage = !showActivity || (stats && phase === "thinking" && stats.stage !== "thinking") ? "" : stageLine(stats);
  const waitingOn = status === "Thinking" ? "" : status.replace(/…$/, "");
  /* the words beside the animation; off leaves the animation alone */
  const label = !showActivity ? "" : phase === "thinking" ? stage || "Thinking" : waitingOn || stage;
  /* a speed that turns out lower never pulls the bar back */
  const furthest = useRef(0);
  const reached = showActivity && phase === "reading" ? readingOf(stats).part : null;
  const part = reached == null ? null : (furthest.current = Math.max(furthest.current, reached));
  /* the thinking stays one tap away once the reply has started */
  const thought = thinkText.trim();
  const bubbleStyle = { background: look.aiBubbleBg, color: look.aiBubbleFg };

  /* the bubble is headed by whoever leads the reply, else the chat's own:
     the saved row's head (MessageRow.jsx), so nothing jumps when it lands.
     In a scene, text nobody speaks has none there, so none here either */
  const src = streamSpeaker ? streamSpeaker.avatar : isUni ? universe?.avatar : character?.avatar;
  const name = streamSpeaker?.name || title || "?";
  const bubbleCls = "nv-msg-stream whitespace-pre-wrap";
  const caret = <span className="inline-block w-0.5 h-4 ml-0.5 align-text-bottom nv-caret" style={{ background: "var(--acc)" }} />;
  const text = (content) => <StoryText m={{ id: "stream", role: "assistant", content }} look={look} actions={actions} streaming />;

  /* at the top, where the reader is while the text grows down */
  const speed = streamText && stage && <span className="nv-meta flex items-center gap-1.5 mb-1.5 tabular-nums" role="status"><PhaseSign phase="writing" size={14} />{stage}</span>;

  const segs = voiced && streamText ? voiceSegments(streamText) : null;
  if (segs && (segs.length > 1 || segs[0]?.name)) {
    const firstText = segs.findIndex((x) => !x.card);
    return (
      <div className="nv-bubble"><div className="nv-bubble-box"><div className="nv-voices">
        {segs.map((seg, i) => {
          if (seg.card) return <div key={i} className="nv-voice" data-wide="1"><div className="nv-voice-pic" /><div className="nv-voice-body nv-voice-card">{text(seg.text)}</div></div>;
          const before = segs.slice(0, i).reverse().find((x) => !x.card)?.name;
          return (
            <Voice key={i} src={seg.name ? actions?.picOf?.(seg.name) : null} name={seg.name} head={!!seg.name && before !== seg.name}>
              <div className={bubbleCls} style={bubbleStyle}>
                {i === firstText && speed}
                {text(seg.text)}
                {i === segs.length - 1 && caret}
              </div>
            </Voice>
          );
        })}
      </div></div></div>
    );
  }

  return (
    <div className="nv-bubble"><div className="nv-bubble-box">
      <Voice src={src} name={name} head={!voiced || !!streamSpeaker}>
        <div className={bubbleCls} style={bubbleStyle}>
          {speed}
          {streamText && thought && (
            <span className="block mb-1.5">
              <button type="button" onClick={onToggleThink} aria-expanded={thinkOpen} className="nv-thought">
                Thought
                <ChevronDown size={12} className="nv-chevron" data-open={thinkOpen ? "1" : "0"} />
              </button>
              {thinkOpen && (
                <span className="nv-fade block mt-1 max-h-60 overflow-y-auto text-xs italic text-[var(--nv-muted)] border-l-2 border-[var(--nv-line-strong)] pl-2.5">{thought}</span>
              )}
            </span>
          )}
          {streamText ? <div className="nv-fade">{text(streamText)}</div> : (
            /* Each stage is told apart by its own drawing and movement, words
               or no words.
               The arrow opens the thinking itself, greyed and small so it
               never reads as the reply. Closed, nothing of it is shown. */
            isThinking ? (
              <span className="block">
                <button
                  type="button"
                  onClick={onToggleThink}
                  aria-expanded={thinkOpen}
                  aria-label={thinkOpen ? "Hide thinking" : "Show thinking"}
                  className="nv-waiting"
                >
                  <PhaseSign phase="thinking" />
                  {label && <span className="nv-shimmer" style={SHIMMER}>{label}</span>}
                  <ChevronDown size={12} className="text-[var(--nv-faint)] nv-chevron" data-open={thinkOpen ? "1" : "0"} />
                </button>
                {thinkOpen && (
                  <span className="nv-fade block mt-1.5 max-h-60 overflow-y-auto text-xs italic text-[var(--nv-muted)] border-l-2 border-[var(--nv-line-strong)] pl-2.5">
                    {thinkText.trim() || "Nothing to show: this model thinks without sharing its thoughts."}
                  </span>
                )}
              </span>
            ) : (
              <span className="nv-waiting">
                <PhaseSign key={phase} phase={phase} className="nv-fade" />
                <span>
                  {label && <span key={label.split(" · ")[0]} className="nv-fade nv-shimmer tabular-nums" style={SHIMMER} role="status">{label}</span>}
                  {part != null && <span className="nv-readbar" aria-hidden="true"><i style={{ transform: `scaleX(${part})` }} /></span>}
                </span>
              </span>
            )
          )}
          {streamText && caret}
        </div>
      </Voice>
    </div></div>
  );
}
