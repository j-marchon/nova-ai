import { ChevronDown, Globe } from "lucide-react";
import { StoryText } from "./StoryText.jsx";
import { Pic } from "../../components/ui.jsx";
import { SpeakerName, VoiceHead } from "./bubbles.jsx";
import { voiceSegments } from "../../lib/storyVoice.js";
import { useStream } from "./streamStore.js";

/* the dots glow in the accent; the words carry a slow light across them */
const DOT_GLOW = { background: "var(--acc)", boxShadow: "0 0 8px 1px color-mix(in srgb, var(--acc) 55%, transparent)" };
const SHIMMER = {
  backgroundImage: "linear-gradient(90deg, var(--nv-muted) 35%, var(--nv-ink) 50%, var(--nv-muted) 65%)",
  backgroundSize: "200% 100%", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent",
};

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
  const thinkText = useStream(store, thinkOpen ? "think" : null) || "";
  /* what Nova Bridge says the request waits on ("Waiting for a free Gemini slot") */
  const status = useStream(store, "status") || "";
  /* the words beside the animation; off leaves the animation alone */
  const label = showActivity ? status.replace(/…$/, "") || (isThinking ? "Thinking" : "Sending") : "";
  const nameStyle = { background: "transparent", color: "var(--nv-ink)" };
  const bubbleStyle = { background: look.aiBubbleBg, color: look.aiBubbleFg, border: `1px solid ${look.bubbleBorder}` };

  /* the bubble is headed by whoever leads the reply, else the chat's own */
  const globe = !streamSpeaker && isUni && !universe?.avatar;
  const src = streamSpeaker ? streamSpeaker.avatar : isUni ? universe?.avatar : character?.avatar;
  const name = streamSpeaker?.name || title || "?";
  const head = (
    <div className="flex items-center gap-2 mb-1 px-0.5">
      {globe ? (
        <div className="w-6 h-6 rounded-full bg-zinc-800 flex items-center justify-center shrink-0">
          <Globe size={11} className="text-zinc-500" />
        </div>
      ) : (
        <Pic src={src} name={name} size="w-6 h-6" />
      )}
      <SpeakerName bare={!globe && !src} style={nameStyle}>
        {name}
      </SpeakerName>
    </div>
  );
  const bubbleCls = "nv-bubble-box nv-msg-stream max-w-full min-w-0 px-3.5 py-2.5 rounded-2xl rounded-tl-sm text-sm leading-relaxed whitespace-pre-wrap";
  const caret = <span className="inline-block w-0.5 h-4 ml-0.5 align-text-bottom nv-caret" style={{ background: "var(--acc)" }} />;
  const text = (content) => <StoryText m={{ id: "stream", role: "assistant", content }} look={look} actions={actions} streaming />;

  const segs = voiced && streamText ? voiceSegments(streamText) : null;
  if (segs && (segs.length > 1 || segs[0]?.name)) {
    return (
      <div className="nv-bubble flex flex-col items-start w-full space-y-3">
        {segs.map((seg, i) => seg.card ? (
          <div key={i} className="w-full min-w-0">{text(seg.text)}</div>
        ) : (
          <div key={i} className="nv-voice w-full flex flex-col items-start min-w-0">
            {seg.name ? <VoiceHead src={actions?.picOf?.(seg.name)} name={seg.name} /> : head}
            <div className={bubbleCls} style={bubbleStyle}>
              {text(seg.text)}
              {i === segs.length - 1 && caret}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
      <div className="nv-bubble flex flex-col items-start">
        {head}
        <div className={bubbleCls} style={bubbleStyle}>
          {streamText ? <div className="nv-fade">{text(streamText)}</div> : (
            /* Two waiting states, told apart by how they move rather than by
               any text: plain dots while the request is still in the air, a
               slower travelling lift once the model has started thinking.
               The arrow opens the thinking itself, greyed and small so it
               never reads as the reply. Closed, nothing of it is shown. */
            isThinking ? (
              <span className="block">
                <button
                  type="button"
                  onClick={onToggleThink}
                  aria-expanded={thinkOpen}
                  aria-label={thinkOpen ? "Hide thinking" : "Show thinking"}
                  className="inline-flex gap-1.5 items-center py-1"
                >
                  <span className="inline-flex gap-1 items-center nv-think">
                    {[0, 1, 2].map((n) => <span key={n} className="w-1.5 h-1.5 rounded-full" style={DOT_GLOW} />)}
                  </span>
                  {label && <span className="text-[11px] nv-shimmer" style={SHIMMER}>{label}</span>}
                  <ChevronDown size={12} className="text-zinc-500 nv-chevron" data-open={thinkOpen ? "1" : "0"} />
                </button>
                {thinkOpen && (
                  <span className="nv-fade block mt-1.5 max-h-60 overflow-y-auto text-xs italic text-zinc-500 border-l-2 border-zinc-700 pl-2.5">
                    {thinkText.trim() || "Nothing to show: this model thinks without sharing its thoughts."}
                  </span>
                )}
              </span>
            ) : (
              <span className="inline-flex gap-1.5 items-center py-1">
                <span className="inline-flex gap-1 items-center nv-wait">
                  {[0, 1, 2].map((n) => <span key={n} className="w-1.5 h-1.5 rounded-full bg-zinc-500" />)}
                </span>
                {label && <span key={label} className="text-[11px] nv-fade nv-shimmer" style={SHIMMER} role="status">{label}</span>}
              </span>
            )
          )}
          {streamText && caret}
        </div>
      </div>
  );
}
