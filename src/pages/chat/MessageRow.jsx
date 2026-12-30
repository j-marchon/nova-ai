import { enter, respond } from "../../components/motion/runtime.js";
import { memo, useMemo, useRef, useLayoutEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Copy, EyeOff, Gamepad2, Languages, MoreHorizontal, Pencil, RefreshCw, RotateCcw, Smartphone, Trash2, X } from "lucide-react";
import { ErrorBoundary } from "../../components/ErrorBoundary.jsx";
import { RP } from "../../components/RP.jsx";
import { Skeleton } from "../../components/ui.jsx";
import { short } from "../../lib/api.js";
import { swipeIndex, swipeList } from "../../lib/swipes.js";
import { joinContinuation } from "../../lib/text.js";
import { manyVoices, voiceSegments } from "../../lib/storyVoice.js";
import { StoryText, TurnStats } from "./StoryText.jsx";
import { KitGame, cardStyle, resultOf } from "./Game.jsx";
import { isMoveCard } from "../../lib/play.js";
import { EditableBubble, MessageImages, Voice } from "./bubbles.jsx";
import { useStream } from "./streamStore.js";

/* ---------- one message ----------

   Memoised: a row re-renders only when its own message, its flags, or the
   chat's look change. `phone` ("phone · 2 posts · text from Mia", or null)
   is a plain string: what landed on the phone with this message, a chip
   under it; `phoneBusy` shows "Phone updating…" there. Everything it does goes through `actions`, one object
   that never changes (see useStableActions), so a keystroke in the composer
   or a frame of a streamed reply never reaches the rows at all.

   Off-screen rows skip layout and paint (content-visibility), which is what
   keeps opening the keyboard on a phone from re-laying out a long chat. Not
   on a row that glows (reading aloud) or is highlighted or being edited,
   since paint containment would clip the glow. */

/* A reply being continued in place: the row follows the stream itself, so
   nothing above it has to re-render while the text grows. */
function LiveRow(props) {
  const live = useStream(props.store, "text");
  const content = live ? joinContinuation(props.m.content, live) : props.m.content;
  const m = useMemo(() => (content === props.m.content ? props.m : { ...props.m, content }), [props.m, content]);
  return <RowBody {...props} m={m} />;
}

/* A reply's kept thinking, closed by default: the streaming bubble's
   thinking row, still. A preset's display scripts for SillyTavern
   placement 6 restyle it (html.js). Its own taps never reach the bubble.
   Faint by opacity, since a bubble's text takes the bubble's colour. */
/* A voice's bubble reads its own lines as the lead's (storyVoice.js
   tagVoices), so one person keeps one colour. Kept per rule list and name:
   the bubble HTML is remembered by the rule list's identity. */
const byVoice = new WeakMap();
function displayFor(display, name) {
  if (!name || !display?.ctx) return display;
  let names = byVoice.get(display);
  if (!names) byVoice.set(display, (names = new Map()));
  if (!names.has(name)) names.set(name, Object.assign([...display], { ctx: { ...display.ctx, char: name } }));
  return names.get(name);
}

function Thought({ m, display, depth }) {
  const [open, setOpen] = useState(false);
  const secs = m.reasoningMs ? Math.max(1, Math.round(m.reasoningMs / 1000)) : 0;
  return (
    <div className="mb-1">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        aria-expanded={open}
        className="inline-flex gap-1.5 items-center py-1"
        style={{ opacity: .6 }}
      >
        <span className="text-xs">{secs ? `Thought for ${secs} s` : "Thinking"}</span>
        <ChevronDown size={12} className="nv-chevron" data-open={open ? "1" : "0"} />
      </button>
      {open && (
        <div className="nv-fade mt-1.5 mb-1">
          <div className="max-h-60 overflow-y-auto text-xs italic border-l-2 pl-2.5" style={{ opacity: .6, borderColor: "currentColor" }}>
            <RP text={m.reasoning} display={display} role="reasoning" depth={depth} />
          </div>
        </div>
      )}
    </div>
  );
}

