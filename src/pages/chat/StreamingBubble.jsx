import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { StoryText } from "./StoryText.jsx";
import { Voice } from "./bubbles.jsx";
import { DotSign } from "../../components/DotSign.jsx";
import { voiceSegments } from "../../lib/storyVoice.js";
import { useStream } from "./streamStore.js";

/* the words carry a slow light across them */
const SHIMMER = {
  backgroundImage: "linear-gradient(90deg, var(--nv-muted) 35%, var(--nv-ink) 50%, var(--nv-muted) 65%)",
  backgroundSize: "200% 100%", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent",
};

const num = (n) => Math.round(n).toLocaleString();
const rate = (n) => (n >= 10 ? Math.round(n) : n.toFixed(1));

/* What the model is doing, in words: reading the prompt (with the server's
   count and how long it should take), thinking, writing, each with its
   tokens and speed. A local server reports its own numbers (`stats`);
   for an API the speed is worked out from the text as it arrives, marked ~. */
export function stageLine(stats, { text = "", since = 0, now = Date.now(), thinking = false } = {}) {
  if (stats?.stage === "prompt") {
    const secs = Math.max(0, (now - stats.at) / 1000);
    const eta = stats.ppSpeed > 0 ? stats.promptTokens / stats.ppSpeed : 0;
    return [`Reading prompt`, `${stats.estimated ? "~" : ""}${num(stats.promptTokens)} tokens`, `${Math.floor(secs)} s${eta >= 1 ? ` of ~${Math.ceil(eta)}` : ""}`].join(" · ");
  }
  if (stats && (stats.stage === "thinking" || stats.stage === "writing" || stats.stage === "done")) {
    const writing = stats.stage !== "thinking";
    const n = writing ? stats.tokens : stats.thinkTokens;
    return [writing ? (stats.stage === "done" ? "Done" : "Writing") : "Thinking", `${num(n)} tokens`, stats.tps > 0 ? `${rate(stats.tps)} tok/s` : ""].filter(Boolean).join(" · ");
  }
  if (text && since) {
    const est = text.length / 3.6;
    const secs = (now - since) / 1000;
    return ["Writing", `~${num(est)} tokens`, secs > 0.5 ? `~${rate(est / secs)} tok/s` : ""].filter(Boolean).join(" · ");
  }
  return thinking ? "Thinking" : "";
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
  const stats = useStream(store, showActivity ? "stats" : null);
  /* when the first words came, for an API's estimated speed */
  const since = useRef(0);
  if (!streamText) since.current = 0;
  else if (!since.current) since.current = Date.now();
  useTicking(showActivity && stats?.stage === "prompt" && !streamText);
  const stage = showActivity ? stageLine(stats, { text: streamText, since: since.current, thinking: isThinking }) : "";
  /* the words beside the animation; off leaves the animation alone */
  const label = showActivity ? (stats && stage) || status.replace(/…$/, "") || stage || "Sending" : "";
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

  const segs = voiced && streamText ? voiceSegments(streamText) : null;
  if (segs && (segs.length > 1 || segs[0]?.name)) {
    return (
      <div className="nv-bubble"><div className="nv-bubble-box"><div className="nv-voices">
        {segs.map((seg, i) => {
          if (seg.card) return <div key={i} className="nv-voice" data-wide="1"><div className="nv-voice-pic" /><div className="nv-voice-body nv-voice-card">{text(seg.text)}</div></div>;
          const before = segs.slice(0, i).reverse().find((x) => !x.card)?.name;
          return (
            <Voice key={i} src={seg.name ? actions?.picOf?.(seg.name) : null} name={seg.name} head={!!seg.name && before !== seg.name}>
              <div className={bubbleCls} style={bubbleStyle}>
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
            /* Two waiting states, told apart by how they move rather than by
               any text: the writing sign while the request is still in the air, the
               thinking one once the model has started.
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
                  <DotSign kind="think" size={18} />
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
                <DotSign kind="write" size={18} />
                {label && <span key={label.split(" · ")[0]} className="nv-fade nv-shimmer tabular-nums" style={SHIMMER} role="status">{label}</span>}
              </span>
            )
          )}
          {streamText && caret}
          {streamText && stage && (
            <span className="nv-meta block mt-1.5 tabular-nums" role="status">{stage}</span>
          )}
        </div>
      </Voice>
    </div></div>
  );
}
