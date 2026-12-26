import { MotionList } from "../../components/motion/MotionList.jsx";
import { lightPass } from "../../components/motion/effects.js";
import { forwardRef, memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Cpu, Gamepad2, Play, Plus, ScrollText, Signpost, Square, X } from "lucide-react";
import { AccBtn, Button } from "../../components/ui.jsx";
import { draftOf, keepDraft } from "../../lib/drafts.js";
import { suggestSlashCommands } from "../../lib/slash.js";
import { uid } from "../../lib/util.js";
import { showToast } from "../../lib/toast.js";

/* ---------- the message box ----------

   It owns what you are typing. The draft used to live in the chat view, so
   every letter re-rendered the whole conversation — on a phone that is the
   lag between a key and the letter appearing. Now a keystroke re-renders
   this box and nothing else.

   The chat reaches the draft through the ref (writing your reply for you,
   quick replies that insert, attaching a picture from the + menu), and gets
   what you send through `actions.send`. The draft belongs to its chat and
   waits there (lib/drafts.js), so the chat view gives each chat its own box:
   key={chatId}. */
/* a browser that cannot size a text box to its words gets the height from here */
const SIZES_ITSELF = typeof CSS !== "undefined" && !!CSS.supports?.("field-sizing", "content");

export const Composer = memo(forwardRef(function Composer({
  chatId, actions, busy, scopeActive, canContinue, impersonating, sendAs, userName = "",
  look, model = "", modelFull = "", styleName = "", pick = null, forceGame = false,
}, ref) {
  const [draft, setDraft] = useState(() => draftOf(chatId).text);
  const [draftImages, setDraftImages] = useState(() => draftOf(chatId).images);
  useEffect(() => keepDraft(chatId, draft, draftImages), [chatId, draft, draftImages]);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const textareaRef = useRef(null);
  const boxRef = useRef(null);
  /* the reply is there: the light goes once round the box, your turn */
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy && document.visibilityState !== "hidden") lightPass(boxRef.current);
    wasBusy.current = busy;
  }, [busy]);
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (SIZES_ITSELF || !el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  const fileInputRef = useRef(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useImperativeHandle(ref, () => ({
    getDraft: () => draftRef.current,
    setDraft: (v) => setDraft(v),
    focus: () => textareaRef.current?.focus(),
    pickImage: () => fileInputRef.current?.click(),
    addFiles: (files) => addFiles(files),
    isEmpty: () => !draftRef.current.trim(),
  }), []);

  /* pictures picked, pasted or dropped; true when there was one among them */
  const addFiles = (list) => {
    const files = Array.from(list || []);
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      if (file.size > 10 * 1024 * 1024) {
        showToast("That picture is over 10 MB.", { tone: "warn" });
        continue;
      }
      const reader = new FileReader();
      reader.onerror = () => showToast("Couldn't read that picture.", { tone: "warn" });
      reader.onload = (event) => {
        const url = event.target?.result;
        if (typeof url === "string") {
          setDraftImages((prev) => [
            ...prev,
            {
              id: uid(),
              url,
              name: file.name || "image",
              mimeType: file.type || "image/jpeg",
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    }
    return files.some((file) => file.type.startsWith("image/"));
  };

  const removeDraftImage = (i) => {
    setDraftImages((prev) => prev.filter((_, idx) => idx !== i));
  };

  /* something to send: text, a picture, or both */
  const hasDraft = !!draft.trim() || draftImages.length > 0 || !!pick;
  /* only Scope can step in on a reply being written; anything else sent now would be dropped */
  const locked = busy && (impersonating || !scopeActive);

  /* ---------- Slash Commands Autocomplete ---------- */
  const slashSuggestions = useMemo(() => {
    if (!draft.startsWith("/") || draft.includes("\n") || draft.includes(" ")) return [];
    return suggestSlashCommands(draft.slice(1));
  }, [draft]);

  const showSlashSuggestions =
    !slashDismissed &&
    draft.startsWith("/") &&
    !draft.includes("\n") &&
    !draft.includes(" ") &&
    slashSuggestions.length > 0;

  const selectSlashCommand = (cmd) => {
    const needsArg = ["roll", "sendas", "note", "setvar", "getvar", "branch", "think"].includes(cmd.name);
    setDraft(`/${cmd.name}${needsArg ? " " : ""}`);
    setSlashDismissed(false);
    textareaRef.current?.focus();
  };

  const send = () => {
    if (locked) return;
    const text = draft.trim();
    if (!text && !pick && (!draftImages || !draftImages.length)) return;
    const imagesToSend = draftImages && draftImages.length ? [...draftImages] : undefined;
    setDraft("");
    setDraftImages([]);
    keepDraft(chatId, "", []); /* a command may open another chat before this box draws again */
    actions.send(text, imagesToSend);
  };

  return (
    <div
      ref={boxRef}
      data-chat-composer="1"
      data-busy={busy ? "1" : undefined}
      className="nv-composer"
      style={{ background: look.composerBg, boxShadow: look.glassEdge }}
    >
      <span className="nv-composer-arc" aria-hidden />
      {/* Slash command autocomplete popup */}
      {showSlashSuggestions && (
        <div
          role="listbox"
          aria-label="Slash command suggestions"
          className="nv-popup nv-slash nv-no-scrollbar"
        >
          {slashSuggestions.map((cmd, idx) => {
            const isSelected = idx === slashIndex;
            return (
              <button
                key={cmd.name}
                role="option"
                aria-selected={isSelected}
                type="button"
                onClick={() => selectSlashCommand(cmd)}
                onMouseEnter={() => setSlashIndex(idx)}
                className="nv-slash-row"
              >
                <span className="font-mono text-[13px] shrink-0">{cmd.syntax}</span>
                <span className="nv-meta truncate min-w-0">{cmd.description}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Draft images thumbnail strip */}
      {draftImages.length > 0 && (
        <MotionList horizontal className="nv-fade-x flex items-center gap-2 px-1 pt-1 pb-2 overflow-x-auto" data-testid="draft-images-strip">
          {draftImages.map((img, i) => (
            <div key={img.id || i} className="nv-attachment relative group shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-[var(--nv-edge-ink)] bg-[var(--nv-control)] ">
              <img src={img.url} alt={img.name || "Attachment"} className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => removeDraftImage(i)}
                className="bg-[var(--nv-pane-base)] text-[var(--nv-ink)] absolute top-1 right-1 w-6 h-6 !min-w-0 !min-h-0 flex items-center justify-center rounded-full after:absolute after:-inset-2.5 after:content-['']"
                aria-label="Remove image"
                title="Remove image"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </MotionList>
      )}

      {/* Send As indicator */}
      {sendAs.type !== "user" && (
        <div className="nv-composer-note">
          <span className="min-w-0 truncate"><span className="text-[var(--nv-muted)]">Sending as:</span> {sendAs.name}{sendAs.lock ? " (locked)" : ""}</span>
          <Button variant="ghost" size="sm" iconRight={X} onClick={() => actions.resetSendAs()}>Reset to You</Button>
        </div>
      )}

      {/* a picked choice: it goes with whatever you write, and only another pick replaces it */}
      {pick && (
        <div className="nv-composer-note" data-testid="pick-card">
          <Signpost size={15} className="shrink-0 text-[var(--nv-muted)]" aria-hidden />
          <span className="min-w-0 flex-1 line-clamp-2">{pick.silent ? "Say nothing" : pick.text}</span>
        </div>
      )}

      <div className="nv-composer-actions">
      <textarea
        ref={textareaRef}
        aria-label="Write a message"
        rows={1}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setSlashDismissed(false);
          setSlashIndex(0);
        }}
        onKeyDown={(e) => {
          /* Enter that picks a word in a Japanese, Chinese or Korean keyboard is not a send */
          if (e.nativeEvent.isComposing) return;
          if (showSlashSuggestions && slashSuggestions.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSlashIndex((prev) => (prev + 1) % slashSuggestions.length);
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setSlashIndex((prev) => (prev - 1 + slashSuggestions.length) % slashSuggestions.length);
              return;
            }
            if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
              if (slashSuggestions[slashIndex]) {
                e.preventDefault();
                selectSlashCommand(slashSuggestions[slashIndex]);
                return;
              }
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setSlashDismissed(true);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        onPaste={(e) => { if (addFiles(e.clipboardData?.files)) e.preventDefault(); }}
        placeholder={pick ? "Add what you say or do…" : impersonating ? "Writing as you…" : sendAs.type === "system" ? "Narrate a scene event or time skip…" : sendAs.type !== "user" ? `Message as ${sendAs.name}…` : userName && userName !== "You" ? `Write as ${userName}…` : "Message…"}
      />

        <div className="nv-composer-tools">
          <button
            type="button"
            onClick={(e) => actions.openMenu(e.currentTarget)}
            className={impersonating ? "nv-breathe" : ""}
            aria-label="More options"
            aria-haspopup="menu"
            data-tip="More"
            data-composer-plus=""
          >
            <Plus size={19} />
          </button>
          <div className="nv-composer-chips">
            <button type="button" className="nv-composer-chip" onClick={(e) => actions.openModel(e.currentTarget)} aria-label={`Model: ${model}`} aria-haspopup="dialog" data-tip={modelFull || "Model"}>
              <Cpu size={14} aria-hidden /><span className="truncate">{model}</span><ChevronDown size={12} aria-hidden />
            </button>
            <button type="button" className="nv-composer-chip" onClick={(e) => actions.openStyle(e.currentTarget)} aria-label={`Reply style: ${styleName}`} aria-haspopup="dialog" data-tip="Reply style">
              <ScrollText size={14} aria-hidden /><span className="truncate">{styleName}</span><ChevronDown size={12} aria-hidden />
            </button>
            {forceGame && (
              <button type="button" className="nv-composer-chip" aria-pressed onClick={() => actions.toggleGame()} aria-label="Game in the next reply" data-tip="The next reply holds a game">
                <Gamepad2 size={14} aria-hidden /><span>Game</span><X size={12} aria-hidden />
              </button>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            data-testid="image-file-input"
            onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
          />
        </div>

        {locked || (busy && !hasDraft) ? (
          <button type="button" onClick={() => actions.stop()} className="nv-composer-go nv-composer-stop" aria-label="Stop generating" data-tip="Stop" data-key="Esc">
            <Square size={13} fill="currentColor" /><span>Stop</span>
          </button>
        ) : (
          /* empty box: carry the scene forward instead of sending */
          <AccBtn
            onClick={() => (hasDraft ? send() : actions.continueScene())}
            disabled={!hasDraft && !canContinue}
            className="nv-composer-go"
            data-send={hasDraft ? "1" : undefined}
            aria-label={hasDraft ? "Send" : "Continue the story"}
            data-motion={hasDraft ? "launch" : "nudge"}
          >
            {hasDraft ? <ArrowUp size={19} strokeWidth={2.4} /> : <><Play size={13} fill="currentColor" /><span>Continue</span></>}
          </AccBtn>
        )}
      </div>
    </div>
  );
}));