export const MessageRow = memo(function MessageRow(props) {
  /* one message that cannot be drawn leaves the rest of the chat alone */
  return <ErrorBoundary inline resetKey={props.m}>{props.continuing ? <LiveRow {...props} /> : <RowBody {...props} />}</ErrorBoundary>;
});

function RowBody({
  m, depth, look, avSrc, avName, label, voiced, editing, anyEditing, isLast, busy,
  swipeable, highlight, translation, speaking, greetIdx, greetCount, greetLabel, actions, phone, phoneBusy, playLive, turn, run = false,
}) {
  const rowRef = useRef(null);
  /* touch: a tap on the bubble flips the button row (the newest message starts shown, the rest hidden) */
  const [flip, setFlip] = useState(false);
  const previous = useRef({ swipe: m.swipeIdx, greeting: greetIdx, editing: !!editing, highlight });
  useLayoutEffect(() => {
    const target = rowRef.current;
    const old = previous.current;
    let motion = null;
    if (old.swipe !== m.swipeIdx || old.greeting !== greetIdx) {
      const direction = old.swipe !== m.swipeIdx ? (m.swipeIdx || 0) - (old.swipe || 0) : greetIdx - old.greeting;
      motion = enter(target, { x: direction < 0 ? -36 : 36, y: 0, scale: .97, duration: .45 });
    } else if ((highlight && !old.highlight) || old.editing !== !!editing) motion = respond(target);
    previous.current = { swipe: m.swipeIdx, greeting: greetIdx, editing: !!editing, highlight };
    /* end only this effect's own animation, and end it settled: stopping every
       tween on the row also killed the new-reply entrance (useMotionRoot) and
       left the reply invisible at opacity 0 */
    return () => { if (motion) { motion.progress(1); motion.kill(); } };
  }, [m.swipeIdx, greetIdx, !!editing, highlight]);
  const bubbleProps = {
    ...(anyEditing ? {} : actions.longPress(m)),
    onClick: (e) => {
      e.stopPropagation();
      if (anyEditing) return;
      if (window.matchMedia?.("(pointer: coarse)")?.matches) setFlip((f) => !f);
      actions.tap(m, e);
    },
    tabIndex: 0,
    role: "group",
    "aria-label": `${label} message`,
    onContextMenu: (event) => { event.preventDefault(); if (!anyEditing) actions.openMenu(m, { x: event.clientX, y: event.clientY }); },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget || anyEditing) return;
      if (event.key === "Enter" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault(); actions.openMenu(m, event.currentTarget);
      }
    },
  };
  const isSystemMsg = m.role === "system";
  const mine = m.role === "user";
  const bubbleCls = `nv-msg whitespace-pre-wrap ${isSystemMsg ? "italic" : ""}`;
  const bubbleStyle = {
    background: m.role === "user" ? look.userBubbleBg : look.aiBubbleBg,
    color: m.role === "user" ? look.userBubbleFg : look.aiBubbleFg,
    border: isSystemMsg ? "1px dashed var(--nv-line-strong)" : undefined,
  };
  /* not the newest row: a finished reply replacing the stream must land at
     its real height, or the 120px estimate clamps the scroll to its top */
  const contained = !speaking && !highlight && !editing && !isLast;
  const preview = (url) => actions.preview(url);
  /* A scene (Nova Scope, a universe, or any reply with two named voices):
     every voice its own bubble under its own head, every game or phone
     card its own row (storyVoice.js voiceSegments). */
  /* what the persona can do is in the play area, never here (StoryText.jsx PlayDock) */
  const segs = useMemo(() => (m.role === "assistant" && m.content ? voiceSegments(m.content).filter((x) => !x.card || !isMoveCard(x.text)) : null), [m.role, m.content]);
  /* nothing left to read: a reply that is only a move */
  const bare = !!segs && !segs.length && !m.images?.length && !m.image && !m.reasoning;
  const outcome = !!m.outcome && !editing;
  const split = !editing && !!segs && (voiced ? segs.length > 1 || !!segs[0]?.name : manyVoices(m.content));
  const live = (playLive ?? isLast) && !busy;
  const body = (content, who) => <StoryText m={content === m.content ? m : { ...m, content }} look={who ? { ...look, display: displayFor(look.display, who) } : look} depth={depth} actions={actions} />;
  const extras = (
    <>
      {m.images && m.images.length > 0 && <MessageImages images={m.images} onPreview={preview} />}
      {m.image && <MessageImages images={[m.image]} onPreview={preview} />}
      {m.reasoning && <Thought m={m} display={look.display} depth={depth} />}
    </>
  );
  const marks = (
    <>
      {speaking && <span aria-label="Reading aloud" className="nv-breathe w-1.5 h-1.5 rounded-full bg-[var(--nv-ink)]" />}
      {m.hidden && (
        <span role="img" aria-label="Hidden from AI" title="Hidden from AI" className="text-[var(--nv-faint)]" data-hidden-mark="">
          <EyeOff size={13} />
        </span>
      )}
      {m.via && (
        <span
          title={`Written by ${m.via}, not the selected model`}
          className="nv-meta"
        >
          via {short(m.via)}
        </span>
      )}
    </>
  );
  /* text nobody speaks (no voice, no narrator) shows only its bubble, not the universe's name */
  const unvoiced = voiced && m.role === "assistant" && !m.speaker && !segs?.some((x) => x.name);
  const marked = speaking || m.hidden || m.via ? marks : null;
  const firstVoice = split ? segs.findIndex((x) => !x.card) : -1;
  const voiceBefore = (i) => segs.slice(0, i).reverse().find((x) => !x.card)?.name;

  /* the tools: always under the newest message, on hover, focus or a tap under the others */
  const tools = busy || anyEditing ? [] : [
    ...(isLast && m.role === "assistant" ? [{ icon: RefreshCw, label: "Regenerate", run: () => actions.regenerate(m) }] : []),
    { icon: Pencil, label: "Edit", run: () => actions.edit(m) },
    { icon: Copy, label: "Copy", run: () => actions.copy(m) },
    { icon: Trash2, label: "Delete", danger: true, run: () => actions.remove(m) },
    { icon: MoreHorizontal, label: "More", run: (e) => actions.openMenu(m, e.currentTarget) },
  ];
  const versions = swipeList(m).length;

  const content = outcome ? (
    <Outcome m={m} press={bubbleProps} actions={actions} />
  ) : bare ? null : editing ? (
    <EditableBubble
      key={`edit-${m.id}`}
      text={m.content}
      at={editing.at}
      className="nv-msg-edit"
      onSave={actions.saveEdit}
      onCancel={actions.cancelEdit}
    />
  ) : (
    <div {...bubbleProps} className={bubbleCls} style={bubbleStyle}>
      {extras}
      {m.content ? body(m.content) : null}
    </div>
  );

  return (
    <div
      ref={rowRef}
      id={`msg-${m.id}`}
      data-msg-id={m.id}
      data-chat-message="1"
      data-role={m.role}
      data-run={run && !split ? "1" : undefined}
      data-highlight={highlight ? "1" : undefined}
      className="nv-bubble"
      style={contained ? { contentVisibility: "auto", containIntrinsicSize: "auto 120px" } : undefined}
    >
        <div className="nv-bubble-box" data-dim={m.hidden && !editing ? "1" : undefined}>
          {split ? (
            <div className="nv-voices">
              {segs.map((seg, i) => {
                if (seg.card) return <div key={i} className="nv-voice" data-wide="1"><div className="nv-voice-pic" /><div className="nv-voice-body nv-voice-card">{body(seg.text)}</div></div>;
                const silent = !seg.name && voiced;
                return (
                  <Voice
                    key={i}
                    src={silent ? null : seg.name ? actions.picOf(seg.name) : avSrc}
                    name={seg.name || avName}
                    label={seg.name || label}
                    head={!silent && (i === firstVoice || voiceBefore(i) !== seg.name)}
                    onPick={seg.name ? actions.castPic(seg.name) : null}
                    onOpen={seg.name ? actions.openStats(seg.name) : null}
                    marks={i === firstVoice ? marked : null}
                    data-voice={seg.name || ""}
                  >
                    <div {...bubbleProps} className={bubbleCls} style={bubbleStyle}>
                      {i === firstVoice ? extras : null}
                      {body(seg.text, seg.name)}
                    </div>
                  </Voice>
                );
              })}
            </div>
          ) : content && (
            <Voice src={avSrc} name={avName} label={label} mine={mine} wide={!!editing} head={!run && !unvoiced && !outcome} onOpen={mine ? actions.openStats("") : null} marks={outcome ? null : marked}>
              {content}
            </Voice>
          )}
        </div>
        <div className="nv-under">
          {/* what this message put on the phone; tap to open it */}
          {(phone || phoneBusy) && !editing && (
            <button
              type="button"
              onClick={() => actions.openPhone?.()}
              className="nv-phone-chip inline-flex items-center gap-1.5 min-h-[44px] px-1 text-[13px] text-[var(--nv-muted)] hover:text-[var(--nv-ink)]"
              data-testid="phone-chip"
            >
              <Smartphone size={14} aria-hidden className={phoneBusy ? "nv-breathe" : ""} />
              <span className="truncate">{phoneBusy ? "Phone updating…" : phone}</span>
            </button>
          )}
          {/* translation display */}
          {translation && (
            <div
              data-motion-state={translation.loading ? "loading" : translation.error ? "error" : "ready"} className="nv-translation nv-fade"
            >
              <div className="flex items-center justify-between nv-meta mb-1">
                <span className="flex items-center gap-1.5">
                  <Languages size={14} className="shrink-0" />
                  [Translated: {translation.sourceLang || "auto"} &rarr; {translation.targetLang || "en"}]
                </span>
                <button
                  onClick={() => actions.toggleTranslate(m)}
                  className="nv-tool -mr-1.5"
                  title="Hide translation"
                  aria-label="Hide translation"
                >
                  <X size={14} />
                </button>
              </div>
              {translation.loading ? (
                <div className="space-y-1.5 py-0.5" aria-busy="true" aria-label="Translating">
                  <Skeleton className="h-3 w-full rounded" />
                  <Skeleton className="h-3 w-4/5 rounded" />
                </div>
              ) : translation.error ? (
                <p className="text-zinc-100">{translation.error}</p>
              ) : (
                <div className="whitespace-pre-wrap">
                  {translation.translatedText}
                </div>
              )}
            </div>
          )}

        {/* what this turn moved, person by person (play.js playState turns) */}
        {turn?.length > 0 && !editing && <TurnStats turn={turn} actions={actions} fresh={live} end={mine} />}

        {/* opening scenarios — only under an untouched opening */}
        {greetCount > 0 && (
          <div className="nv-openings nv-fade">
            <button type="button" className="nv-tool" onClick={() => actions.pickGreeting((greetIdx - 1 + greetCount) % greetCount)} aria-label="Previous opening"><ChevronLeft size={16} /></button>
            <button type="button" className="nv-tool nv-tool--text" onClick={() => actions.showGreetings()}>
              <span className="truncate">{greetLabel}</span>
              <span className="nv-num">{greetIdx + 1}/{greetCount}</span>
            </button>
            <button type="button" className="nv-tool" onClick={() => actions.pickGreeting((greetIdx + 1) % greetCount)} aria-label="Next opening"><ChevronRight size={16} /></button>
          </div>
        )}

        {tools.length > 0 && (
          <div data-open={isLast !== flip ? "1" : "0"} className="nv-message-actions">
            {swipeable && (
              <div className="nv-versions">
                <button type="button" className="nv-tool" onClick={() => actions.swipeBack(m)} disabled={swipeIndex(m) === 0} aria-label="Previous version" data-tip="Previous version" data-key="←"><ChevronLeft size={17} /></button>
                {versions > 1 && (
                  <button type="button" onClick={() => actions.showVersions(m)} className="nv-tool nv-tool--text nv-version-count" aria-label={`Version ${swipeIndex(m) + 1} of ${versions}. All versions`} data-tip="All versions">
                    <span className="nv-num">{swipeIndex(m) + 1}/{versions}</span>
                  </button>
                )}
                <button type="button" className="nv-tool" onClick={() => actions.swipeForward(m)} aria-label={swipeIndex(m) < versions - 1 ? "Next version" : "New version"} data-tip={swipeIndex(m) < versions - 1 ? "Next version" : "Write a new version"} data-key="→"><ChevronRight size={17} /></button>
              </div>
            )}
            {tools.map((a) => (
              <button key={a.label} type="button" className="nv-tool" data-danger={a.danger ? "" : undefined} onClick={a.run} aria-label={a.label} data-tip={a.label}><a.icon size={16} /></button>
            ))}
          </div>
        )}
        </div>
    </div>
  );
}

