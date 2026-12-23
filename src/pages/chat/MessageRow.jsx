import { enter, respond } from "../../components/motion/runtime.js";
import { memo, useMemo, useRef, useLayoutEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, EyeOff, FastForward, Gamepad2, Languages, MoreHorizontal, Pencil, Play, RefreshCw, RotateCcw, Smartphone, Trash2, Wand2, X } from "lucide-react";
import { RP } from "../../components/RP.jsx";
import { Button, Skeleton } from "../../components/ui.jsx";
import { short } from "../../lib/api.js";
import { swipeIndex, swipeList } from "../../lib/swipes.js";
import { joinContinuation } from "../../lib/text.js";
import { manyVoices, voiceSegments } from "../../lib/storyVoice.js";
import { StoryText, TurnStats } from "./StoryText.jsx";
import { KitGame, cardStyle, resultOf } from "./Game.jsx";
import { isMoveCard } from "../../lib/play.js";
import { EditableBubble, MessageImages, VoiceHead } from "./bubbles.jsx";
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
        <span className="text-[11px]">{secs ? `Thought for ${secs}s` : "Thinking"}</span>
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
  return props.continuing ? <LiveRow {...props} /> : <RowBody {...props} />;
});

function RowBody({
  m, depth, look, avSrc, avName, label, voiced, editing, anyEditing, isLast, busy,
  swipeable, highlight, translation, speaking, greetIdx, greetCount, greetLabel, actions, phone, phoneBusy, playLive, turn,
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
    onContextMenu: (event) => { event.preventDefault(); if (!anyEditing) actions.openMenu(m); },
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget || anyEditing) return;
      if (event.key === "Enter" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault(); actions.openMenu(m);
      }
    },
  };
  const isSystemMsg = m.role === "system";
  const bubbleCls = `nv-msg px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
    m.role === "user" ? "rounded-tr-sm" : isSystemMsg ? "rounded-tl-sm italic" : "rounded-tl-sm"
  }`;
  const bubbleStyle = {
    background: m.role === "user" ? look.userBubbleBg : look.aiBubbleBg,
    color: m.role === "user" ? look.userBubbleFg : look.aiBubbleFg,
    border: `1px ${isSystemMsg ? "dashed" : "solid"} ${look.bubbleBorder}`,
    outline: undefined,
    outlineOffset: speaking ? "3px" : undefined,
  };
  const dropShadow = look.hasBg ? { filter: "none" } : {};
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
          <EyeOff size={11} />
        </span>
      )}
      {m.via && (
        <span
          title={`Written by ${m.via}, not the selected model`}
          className="text-[10px] px-1.5 py-px rounded bg-zinc-900 text-zinc-100"
        >
          via {short(m.via)}
        </span>
      )}
    </>
  );
  /* text nobody speaks (no voice, no narrator) shows only its bubble, not the universe's name */
  const unvoiced = voiced && m.role === "assistant" && !m.speaker && !segs?.some((x) => x.name);
  const bareMarks = speaking || m.hidden || m.via ? <div className="nv-msg-head flex items-center gap-2 mb-1.5 px-0.5 w-full">{marks}</div> : null;
  const firstVoice = split ? segs.findIndex((x) => !x.card) : -1;

  /* the button row: every message has it (hover on a pointer, tap on touch); regenerate and continue only on the newest */
  const quick = [];
  if (!busy && !anyEditing) {
    if (isLast && m.role === "assistant") {
      quick.push({ icon: RefreshCw, label: "Regenerate", run: () => actions.regenerate(m) });
      quick.push({ icon: Wand2, label: "Regenerate with a note", run: () => actions.regenNote(m) });
      quick.push({ icon: Play, label: "Continue this reply", run: () => actions.continueMsg(m) });
    }
    quick.push({ icon: Pencil, label: "Edit", run: () => actions.edit(m) });
    if (isLast) quick.push({ icon: FastForward, label: "Continue the story", run: () => actions.continueStory() });
    else quick.push({ icon: MoreHorizontal, label: "More", run: () => actions.openMenu(m) });
    quick.push({ icon: Trash2, label: "Delete", danger: true, run: () => actions.askDelete(m) });
  }
  const versions = swipeList(m).length;

  return (
    <div
      ref={rowRef}
      id={`msg-${m.id}`}
      data-msg-id={m.id}
      data-chat-message="1"
      data-role={m.role}
      data-highlight={highlight ? "1" : undefined}
      className={`nv-bubble group flex flex-col ${m.role === "user" ? "items-end" : "items-start"} ${
        highlight ? "rounded-2xl" : ""
      }`}
      style={{
        ...(contained ? { contentVisibility: "auto", containIntrinsicSize: "auto 120px" } : null),
        ...(highlight ? { outline: "2px solid var(--nv-ink)", outlineOffset: "3px" } : null),
      }}
    >
      {/* name row above the bubble, so the text gets the full width */}
      {!split && !bare && !outcome && (unvoiced ? bareMarks : (
        <VoiceHead src={avSrc} name={avName} label={label} mine={m.role === "user"} onOpen={m.role === "user" ? actions.openStats("") : null}>{marks}</VoiceHead>
      ))}
      <div className={`w-full max-w-full min-w-0 flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
        <div className={`nv-bubble-box relative max-w-full min-w-0 ${editing || split ? "w-full" : ""}`} style={m.hidden && !editing ? { opacity: .5 } : undefined}>
          {outcome ? (
            <Outcome m={m} press={bubbleProps} actions={actions} />
          ) : bare ? null : editing ? (
            /* The same bubble, made editable in place: same padding, radius,
               type and width, so every word stays exactly where it was. */
            <EditableBubble
              key={`edit-${m.id}`}
              text={m.content}
              at={editing.at}
              className="nv-msg-edit"
              onSave={actions.saveEdit}
              onCancel={actions.cancelEdit}
            />
          ) : split ? (
            <div className="nv-voices w-full space-y-3">
              {segs.map((seg, i) => seg.card ? (
                <div key={i} className="nv-voice-card w-full min-w-0">{body(seg.text)}</div>
              ) : (
                <div key={i} className="nv-voice w-full flex flex-col items-start min-w-0" data-voice={seg.name || ""}>
                  {!seg.name && voiced ? (i === firstVoice ? bareMarks : null) : <VoiceHead
                    src={seg.name ? actions.picOf(seg.name) : avSrc}
                    name={seg.name || avName}
                    label={seg.name || label}
                    onPick={seg.name ? actions.castPic(seg.name) : null}
                    onOpen={seg.name ? actions.openStats(seg.name) : null}
                  >
                    {i === firstVoice ? marks : null}
                  </VoiceHead>}
                  <div {...bubbleProps} className={`${bubbleCls} max-w-full`} style={bubbleStyle}>
                    {i === firstVoice ? extras : null}
                    {body(seg.text, seg.name)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div {...bubbleProps} className={bubbleCls} style={bubbleStyle}>
              {extras}
              {m.content ? body(m.content) : null}
            </div>
          )}
          {/* what this message put on the phone; tap to open it */}
          {(phone || phoneBusy) && !editing && (
            <button
              type="button"
              onClick={() => actions.openPhone?.()}
              className="nv-phone-chip -my-1.5 inline-flex items-center gap-1.5 min-h-[44px] px-1 text-[11px] text-[var(--nv-muted)] hover:text-[var(--nv-ink)]"
              data-testid="phone-chip"
            >
              <Smartphone size={12} aria-hidden className={phoneBusy ? "nv-breathe" : ""} />
              <span className="truncate">{phoneBusy ? "Phone updating…" : phone}</span>
            </button>
          )}
          {/* translation display */}
          {translation && (
            <div
              data-motion-state={translation.loading ? "loading" : translation.error ? "error" : "ready"} className="nv-fade mt-1.5 px-3 py-2 rounded-2xl text-xs border border-[var(--nv-edge-ink)]"
              style={{
                background: "var(--nv-control)",
              }}
            >
              <div className="flex items-center justify-between text-[11px] text-zinc-400 font-medium mb-1">
                <span className="flex items-center gap-1 text-[var(--acc)] font-mono text-[11px]">
                  <Languages size={12} className="shrink-0" />
                  [Translated: {translation.sourceLang || "auto"} &rarr; {translation.targetLang || "en"}]
                </span>
                <button
                  onClick={() => actions.toggleTranslate(m)}
                  className="text-zinc-500 hover:text-zinc-300 p-0.5 rounded "
                  title="Hide translation"
                  aria-label="Hide translation"
                >
                  <X size={12} />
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
                <div className="leading-relaxed whitespace-pre-wrap text-zinc-200">
                  {translation.translatedText}
                </div>
              )}
            </div>
          )}

        </div>

        {/* what this turn moved, person by person (play.js playState turns) */}
        {turn?.length > 0 && !editing && <TurnStats turn={turn} actions={actions} fresh={live} end={m.role === "user"} />}

        {/* opening scenarios — only under an untouched opening */}
        {greetCount > 0 && (
          <div className="nv-fade flex items-center gap-1 mt-2">
            <button
              onClick={() => actions.pickGreeting((greetIdx - 1 + greetCount) % greetCount)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[var(--nv-control)] "
              style={dropShadow}
              aria-label="Previous opening"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              onClick={() => actions.showGreetings()}
              className="px-2.5 py-1 rounded-full border border-[var(--nv-edge-ink)] bg-[var(--nv-control)] hover:bg-[var(--nv-control)] text-[11px] text-zinc-300  max-w-48 truncate"
              style={look.blurChips ? { } : {}}
            >
              {greetLabel}
              <span className="text-zinc-500 ml-1.5">{greetIdx + 1}/{greetCount}</span>
            </button>
            <button
              onClick={() => actions.pickGreeting((greetIdx + 1) % greetCount)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[var(--nv-control)] "
              style={dropShadow}
              aria-label="Next opening"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}

        {quick.length > 0 && (
          <div data-open={isLast !== flip ? "1" : "0"} className={`nv-message-actions nv-fade flex items-center gap-0.5 mt-1.5 ${m.role === "user" ? "flex-row-reverse" : ""}`}>
            {swipeable && (
              <div className="flex items-center mr-1.5" style={dropShadow}>
                <Button
                  variant="icon"
                  size="sm"
                  icon={ChevronLeft}
                  onClick={() => actions.swipeBack(m)}
                  disabled={swipeIndex(m) === 0}
                  className="text-zinc-400"
                  aria-label="Previous version"
                />
                {versions > 1 && (
                  <button
                    type="button"
                    onClick={() => actions.showVersions(m)}
                    className="text-[11px] text-zinc-400 hover:text-zinc-100 tabular-nums nv-version-count min-w-8 h-8 px-1 text-center rounded-lg"
                    aria-label={`Version ${swipeIndex(m) + 1} of ${versions}. All versions`}
                    title="All versions"
                  >
                    {swipeIndex(m) + 1}/{versions}
                  </button>
                )}
                <Button
                  variant="icon"
                  size="sm"
                  icon={ChevronRight}
                  onClick={() => actions.swipeForward(m)}
                  className="text-zinc-400"
                  aria-label={swipeIndex(m) < versions - 1 ? "Next version" : "New version"}
                  title={swipeIndex(m) < versions - 1 ? "Next version" : "Write a new version"}
                />
              </div>
            )}
            {quick.map((a) => (
              <Button
                key={a.label}
                variant="icon"
                size="sm"
                icon={a.icon}
                onClick={a.run}
                title={a.label}
                aria-label={a.label}
                className={a.danger ? "text-zinc-500 hover:bg-zinc-900" : "text-zinc-500"}
                style={dropShadow}
                {...(a.icon === Play ? { "data-glyph": "play" } : {})}
              />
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
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-[var(--nv-muted)]"><Gamepad2 size={12} aria-hidden />{title || "Game"}</div>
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