/* A game's result, the persona's turn (ChatPage playGame): won, lost or
   neither, its title, the ending reached, what happened in it, and the
   game again to play for nothing. What it gave or took is the turn's
   stats under it (TurnStats). */
function Outcome({ m, press, actions }) {
  const { won, title, said, ending, notes = [] } = m.outcome;
  const [again, setAgain] = useState(false);
  const part = again ? actions.gamePart?.(m.outcome) : null;
  const { color, Icon, label } = resultOf(won);
  const canReplay = !!m.outcome.mid && !!actions.gamePart;
  return (
    <div {...(again ? {} : press)} className={`nv-outcome max-w-full rounded-2xl border pl-2.5 pr-3.5 py-2.5 ${again ? "w-[min(100%,440px)]" : ""}`} style={cardStyle} data-testid="play-outcome" data-won={won === true ? "1" : won === false ? "0" : "mixed"}>
      <div className="flex items-start gap-2.5">
        <span className="w-8 h-8 shrink-0 rounded-full grid place-items-center text-white" style={{ background: color }}>
          <Icon size={17} strokeWidth={3} aria-label={label} />
        </span>
        <div className="min-w-0 text-sm leading-snug">
          <div className="flex items-center gap-1.5 text-xs text-[var(--nv-muted)]"><Gamepad2 size={13} aria-hidden />{title || "Game"}</div>
          <div className="font-medium">{ending || label}</div>
          {said && <div className="text-xs text-[var(--nv-muted)]">{said}</div>}
          {notes.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs text-[var(--nv-muted)]">
              {notes.slice(0, 4).map((x, i) => <li key={i} className="flex gap-1.5"><span aria-hidden>·</span><span className="min-w-0">{x}</span></li>)}
            </ul>
          )}
          {canReplay && !again && (
            <button type="button" onClick={(e) => { e.stopPropagation(); setAgain(true); }} className="mt-1.5 -mb-1 min-h-[32px] inline-flex items-center gap-1 text-xs font-medium text-[var(--nv-muted)] hover:text-[var(--nv-ink)]" data-testid="play-again">
              <RotateCcw size={12} aria-hidden />Play again
            </button>
          )}
        </div>
      </div>
      {again && (
        <div className="mt-2" onClick={(e) => e.stopPropagation()}>
          {part?.spec ? (
            <>
              <p className="mb-1.5 text-xs text-[var(--nv-muted)]">Just for fun: nothing changes in the story.</p>
              <KitGame title={part.title} spec={part.spec} cast={actions.gameCast?.() || []} you={actions.you?.() || ""} stats={actions.gameStats?.()} onDone={() => setAgain(false)} />
            </>
          ) : <p className="text-xs text-[var(--nv-muted)]">This game can't be played again.</p>}
        </div>
      )}
    </div>
  );
}
