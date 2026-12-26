import { tween } from "../components/motion/runtime.js";
import { anchorTranscript } from "../lib/keyboard.js";
import { toLayout } from "../lib/uiScale.js";
import { chatAppearance } from "../components/chatAppearance.js";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, BookMarked, Check, Copy, Eye, EyeOff, FastForward, FileText, GitBranch, Globe, Image as ImageIcon, Languages, ListX, Pencil, Play, RefreshCw, Search, Slash, SlidersHorizontal, Smartphone, StickyNote, Swords, Trash2, User, Users, Volume2, VolumeX, Wand2, X, Zap } from "lucide-react";
import { UniverseMenu } from "../components/UniverseMenu.jsx";
import { useWheelRows } from "../components/motion/navigation.js";
import { BookmarksModal } from "../components/BookmarksModal.jsx";
import { castPicReady, makeCastPic, needsCastPic } from "../lib/castPic.js";
import { CastPicSheet } from "../components/CastPicSheet.jsx";
import { lazyPart } from "../lib/lazyPart.jsx";
import { vanish } from "./chat/vanish.js";
import { QuickRepliesStrip, QuickRepliesManager, SendAsModal } from "../components/QuickReplies.jsx";
import { RP } from "../components/RP.jsx";
import { StyleChips } from "../components/StylePicker.jsx";
import { ChatBackdrop } from "../components/backdrops.jsx";
import { useLongPress, useMultiTap } from "../components/gestures.js";
import { ModelPicker, useEndpointLabel } from "../components/models.jsx";
import { ThemeSection } from "../components/theme.jsx";
import { ErrorBoundary } from "../components/ErrorBoundary.jsx";
import { AccBtn, ActionMenu, Button, Modal, Popover, TextArea, ToggleRow, topModal, useBackLayer, selStyle } from "../components/ui.jsx";
import { useChatTools } from "../components/shell/chatTools.jsx";
import { providerOf, short } from "../lib/api.js";
import { fillNames } from "../lib/cards.js";
import { DEFAULT_AUTHORS_NOTE, addBookmark, bgListOf, castBgListOf, createChatBranch, greetingsOf, removeBookmark, themeOf, userNameOf } from "../lib/data.js";
import { historyBudget, withPromptRoom } from "../lib/prompt.js";
import { afterDeleting, cleanNote, keepIfCovered, memoryConflicts, memoryOffEverywhere, mentions, parseWorldNote, withChatMemory } from "../lib/memory.js";
import { MemoryConflict } from "../components/MemoryConflict.jsx";
import { buildSceneVisualPrompt } from "../lib/imageGen.js";
import { runMacros } from "../lib/macros.js";
import { executeSlashCommand, isSlashCommand, parseSlashCommand } from "../lib/slash.js";
import { breakdownTokens } from "../lib/tokens.js";
import { translateText } from "../lib/translate.js";
import { canSpeak, speak, speechOptions, speechProblem, stopSpeech } from "../lib/tts.js";
import { genParams, styleLabel, thinkingOn, withThinking } from "../lib/styles.js";
import { applyRegex, chatRegex } from "../lib/tavern.js";
import { chatVoices } from "../lib/storyVoice.js";
import { VOICE_COLOURS } from "../lib/defaultPreset.js";
import { chatBooks } from "../lib/lore.js";
import { openSection, useCommands } from "../lib/command.js";
import { lit, useLight } from "../lib/keyLight.js";
import { useWide } from "../lib/wide.js";
import { castMember, ensembleOf, ensembleTitle, leadNames, linkedCards, scopeCandidates, scopeOf } from "../lib/scope.js";
import { ScopeSheet, ScopeStrip } from "../components/Scope.jsx";
import { editMessage, showSwipe, swipeIndex, swipeList } from "../lib/swipes.js";
import { hideNotes, notesOf, plainText } from "../lib/text.js";
import { uid } from "../lib/util.js";
import { setToastHome, undoToast, showToast } from "../lib/toast.js";
import { PlayDock } from "./chat/StoryText.jsx";
import { restoreList } from "../lib/undo.js";
import { getAppChatData } from "./chat/appData.jsx";
import { Composer } from "./chat/Composer.jsx";
import { MessageRow } from "./chat/MessageRow.jsx";
import { ChatHeader } from "./chat/ChatHeader.jsx";
import { ChatPanel, GeneralPage, LorePage, MemoryPage, TokensPage, sceneLine } from "./chat/ChatPanel.jsx";
import { RequestsPage, SpentLine, VariablesPage, hasVariables, usageLine } from "./chat/TracePages.jsx";
import { pinOf, pinned, pinnedSettings, togglePin, withPin, writeSettings } from "../lib/pins.js";
import { requestsOf, varDiff } from "../lib/trace.js";
import { FindBar } from "./chat/FindBar.jsx";
import { useAway, useOpening } from "./chat/place.js";
import { StreamingBubble } from "./chat/StreamingBubble.jsx";
import { createStreamStore, useStream, useStableActions } from "./chat/streamStore.js";
import { useFollow } from "./chat/follow.js";
import { NotesTab } from "./chat/NotesTab.jsx";
import { PersonaTab } from "./chat/PersonaTab.jsx";
import { NamePrompt } from "../components/PersonaPicker.jsx";
import { removeWithUndo } from "../lib/removal.js";

import { activity, cancelWhere, takeActivityResult, useActivity, useActivityFocus } from "../lib/activity.js";
import { retryRun, startReply, startChatSide, waitForReply } from "./chat/replyJob.js";
import { usePhoneBusy, usePhoneTick } from "../components/phone/usePhoneTick.js";
import { YOU, handsetOf, keepPhoneOnDelete, phoneAccounts, phoneNote, setLevel, unread as phoneUnreadOf, visiblePhone } from "../lib/phone.js";
import { gameEffects, gameStats, haveOf, openPlays, playNews, playNote, playOf, playState, playTurnId, storyParts, withStat } from "../lib/play.js";
import { messageStamp } from "../lib/phoneClock.js";
import { visibleLog as phoneWorldLog } from "../lib/memory.js";

export { MessageImages, rpHtml, rpText } from "./chat/bubbles.jsx";
import { isVideo } from "../lib/video.js";

/* how many messages a chat draws: a screenful at once, the rest of the window
   when the page is idle, and as many more each time you near the top */
const CHAT_WINDOW = 60;
const FIRST_ROWS = { wide: 30, phone: 12 };

const dayOf = (at) => (at ? new Date(at).toDateString() : "");
function dayLabel(at) {
  const d = new Date(at), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/* ============================================================
   chat
   ============================================================ */


/* The not-found case is answered here, before any hooks run, so the chat
   view below always calls the same hooks in the same order — returning early
   from inside it would change their count the moment a chat was deleted while
   open, which React treats as a crash. */
export function ChatPage(props) {
  const [currentId, setCurrentId] = useState(props.chatId);
  useEffect(() => {
    setCurrentId(props.chatId);
  }, [props.chatId]);

  const activeId = props.chatId || currentId;
  const chat = props.data.chats.find((c) => c.id === activeId);
  if (!chat) {
    return (
      <div className="max-w-2xl mx-auto px-4 pt-16 text-center text-sm text-zinc-500">
        Chat not found.
        <Button variant="ghost" onClick={props.goBack} className="mx-auto mt-3" style={{ color: "var(--acc)" }}>Go back</Button>
      </div>
    );
  }
  const handleOpenChat = (id) => {
    setCurrentId(id);
    if (props.openChat) props.openChat(id);
    if (props.onOpenChat) props.onOpenChat(id);
  };
  return <ChatView key={activeId} {...props} chatId={activeId} openChat={handleOpenChat} />;
}



function ChatView({ data: app, chatId, update, goBack, goSettings, openChat, onEdit, plain }) {
  const chat = app.chats.find((c) => c.id === chatId);
  /* settings as this chat reads them, its character's own model and
     instructions included (pins.js); changed only through setSettings */
  const pin = pinOf(app, chat);
  const settings = useMemo(() => pinnedSettings(app.settings, pin), [app.settings, pin]);
  const data = useMemo(() => (settings === app.settings ? app : { ...app, settings }), [app, settings]);
  const setSettings = (fn) => update((d) => writeSettings(d, chat, fn(withPin(d, chatId).settings)));
  const isUni = chat?.kind === "universe";
  const universe = isUni ? data.universes.find((u) => u.id === chat?.universeId) : null;
  const character = !isUni ? data.characters.find((c) => c.id === chat?.characterId) : null;
  /* your other characters in the Scope cast, whose whole cards are sent
     (scope.js linkedCards); none while Scope is off */
  const ensemble = useMemo(
    () => (character ? ensembleOf(chat, data.characters) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [character, chat?.scope, data.characters]
  );
  const persona = data.personas.find((p) => p.id === chat?.personaId);
  /* lorebooks in play: the cards' own, then the ones attached to this chat */
  const books = chatBooks({ chat, character, ensemble, universe, lorebooks: data.lorebooks });
  /* Bubble colours and backdrop belong to whoever you are talking to: the
     universe, or the chat's own character (the host, with an ensemble). */
  const theme = themeOf(isUni ? universe : character);
  const userName = userNameOf(data, chat, persona);

  const [lightboxUrl, setLightboxUrl] = useState(null);
  /* playing as yourself again: ask the name for this chat (NamePrompt) */
  const [naming, setNaming] = useState(false);
  /* the message box owns the draft (chat/Composer.jsx); this reaches it */
  const composerRef = useRef(null);
  /* the strips above the message box scroll sideways under a mouse wheel */
  const dockRef = useRef(null);
  useWheelRows(dockRef);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, [chatId]);
  /* ---------- Nova Scope (see scope.js) ----------
     Every kind of chat. With it off, nothing below runs and the chat is
     exactly the plain chat it always was. */
  const sc = useMemo(() => scopeOf(chat), [chat.scope]);
  const scopeActive = sc.mode !== "off";
  /* a scene: every voice in a reply gets its own bubble (MessageRow.jsx) */
  const voiced = scopeActive || isUni;
  /* the people this chat already has: never side characters */
  const leads = isUni ? universe?.characters || [] : character ? [character] : [];
  /* names that are never offered as side characters: the leads, and in a
     universe the world and its places too */
  const notCast = isUni ? [...leads, universe?.name, ...(universe?.locations || []).map((l) => l.name)] : leads;
  /* who the plus menu names: a universe's own people the scene note puts here, then the side characters */
  const hereNow = isUni ? parseWorldNote(chat?.scene?.text).here : "";
  const inScene = [...(isUni ? leads.filter((c) => mentions(hereNow, c.name)) : []), ...sc.cast].map((c) => c.name).join(", ");
  const [showScope, setShowScope] = useState(false);
  /* the persona's phone (components/phone) */
  const [showPhone, setShowPhone] = useState(false);
  /* tapped while the phone is off for this chat: the offer to turn it on */
  const [phoneOffMenu, setPhoneOffMenu] = useState(false);
  /* a universe's menu (UniverseMenu.jsx): { tab, who } while open */
  const [menu, setMenu] = useState(null);
  /* people found in the story, for the cast strip and the sheet. A regex
     pass over the recent story, so it runs when the story changes, not on
     every render. */
  const notCastKey = leadNames(notCast).join("\u0001");
  const castCandidates = useMemo(
    () => (scopeActive || showScope || menu?.tab === "cast" ? scopeCandidates(chat, notCast, userName) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat.messages, chat.scope, notCastKey, userName, scopeActive, showScope, menu?.tab]
  );
  const dataRef = useRef(data);
  dataRef.current = data;
  const getData = () => getAppChatData() || dataRef.current;
  /* the running reply's stream store, not the job: the job is replaced on
     every percent and phase patch, and the whole view would re-render with it */
  const focusedReplyId = useActivity(a => a.findLast(j => j.owner.chatId === chatId && j.kind === "reply")?.id);
  useActivityFocus(focusedReplyId);
  const replyStream = useActivity(a => a.find(j => j.owner.chatId === chatId && j.kind === "reply" && j.status === "running")?.stream || null);
  const replyJob = !!replyStream;
  const draftJob = useActivity(a => a.find(j => j.owner.chatId === chatId && j.kind === "reply" && j.result?.draft !== undefined));
  const [idleStream] = useState(createStreamStore);
  const stream = replyStream || idleStream;
  const impersonating = !!replyJob && stream.get().kind === "impersonate";
  const streaming = !!replyJob && !impersonating;
  const isThinking = useStream(stream, "isThinking") || false;
  useEffect(() => {
    if (!impersonating) return;
    const paintDraft = () => {
      const draft = stream.get().draft;
      if (draft !== undefined) composerRef.current?.setDraft(draft);
    };
    paintDraft();
    return stream.subscribe(paintDraft);
  }, [impersonating, stream]);
  useEffect(() => {
    if (!draftJob) return;
    const result = takeActivityResult(draftJob.id);
    if (result) composerRef.current?.setDraft(result.draft);
  }, [draftJob]);
  /* a message sent while a reply was being written (Scope): it goes out
     the moment the reply in progress is stopped and saved */
  const queuedSend = useRef(null);
  /* the newest SillyTavern variables written for this chat, { id, vars } */
  /* the name being described right now, for the chip's pulse */
  const describing = useActivity(a => a.find(j => j.owner.chatId === chatId && j.kind === "describe" && j.status === "running")?.stream?.get().describing);
  const scopeBusy = useRef(false);
  /* the active prompt's display regex (html.js); empty for every prompt
     but an imported SillyTavern preset that has some */
  const displayRules = useMemo(() => {
    const rules = chatRegex(genParams(data.settings), character, "display");
    return data.settings.voiceColours && !rules.some((r) => r.voices) ? [...rules, VOICE_COLOURS] : rules;
  }, [data.settings, character?.regexScripts]);
  const cast = [character?.description, character?.scenario, character?.firstMessage].filter(Boolean).join("\n");
  const leadName = character?.name || universe?.name;
  /* who has spoken so far, as one string: a new list only when someone new speaks */
  const voices = useMemo(() => displayRules.some((r) => r.voices || r.outside) ? chatVoices(chat.messages, { user: userName, char: leadName, cast }).join("\n") : "", [displayRules, chat.messages, userName, leadName, cast]);
  const display = useMemo(() => {
    /* patterns and replacements that name {{user}} or {{char}} are filled from this chat */
    return displayRules.some((r) => r.sub || r.outside || [r.replace, ...(r.trim || [])].join("").includes("{{")) ? Object.assign([...displayRules], { ctx: { user: userName, char: leadName, cast, voices: voices.split("\n").filter(Boolean) } }) : displayRules;
  }, [displayRules, userName, leadName, cast, voices]);
  const scopeSettings = scopeActive && !(data.settings.sceneEvery > 0) ? { ...data.settings, sceneEvery: 2 } : data.settings;
  const [thinkOpen, setThinkOpen] = useState(false);
  const error = chat.lastError;
  const setError = lastError => update(d => ({ ...d, chats: d.chats.map(c => c.id === chatId ? { ...c, lastError, lastErrorRetry: null } : c) }));
  /* a short line that says where an export went; clears itself */
  const [notice, setNotice] = useState(null);
  /* For screen readers: the streaming list is not announced token by token,
     so say once, politely, that a reply is done. */
  const [replyDone, setReplyDone] = useState("");
  const wasStreaming = useRef(false);
  useEffect(() => {
    if (streaming) { wasStreaming.current = true; setReplyDone(""); return; }
    if (!wasStreaming.current) return;
    wasStreaming.current = false;
    const last = chat?.messages?.findLast?.((m) => m.role === "assistant");
    const who = last?.speaker || character?.name || universe?.name || "";
    setReplyDone(who ? `Reply from ${who} finished.` : "Reply finished.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  /* who leads the next reply, picked from the cast strip for one reply:
     { id, name, characterId? } or { id: "narrator", narrator: true } */
  const [lead, setLead] = useState(null);
  /* whoever leads the reply being written */
  const streamSpeaker = useStream(stream, "streamSpeaker");
  /* the message a new version is being written for, hidden meanwhile */
  const swipingId = useStream(stream, "swipingId");
  /* the reply being continued in place (Continue on a message) */
  const continuingId = useStream(stream, "continuingId");
  /* writing your next message for you: the stream lands in the draft */
  const [sendAs, setSendAs] = useState({ type: "user", id: null, name: "", lock: false });
  const [showSendAs, setShowSendAs] = useState(false);
  const [showQrManager, setShowQrManager] = useState(false);

  const wide = useWide();
  /* the open tab of the chat's settings (ChatPanel), null while closed */
  const [about, setAbout] = useState(null);
  const [showNotes, setShowNotes] = useState(false);
  const goConnection = () => { openSection("settings", "connection"); goSettings(); };
  /* the request unfolded in Token use */
  const [sentOpen, setSentOpen] = useState(null);
  const closeAbout = () => { setAbout(null); setSentOpen(null); };
  const tools = useChatTools({ data, update, openChat });
  const [finding, setFinding] = useState(false);
  /* "memory" | "scene" while a side request runs */
  const noteBusy = useActivity(a => a.find(j => j.owner.chatId === chatId && ["memory", "scene"].includes(j.kind) && j.status === "running")?.kind);
  /* the chat as of the latest render, for notes written after an await */
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const [menuMsg, setMenuMsg] = useState(null);   // { m, anchor }: message whose menu is open
  const longPress = useLongPress();               // touch access to that menu
  /* Editing happens in the bubble itself: the id of the message being
     edited, the width the bubble had (so it never shrinks), and where the
     double tap landed (so the cursor starts there). The text lives in the
     bubble's DOM while editing and is read back out on save. */
  const [inlineEdit, setInlineEdit] = useState(null); // { id, at, width }
  const lastTap = useRef(null);
  const [regenMsg, setRegenMsg] = useState(null); // { msg, text }
  const [confirm, setConfirm] = useState(null);   // { title, body, run }
  const [showStyle, setShowStyle] = useState(false);     // reply-style preset: true, or the button it opens at
  const [conflictAsked, setConflictAsked] = useState(null); // style id the overlap sheet was closed for
  const [showModelPick, setShowModelPick] = useState(false);
  const [showGreetings, setShowGreetings] = useState(false); // opening scenario sheet
  const [versionsId, setVersionsId] = useState(null); // reply whose versions sheet is open
  const [showBookmarks, setShowBookmarks] = useState(false);
  /* a play choice picked but not sent: it waits in the message box as a card ({ mid, key, text, silent, part });
     and "make the next reply a game" (a test switch) */
  const [pick, setPick] = useState(null);
  const [forceGame, setForceGame] = useState(false);
  const [bookmarkTarget, setBookmarkTarget] = useState(null);
  const [highlightMsgId, setHighlightMsgId] = useState(null);
  const [imageGenOpen, setImageGenOpen] = useState(false);
  const [imageGenPrompt, setImageGenPrompt] = useState("");
  /* the header's ⋮ menu and the composer's + menu */
  const [showComposerMenu, setShowComposerMenu] = useState(false);
  const [translations, setTranslations] = useState({});
  /* Built only while the Tokens tab is open: it assembles the whole request,
     which is too much to redo on every paint of a reply being continued. */
  const counting = about === "tokens";
  const tokenSettings = useMemo(() => (!counting ? data.settings : withPromptRoom(withChatMemory(data.settings, chat), {
    character: isUni ? null : character, universe: isUni ? universe : null, ensemble, persona, username: userName, lorebooks: books, authorsNote: chat.authorsNote, vars: chat.vars, seed: chatId, memory: chat.memory,
  })), [counting, data.settings, character, universe, isUni, ensemble, persona, userName, books, chat.authorsNote, chat.vars, chat.memoryOff, chat.memory, chatId]);
  const tokenMax = counting ? historyBudget(tokenSettings) : 0;
  const tokenBreakdown = useMemo(() => {
    if (!counting) return null;
    return breakdownTokens({
      character: isUni ? null : character,
      universe: isUni ? universe : null,
      ensemble,
      persona,
      username: userName,
      lorebooks: books,
      authorsNote: chat.authorsNote,
      vars: chat.vars,
      loreTimed: chat.loreTimed,
      memory: chat.memory,
      scene: chat.scene,
      world: isUni ? phoneWorldLog(chat) : undefined,
      phone: data.settings.phoneOn !== false ? phoneNote(chat, { userName, nameOf: phoneAccounts({ chat, character, ensemble, universe, userName }).nameOf }) || undefined : undefined,
      play: isUni ? playNote(universe, chat.messages, userName, chat.playEdits) || undefined : undefined,
      history: chat.messages,
      settings: tokenSettings,
      maxTokens: tokenMax,
    });
  }, [counting, character, universe, isUni, ensemble, persona, userName, books, chat.authorsNote, chat.vars, chat.loreTimed, chat.memory, chat.scene, chat.world, chat.handset, chat.messages, tokenSettings, tokenMax]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTranslate = useCallback(async (msg) => {
    const targetLang = data.settings?.translateTargetLang || "en";
    if (translations[msg.id]?.targetLang === targetLang && translations[msg.id]?.sourceText === msg.content) {
      setTranslations((prev) => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
      return;
    }

    setTranslations((prev) => ({
      ...prev,
      [msg.id]: { loading: true, targetLang, sourceText: msg.content },
    }));

    try {
      const res = await translateText(msg.content, { targetLang });
      setTranslations((prev) => ({
        ...prev,
        [msg.id]: {
          sourceText: msg.content,
          translatedText: res.translatedText,
          sourceLang: res.sourceLang || res.detectedLang || "auto",
          targetLang: res.targetLang || targetLang,
          loading: false,
        },
      }));
    } catch (err) {
      setTranslations((prev) => ({
        ...prev,
        [msg.id]: {
          error: "Translation failed: " + (err.message || "Network error"),
          loading: false,
        },
      }));
    }
  }, [translations, data.settings?.translateTargetLang]);

  /* "Translate new replies": the newest reply, once it has finished */
  const translatedReplies = useRef(new Set());
  useEffect(() => {
    const message = chat.messages.at(-1);
    if (!data.settings.translateReplies || message?.role !== "assistant" || streaming) return;
    const key = `${chatId}:${message.id}:${message.content}:${data.settings.translateTargetLang}`;
    if (translatedReplies.current.has(key)) return;
    translatedReplies.current.add(key);
    if (!translations[message.id] || translations[message.id].targetLang !== (data.settings.translateTargetLang || "en") || translations[message.id].sourceText !== message.content) toggleTranslate(message);
  }, [chatId, chat.messages, streaming, data.settings.translateReplies, data.settings.translateTargetLang, toggleTranslate, translations]);

  const scrollerRef = useRef(null);

  /* A long chat draws only its newest messages; scrolling near the top
     draws older ones in steps, the view held on the row you were reading.
     Rendering all of a 400-message chat was most of the time it took to open. */
  const first = wide ? FIRST_ROWS.wide : FIRST_ROWS.phone;
  const [win, setWin] = useState({ chatId, n: first });
  const shownCount = win.chatId === chatId ? win.n : first;
  const from = Math.max(0, chat.messages.length - shownCount);
  const earlierRef = useRef(null);
  const showEarlier = useCallback((upTo) => {
    const el = scrollerRef.current;
    /* older rows are already there in the story: they do not "arrive" (motion/hooks.js) */
    if (el) { el.dataset.motionHold = ""; setTimeout(() => delete el.dataset.motionHold, 300); }
    setWin((w) => ({ chatId, n: Math.max(w.chatId === chatId ? w.n : upTo == null ? CHAT_WINDOW : 0, upTo ?? 0) + (upTo == null ? CHAT_WINDOW : 0) }));
  }, [chatId]);
  useEffect(() => {
    const t = setTimeout(() => { Phone.preload().catch(() => {}); ImageGenModal.preload().catch(() => {}); }, 4000);
    return () => clearTimeout(t);
  }, []);
  const drawnFirst = shownCount < Math.min(CHAT_WINDOW, chat.messages.length);
  useEffect(() => {
    if (!drawnFirst) return undefined;
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 250));
    const stop = window.cancelIdleCallback || clearTimeout;
    /* in small steps, so no single one holds up a tap or a scroll */
    const t = idle(() => showEarlier(Math.min(CHAT_WINDOW, shownCount + 16)), { timeout: 1500 });
    return () => stop(t);
  }, [drawnFirst, shownCount, showEarlier]);
  /* The row at the top of the view stays where it is when anything above it
     changes size: older rows drawn in, or rows laid out late
     (content-visibility) settling from their estimate to their real height.
     Done here rather than by the browser's scroll anchoring, which missed
     those and which iOS lacks. Only a change of size moves the view, never
     a scroll, so it cannot fight the reader. */
  useEffect(() => {
    const el = scrollerRef.current;
    const list = el?.firstElementChild;
    if (!el || !list || typeof ResizeObserver === "undefined") return;
    el.style.overflowAnchor = "none";
    let anchor = null;
    let at = 0;
    const pick = () => {
      const rows = list.children;
      let lo = 0, hi = rows.length - 1, found = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const r = rows[mid];
        if (r.offsetTop + r.offsetHeight > el.scrollTop) { found = r; hi = mid - 1; } else lo = mid + 1;
      }
      anchor = found;
      at = found ? found.offsetTop : 0;
    };
    const hold = () => {
      if (!anchor?.isConnected) { pick(); return; }
      const moved = anchor.offsetTop - at;
      if (moved) el.scrollTop += moved;
      pick();
    };
    pick();
    /* on a scroll too: scroll events come before resize observers, and a
       row's offsetTop does not change with scrolling, so a shift that has
       not been made up yet is still told apart from the reader's scroll */
    el.addEventListener("scroll", hold, { passive: true });
    const ro = new ResizeObserver(hold);
    ro.observe(list);
    return () => { el.removeEventListener("scroll", hold); ro.disconnect(); };
  }, [chatId]);
  useEffect(() => {
    const el = scrollerRef.current;
    const mark = earlierRef.current;
    if (!el || !mark || drawnFirst || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) showEarlier(); }, { root: el, rootMargin: "800px 0px 0px 0px" });
    io.observe(mark);
    return () => io.disconnect();
  }, [from, showEarlier, drawnFirst]);
  /* bumped only by send(), so nothing else can trigger a scroll */
  const [sendTick, setSendTick] = useState(0);

  /* The view is yours. It gets positioned once, when the chat opens, and is
     only adjusted for viewport height changes or when you send a message.
     Incoming replies never move the reader.

     useLayoutEffect rather than useEffect so the jump lands before the browser
     paints; doing it after paint shows a visible lurch down from the top of the
     conversation. Setting scrollTop on the scroller directly is also safer than
     scrollIntoView, which will happily scroll parent elements too.

     It stays on the last line while the page settles (place.js), until the
     reader touches it. */
  const letGo = useOpening(scrollerRef, chatId, streaming);
  const away = useAway(scrollerRef, chatId);

  useLayoutEffect(() => {
    const element = scrollerRef.current;
    if (element) return anchorTranscript(element);
  }, [chatId]);

  /* while a reply is written, and only if you are at the end: glide after it */
  useFollow(scrollerRef, streaming);

  /* Sending your own message is the one thing that moves the view.

     Keyed on a counter bumped inside send(), not on the message count, so an
     arriving reply cannot trigger it. React batches the message commit and this
     bump into one render, so by the time a layout effect runs the new message is
     already measured and scrollHeight includes it. */
  useLayoutEffect(() => {
    if (!sendTick) return;
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [sendTick]);

  // Chat requests stay active in background when navigated away; abort only on explicit Stop

  /* Several of your characters: the chat's own title (the name a group
     chat was given), or their names. A plain chat keeps its card's name. */
  const linkedHere = isUni ? [] : linkedCards(sc, data.characters, character?.id);
  /* The header shows each person's picture in a row while there are fewer
     five or fewer of them; from six on it shows the names instead. */
  const castPeople = isUni ? [] : [character, ...linkedHere].filter(Boolean);
  const castNames = castPeople.map((c) => c.name?.trim()).filter(Boolean);
  const castTitle = isUni
    ? universe?.name
    : castPeople.length > 5 ? castNames.join(", ") : ensembleTitle(castPeople) || character?.name;
  const title = (linkedHere.length && chat.title?.trim()) || castTitle;
  /* the header shows the chat's own name, or everyone in it, cut with …
     where it does not fit */
  const headTitle = (linkedHere.length && chat.title?.trim()) || (castPeople.length > 1 ? castPeople.map((c) => c.name).filter(Boolean).join(", ") : title);
  const headerAvatar = isUni ? universe?.avatar : character?.avatar;
  /* who the conversation is with, as far as names in notes go */
  const charLabel = castTitle;

  /* Functional, so a background note landing mid-reply is not overwritten by
     a reply that started before it — each write changes only its own field. */
  const patchChatWith = (fn) =>
    update((d) => ({ ...d, chats: d.chats.map((c) => (c.id === chatId ? fn(c) : c)) }));

  /* Replacing the messages also re-checks the notes: a chat cut back to
     before what a note covers keeps a note about things that never happened. */
  const commit = (messages) =>
    patchChatWith((c) => ({
      ...c,
      messages,
      updatedAt: Date.now(),
      memory: keepIfCovered(c.memory, messages),
      scene: keepIfCovered(c.scene, messages),
    }));

  /* change a field on this chat without touching its messages */
  const patchChat = (patch) => patchChatWith((c) => ({ ...c, ...patch }));

  const handleAddBookmark = ({ messageId, label }) => {
    patchChatWith((c) => addBookmark(c, { messageId, label }));
  };

  const handleDeleteBookmark = (bmId) => {
    let before = null;
    let after = null;
    patchChatWith((c) => { before = c.bookmarks || []; const next = removeBookmark(c, bmId); after = next.bookmarks || []; return next; });
    undoToast("Bookmark deleted", () => patchChatWith((c) => (before ? { ...c, bookmarks: restoreList(c.bookmarks, before, after) } : c)));
  };

  /* a message brought to the middle of the view, drawn first when it is an
     older one. `rect`: the part of it to centre; `still`: asked for with a key */
  const showMessage = (id, { still = false, rect } = {}) => {
    letGo();
    const at = chat.messages.findIndex((m) => m.id === id);
    if (at >= 0 && at < from) showEarlier(chat.messages.length - at + 10);
    const go = (instant) => {
      const el = document.getElementById(`msg-${id}`);
      const scroller = scrollerRef.current;
      if (!el || !scroller) return;
      const box = rect?.() || el.getBoundingClientRect();
      const middle = Math.min(box.height, scroller.clientHeight) / 2;
      const top = scroller.scrollTop + toLayout(box.top + middle - scroller.getBoundingClientRect().top) - scroller.clientHeight / 2;
      if (instant) scroller.scrollTop = top;
      else tween(scroller, { scrollTop: top, duration: .24 });
    };
    setTimeout(() => { go(still); if (still) requestAnimationFrame(() => go(true)); }, 50);
  };

  const handleJump = (bm) => {
    setShowBookmarks(false);
    setBookmarkTarget(null);
    setHighlightMsgId(bm.messageId);
    showMessage(bm.messageId);
    setTimeout(() => setHighlightMsgId(null), 2500);
  };

  const toNewest = ({ byKey } = {}) => {
    const el = scrollerRef.current;
    if (!el) return;
    if (byKey) el.scrollTop = el.scrollHeight;
    else tween(el, { scrollTop: el.scrollHeight - el.clientHeight, duration: .24 });
  };

  /* A new chat holding everything up to a message or a bookmark, opened
     straight away. */
  const handleBranch = (target, branchTitle) => {
    const isBm = target && typeof target === "object" && "messageId" in target;
    const messageId = isBm ? target.messageId : target?.id;
    const bookmark = isBm ? target : null;
    const baseTitle = title;

    const newChat = createChatBranch(chatRef.current, {
      messageId,
      bookmark,
      label: bookmark?.label,
      branchTitle: branchTitle?.trim() || undefined,
      baseTitle,
      characterName: character?.name,
    });

    if (!newChat) return;

    update((d) => ({ ...d, chats: [...(d.chats || []), newChat] }));

    setShowBookmarks(false);
    setBookmarkTarget(null);
    setMenuMsg(null);

    if (openChat) {
      openChat(newChat.id);
    }
  };

  const [picName, setPicName] = useState(null);
  /* the picture for a name said in a reply: one of the universe's own
     characters, one of your cards in this chat (in a universe's cast too),
     or a cast member */
  const picOf = (name) => {
    const n = String(name || "").trim().toLowerCase();
    if (n && n === userName.trim().toLowerCase() && persona?.avatar) return persona.avatar;
    const own = isUni ? universe?.characters.find((c) => c.name?.trim().toLowerCase() === n) : null;
    if (own?.avatar) return own.avatar;
    const card = [character, ...(isUni ? linkedCards(sc, data.characters, null) : linkedHere)].find((c) => c?.name?.trim().toLowerCase() === n);
    if (card) return card.avatar || null;
    const side = sc.cast.find((c) => c.name?.trim().toLowerCase() === n);
    /* a cast member without a picture of their own borrows the library card of the same name */
    const lib = data.characters.find((x) => x.avatar && x.name?.trim().toLowerCase() === n)?.avatar;
    return (side?.characterId ? data.characters.find((x) => x.id === side.characterId)?.avatar : null) || side?.avatar || lib || null;
  };
  const avatarFor = (m) => {
    if (m.role === "system") return { src: null, name: m.speaker || "Narrator", isSystem: true };
    if (m.role === "user") return { src: null, name: userName };
    /* one of your characters, by id (a reply they led, or from a chat that
       was once a group chat), while the card exists */
    const own = m.speakerId ? data.characters.find((x) => x.id === m.speakerId) : null;
    if (own) return { src: own.avatar, name: own.name };
    if (isUni) {
      const c = universe?.characters.find((x) => x.name === m.speaker);
      if (c) return { src: c.avatar, name: c.name };
      return { src: universe?.avatar, name: universe?.name || "?" };
    }
    /* a side character who was given the reply */
    if (m.speaker && m.speaker !== character?.name) {
      const side = sc.cast.find((c) => c.name?.toLowerCase() === m.speaker?.toLowerCase());
      const card = side?.characterId ? data.characters.find((x) => x.id === side.characterId) : null;
      return { src: card?.avatar || side?.avatar || null, name: m.speaker };
    }
    return { src: character?.avatar, name: character?.name || "?" };
  };

  /* `swipeOf`: write a new version of that reply rather than a new reply.
     It is always the last message by the time this runs, and `history` is
     everything before it. */
  /* the lead is for one reply: it goes with the next one that starts */
  const generate = (history, opts = {}) => {
    /* a lead passed in (Go here: the narration) wins over the strip's pick */
    const next = startReply({ getData, update, chatId, history, opts: { ...(lead ? { lead } : {}), ...opts } });
    if (lead) setLead(null);
    return next;
  };
  const runNotes = (messages, opts) => startChatSide({ getData, update, chatId, messages, opts });
  /* the phone: a tick asked for after the persona's own actions, debounced
     (usePhoneTick), and what is new on it for the composer's button */
  const phoneTick = usePhoneTick({ chatId, getData, update });
  /* nothing on the phone runs by itself on open or mount: its first fill is
     the setup, which the person starts from the phone (SetupCard) */
  /* the phone switched off for every chat in Settings: as if off here, and no button */
  const phoneFeature = data.settings.phoneOn !== false;
  const phoneLevel = phoneFeature ? handsetOf(chat).level : "off";
  /* the link between the story and the phone: under each message, what
     landed on the phone with it ("phone · 2 posts · text from Mia"), from
     the items hung on that message; the newest shows "updating" while the
     phone's job runs */
  const phoneBusy = usePhoneBusy(chatId);
  const phoneChips = useMemo(() => {
    if (phoneLevel === "off") return null;
    const h = handsetOf(chat);
    const v = visiblePhone(h, chat.messages);
    const { nameOf } = phoneAccounts({ chat, character, ensemble, universe, userName });
    const at = new Map();
    const of = (id) => { if (!at.has(id)) at.set(id, { posts: 0, from: [] }); return at.get(id); };
    for (const p of v.posts) if (p.by !== YOU && p.kind !== "repost" && p.anchor?.id) of(p.anchor.id).posts++;
    for (const x of v.stories) if (x.by !== YOU && x.anchor?.id) of(x.anchor.id).posts++;
    for (const [key, lines] of Object.entries(v.threads)) {
      for (const l of lines) {
        if (l.from === YOU || !l.anchor?.id) continue;
        const name = nameOf(key);
        const e = of(l.anchor.id);
        if (!e.from.includes(name)) e.from.push(name);
      }
    }
    const out = new Map();
    for (const [id, e] of at) {
      const parts = [e.posts && `${e.posts} post${e.posts > 1 ? "s" : ""}`, e.from.length && `text from ${e.from.slice(0, 2).join(", ")}${e.from.length > 2 ? " +" : ""}`].filter(Boolean);
      if (parts.length) out.set(id, ["phone", ...parts].join(" · "));
    }
    return out;
  }, [chat.handset, chat.messages, phoneLevel, character, ensemble, universe, userName]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Play (a universe played like a story game, play.js): the persona's
     state, folded from the visible messages, for the strip's chip and sheet */
  const playing = isUni && playOf(universe).on;
  const gameState = useMemo(() => (playing ? playState(universe, chat.messages, { edits: chat.playEdits, you: userName }) : null), [playing, universe, chat.messages, chat.playEdits, userName]);
  const stateNow = () => playState(universe, chatRef.current.messages, { edits: chatRef.current.playEdits, you: userName });
  /* the universe's numbers, read from its card once when none are set (replyJob setupPlay) */
  const playMade = playing && playOf(universe).made;
  useEffect(() => {
    if (playing && !playMade) startChatSide({ getData, update, chatId, kind: "play" });
  }, [playing, playMade, chatId]); // eslint-disable-line react-hooks/exhaustive-deps
  /* everyone with numbers, for the menu's Stats tab: the persona first */
  const statsPeople = useMemo(() => {
    if (!gameState) return [];
    const seen = new Set();
    return [
      { name: userName, src: persona?.avatar || null, you: true },
      ...(universe?.characters || []).map((c) => ({ name: c.name, src: c.avatar || null })),
      ...gameState.cast.map((c) => ({ name: c.name, src: null })),
    ].filter((p) => p.name && !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase()));
  }, [gameState, universe, userName, persona?.avatar]);
  /* the play area's cards (the newest reply's open moves) and the World tab's news */
  const playTurn = useMemo(() => (isUni ? playTurnId(chat.messages) : null), [isUni, chat.messages]);
  /* a waiting pick belongs to the newest reply; a newer one drops it */
  useEffect(() => { if (pick && pick.mid !== playTurn) setPick(null); }, [playTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  const hubOpen = useMemo(() => (isUni ? openPlays(chat.messages) : null), [isUni, chat.messages]);
  const hubNews = useMemo(() => (isUni ? playNews(chat.messages, 6) : []), [isUni, chat.messages]);
  /* a card answers once, however fast it is tapped */
  const playedNow = useRef(new Map());
  const firstPlay = (m, key) => {
    const k = `${m.id}:${key}`;
    if (m.played?.[key] != null || Date.now() - (playedNow.current.get(k) || 0) < 5000) return false;
    playedNow.current.set(k, Date.now());
    return true;
  };
  /* a game card answered: its choice kept on its message */
  const markPlayed = (id, key, value) => patchChatWith((c) => ({
    ...c, messages: c.messages.map((x) => (x.id === id ? { ...x, played: { ...(x.played || {}), [key]: value } } : x)),
  }));
  /* a new message's in-world stamp, once the phone is set up (any level) */
  const stampOf = (role) => {
    const wt = messageStamp(getData().chats.find((c) => c.id === chatId), role);
    return wt != null ? { wt } : {};
  };
  /* on at the new-chat default when that is a level, else Light; then open */
  const turnPhoneOn = () => {
    const def = data.settings?.phoneDefault;
    const lvl = ["light", "lively"].includes(def) ? def : "light";
    patchChatWith((c) => ({ ...c, handset: setLevel(handsetOf(c), lvl) }));
    setShowPhone(true);
  };
  const phoneUnread = useMemo(() => phoneUnreadOf(chat.handset, chat.messages, { userName }).total, [chat.handset, chat.messages, userName]);
  const describeMember = (member, messages) => startChatSide({ getData, update, chatId, kind: "describe", member, messages });
  const scanning = useActivity(a => a.some(j => j.owner.chatId === chatId && j.kind === "scan" && j.status === "running"));
  const patchScope = fn => patchChatWith(c => ({ ...c, scope: fn(scopeOf(c)) }));
  useEffect(() => {
    if (scopeActive && !sc.cardScanned) startChatSide({ getData, update, chatId, kind: "scan" });
  }, [scopeActive, sc.cardScanned, chatId]);

  /* with "Draw pictures for new people" on: one small picture at a time, once per person */
  const picBusy = useRef(false);
  const autoPicReady = scopeActive && castPicReady(data.settings);
  const nextPic = autoPicReady ? needsCastPic(sc.cast) : null;
  useEffect(() => {
    if (!nextPic || picBusy.current) return;
    picBusy.current = true;
    const { id } = nextPic;
    patchScope((x) => ({ ...x, cast: x.cast.map((c) => (c.id === id ? { ...c, picTried: true } : c)) }));
    makeCastPic(getData().settings, nextPic, chatId).then((avatar) => {
      if (avatar) patchScope((x) => ({ ...x, cast: x.cast.map((c) => (c.id === id && !c.avatar ? { ...c, avatar } : c)) }));
    }).finally(() => { picBusy.current = false; });
  }, [nextPic?.id, chatId]); // eslint-disable-line react-hooks/exhaustive-deps

  /* added by tapping a suggestion, or by name in the Scope sheet */
  const addToScope = (name) => {
    const n = String(name || "").trim();
    if (!n || [...sc.cast.map((c) => c.name), ...leadNames(leads)].some((x) => x.toLowerCase() === n.toLowerCase())) return;
    const m = castMember({ id: uid(), name: n });
    patchScope((x) => ({ ...x, cast: [...x.cast, m], dismissed: x.dismissed.filter((d) => d.toLowerCase() !== n.toLowerCase()) }));
    if (!scopeBusy.current) {
      scopeBusy.current = true;
      describeMember(m, chat.messages).finally(() => { scopeBusy.current = false; });
    }
  };

  /* ---------- Image Generation Subsystem ---------- */
  const openImageGen = (opts = {}) => {
    if (typeof opts?.customPrompt === "string" && opts.customPrompt.trim()) {
      setImageGenPrompt(opts.customPrompt.trim());
    } else {
      const targetMsg = opts?.msg || (chatRef.current?.messages?.length ? chatRef.current.messages[chatRef.current.messages.length - 1] : null);
      const sceneText = cleanNote(chatRef.current?.sceneTracker || chatRef.current?.scene?.text || "");
      const autoPrompt = buildSceneVisualPrompt({
        character,
        scene: sceneText,
        messageText: targetMsg?.content || "",
        universe,
      });
      setImageGenPrompt(autoPrompt);
    }
    setImageGenOpen(true);
  };

  const handleSendImageToChat = (imageUrl, promptText) => {
    const newMsg = {
      id: uid(),
      role: "system",
      content: promptText ? `*Visualized Scene: ${promptText}*` : "*Visualized Scene*",
      image: imageUrl,
      speaker: "Scene Art",
      at: Date.now(),
      ...stampOf("user"),
    };
    commit([...chatRef.current.messages, newMsg]);
    setImageGenOpen(false);
  };

  const handleSetBackdrop = (imageUrl) => {
    const currentBgs = bgListOf(theme);
    const newBg = { id: uid(), image: imageUrl, opacity: 0.6, scale: 1, nx: 0.5, ny: 0.5 };
    saveTheme({
      ...theme,
      bg: newBg,
      bgs: [newBg, ...currentBgs.filter((b) => b.image !== imageUrl)],
    });
    setImageGenOpen(false);
  };

  const handleSaveImageGenSettings = (patch) => {
    update((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        imageGen: {
          ...(prev.settings?.imageGen || {}),
          ...patch,
        },
      },
    }));
  };

  /* one of the chat's variables set, or removed with null */
  const setVar = (k, v) => patchChatWith((c) => {
    const vars = { ...(c.vars || {}), [k]: v };
    if (v == null) delete vars[k];
    return { ...c, vars };
  });

  /* ---------- Interactive Slash Commands ---------- */
  const handleSlashCommand = (cmdText) => {
    const parsed = parseSlashCommand(cmdText);
    if (!parsed.name) return;

    executeSlashCommand(parsed, {
      chat: chatRef.current,
      messages: chatRef.current.messages,
      vars: chatRef.current.vars || {},
      thinking: thinkingOn(data.settings),
      notePresets: data.settings.authorNotePresets || [],
      onLoadNotePreset: ({ text }) => {
        patchChatWith((c) => ({ ...c, authorsNote: { ...(c.authorsNote || DEFAULT_AUTHORS_NOTE), text } }));
      },
      onImagine: (prompt) => {
        openImageGen({ customPrompt: prompt });
      },
      onSystemMessage: (content) => {
        const sysMsg = {
          id: uid(),
          role: "system",
          speaker: "System",
          content,
          at: Date.now(),
          ...stampOf("user"),
        };
        const history = [...chatRef.current.messages, sysMsg];
        commit(history);
    setSendTick((n) => n + 1);
      },
      onSendAs: (speaker, message) => {
        const isSys = speaker.toLowerCase() === "narrator" || speaker.toLowerCase() === "system";
        sendText(message, {
          sendAs: {
            type: isSys ? "system" : "character",
            name: speaker,
            id: null,
          },
          lockSendAs: false,
        });
      },
      onImpersonate: (guidance) => {
        impersonateUser(guidance);
      },
      onContinue: () => {
        continueScene();
      },
      onUpdateNote: (noteText) => {
        patchChatWith((c) => ({
          ...c,
          authorsNote: {
            ...(c.authorsNote || DEFAULT_AUTHORS_NOTE),
            text: noteText,
          },
        }));
      },
      onSetVar: setVar,
      onToggleThinking: (nextState) => {
        setSettings((s) => withThinking(s, nextState));
      },
      onClear: () => {
        setConfirm({
          title: "Clear conversation",
          body: "Are you sure you want to clear all messages in this chat?",
          run: () => {
            changeWithUndo("Chat cleared", (c) => withMessages(c, []));
        setSendTick((n) => n + 1);
          },
        });
      },
      onBranch: (branchName) => handleBranch(chatRef.current.messages.at(-1), branchName),
    });
  };

  const sendText = async (text, customOpts = {}) => {
    // Stop removes the activity before its partial reply finishes saving.
    await waitForReply(chatId);
    if (isSlashCommand(text)) {
      handleSlashCommand(text);
      return;
    }
    const currentSendAs = customOpts.sendAs || sendAs;
    const isSystem = currentSendAs.type === "system";
    const isChar = currentSendAs.type === "character" || currentSendAs.type === "cast";

    const varsNow = chatRef.current.vars || {}, vars = { ...varsNow };
    const macroed = text ? runMacros(text, { vars, user: userName, char: charLabel }) : "";
    /* a preset's scripts that rewrite your message as it is saved (tavern.js), as SillyTavern runs them on send */
    const evaluated = !isSystem && !isChar ? applyRegex(macroed, chatRegex(genParams(data.settings), character, "saved"), "user", 0, { user: userName, char: charLabel }) : macroed;

    const varsMoved = varDiff(varsNow, vars);

    const newMsg = {
      id: uid(),
      role: isSystem ? "system" : isChar ? "assistant" : "user",
      content: evaluated,
      at: Date.now(),
      ...stampOf(isChar ? "assistant" : "user"),
      ...(isSystem ? { speaker: "Narrator" } : {}),
      ...(isChar && currentSendAs.name ? { speaker: currentSendAs.name } : {}),
      ...(isChar && currentSendAs.id ? { speakerId: currentSendAs.id } : {}),
      ...(customOpts.images?.length ? { images: customOpts.images } : {}),
      /* what it gives or takes (a game's result: play.js effectsOf) */
      ...(customOpts.play?.length ? { play: customOpts.play } : {}),
      /* a game's result, drawn as a check or a cross (MessageRow.jsx Outcome) */
      ...(customOpts.outcome ? { outcome: customOpts.outcome } : {}),
      ...(varsMoved ? { varDiff: varsMoved } : {}),
    };

    const history = [...(getData().chats.find(c => c.id === chatId)?.messages || []), newMsg];
    patchChatWith(c => ({ ...c, ...(varsMoved ? { vars } : {}), messages: [...c.messages, newMsg], updatedAt: Date.now() }));
    setSendTick((n) => n + 1);

    if (currentSendAs.type !== "user" && !currentSendAs.lock && !customOpts.lockSendAs) {
      setSendAs({ type: "user", id: null, name: "", lock: false });
    }

    /* `reply`: one-off options for the reply that follows (Go here) */
    generate(history, customOpts.reply);
  };
  const sendRef = useRef(null);
  sendRef.current = sendText;
  useEffect(() => {
    if (!replyJob && queuedSend.current) {
      const queued = queuedSend.current;
      queuedSend.current = null;
      waitForReply(chatId).then(() => sendRef.current?.(queued.text, { images: queued.images })).catch((e) => {
        console.warn("Queued message was not sent", e);
        showToast("Your queued message was not sent.", { tone: "warn" });
      });
    }
  }, [replyStream]);

  /* Impersonate: generate the next turn as the user persona */
  const impersonateUser = (customPrompt) => {
    if (streaming || impersonating) return;
    const guidance = typeof customPrompt === "string" ? customPrompt : composerRef.current?.getDraft() || "";
    return startReply({ getData, update, chatId, kind: "impersonate", opts: { guidance } });
  };

  /* Quick replies action handler */
  const handleQuickReply = (qr) => {
    if (qr.mode === "action") {
      if (qr.action === "impersonate") impersonateUser();
      else if (qr.action === "continue") continueScene();
      else if (qr.action === "authorsNote" || qr.action === "note") setShowNotes(true);
      return;
    }
    const evaluated = runMacros(qr.text || qr.label, { vars: chatRef.current.vars || {}, user: userName, char: charLabel });
    if (qr.mode === "insert") {
      composerRef.current?.setDraft((prev) => (prev ? prev + " " + evaluated : evaluated));
    } else {
      sendText(evaluated);
    }
  };

  /* a picked choice sent, with whatever else was written beside it */
  const sendPick = (p, extra = "", images) => {
    if (!firstPlay({ id: p.mid, played: null }, p.key)) return;
    markPlayed(p.mid, p.key, p.text);
    if (p.remember) showToast(p.remember);
    const said = p.silent ? `*${userName} says nothing.*` : p.text;
    const what = p.part.kind === "actions" ? `${userName} does this` : p.silent ? `${userName} hesitated and let the moment pass` : `${userName} chose this at the decision point${p.part.title ? ` (${p.part.title})` : ""}`;
    const talk = extra ? ` and then says or adds what follows in the same message` : "";
    void sendText(extra ? `${said}

${extra}` : said, {
      images,
      sendAs: { type: "user", id: null, name: "" },
      reply: { instruction: `${what}${talk}. Play out what follows; the people present react, and it shapes what comes later.${gameNote()}` },
    });
    setPick(null);
  };
  /* test switch: the next reply has to hold a playable game */
  const gameNote = () => {
    if (!forceGame) return "";
    setForceGame(false);
    return " This reply must end with a <game verb title stakes/> attempt that fits the scene right now.";
  };

  /* what the message box hands over: already trimmed, and the box has
     already been cleared */
  const send = (text, imagesToSend) => {
    if (streaming) {
      /* With Scope on you can step in at any moment: the reply being written
         is stopped and kept, and yours goes straight after it. */
      if (scopeActive) { queuedSend.current = { text, images: imagesToSend }; stopAll(); }
      return;
    }
    if (pick) { sendPick(pick, text, imagesToSend); return; }
    const note = gameNote();
    sendText(text, { images: imagesToSend, ...(note ? { reply: { instruction: note.trim() } } : {}) });
  };

  /* continue button: generates the next reply with no input from you */
  const continueScene = () => {
    if (streaming || chat.messages.length === 0) return;
    generate(chat.messages, { continueScene: true });
  };

  /* Continue a reply: the model carries on from where it stopped and the
     text is added to the same bubble. The stream bubble stays hidden; the
     message itself grows. */
  const continueMessage = msg => startReply({ getData, update, chatId, kind: "continue", opts: { message: msg } });

  const stopAll = () => {
    cancelWhere(j => j.owner.chatId === chatId);
    stopSpeech();
    setSpeakingMsgId(null);
  };

  const toggleSpeak = (m) => {
    if (speakingMsgId === m.id) {
      stopSpeech();
      setSpeakingMsgId(null);
    } else {
      stopSpeech();
      speak(m.content, {
        ...speechOptions(data.settings?.voice || {}, data.settings?.providers || []),
        onStart: () => setSpeakingMsgId(m.id),
        onEnd: () => setSpeakingMsgId((cur) => (cur === m.id ? null : cur)),
        onError: (err) => {
          setSpeakingMsgId((cur) => (cur === m.id ? null : cur));
          showToast(speechProblem(err), { tone: "warn" });
        },
      });
    }
  };


  /* "Try again" repeats the request that failed — a new version of a reply
     stays a new version, rather than turning into a reply after it. */
  const retry = () => {
    const failed = activity.get().findLast(j => j.owner.chatId === chatId && j.kind === "reply" && j.status === "error");
    const run = retryRun(chat.lastErrorRetry || failed?.stream?.get(), chat.messages);
    if (run && (run.kind !== "generate" || run.fresh)) {
      return startReply({ getData, update, chatId, kind: run.kind, history: run.history, opts: run.opts });
    }
    else generate(chat.messages);
  };

  /* message menu actions. Regenerating further up forks the chat there;
     editing and deleting one message no longer touch the rest. */
  const idxOf = (msg) => chat.messages.findIndex((m) => m.id === msg.id);
  const belowCount = (msg) => chat.messages.length - idxOf(msg) - 1;

  const withForkWarning = (msg, actionLabel, run) => {
    const below = belowCount(msg);
    if (below > 0) {
      setConfirm({
        title: actionLabel,
        body: `This is not the last message. Doing this here will delete the ${below} message${below > 1 ? "s" : ""} below it. Continue?`,
        run,
      });
    } else run();
  };

  /* A regenerated reply is a new version of it (see swipes.js): the old one
     stays a swipe away. Further up the chat, everything below has to go
     first, because it answered the version being replaced. */
  const doRegenerate = (msg, instruction) => {
    const i = idxOf(msg);
    /* the menu may have been opened before the reply began */
    if (i < 0 || streaming) return;
    const current = chat.messages[i];
    const history = chat.messages.slice(0, i);
    const below = belowCount(msg);
    if (below) changeWithUndo(`${below} message${below > 1 ? "s" : ""} deleted`, (c) => withMessages(c, [...history, current]));
    generate(history, { swipeOf: current, ...(instruction ? { instruction } : {}) });
  };

  /* An edit changes that one message, in place. Nothing below it is touched:
     fixing a typo forty messages up used to cost the forty messages. */
  const doEdit = (msg, text) => {
    changeWithUndo("Message edited", (c) => withMessages(c, c.messages.map((m) => (m.id === msg.id ? { ...editMessage(m, text), editedAt: Date.now() } : m))));
  };

  /* ---------- swipes ----------

     On the newest reply: the arrows under it. Back shows the previous version; forward shows the next, and past
     the last one writes a new one. Not on an untouched opening, which has
     its own picker for the card's scenarios. */
  const showVersion = (msg, i) => commit(chat.messages.map((m) => (m.id === msg.id ? showSwipe(m, i) : m)));
  const swipeBack = (msg) => {
    const k = swipeIndex(msg);
    if (k > 0) showVersion(msg, k - 1);
  };
  const swipeForward = (msg) => {
    const k = swipeIndex(msg);
    if (k < swipeList(msg).length - 1) showVersion(msg, k + 1);
    else doRegenerate(msg);
  };
  const versionsMsg = versionsId ? chat.messages.find((m) => m.id === versionsId) : null;

  /* Hidden from the AI: kept and shown (dimmed), never sent, summarised or
     scanned for lore (prompt.js, memory.js, lore.js). */
  const toggleHidden = (msg) => patchChatWith((c) => ({
    ...c,
    updatedAt: Date.now(),
    messages: c.messages.map((m) => {
      if (m.id !== msg.id) return m;
      const { hidden, ...rest } = m;
      return hidden ? rest : { ...m, hidden: true };
    }),
  }));

  /* ---------- editing in place ----------

     Opening an edit is a state change on one bubble rather than a sheet, and
     saving it changes only that message. */
  /* `tap`: where a double tap landed and the bubble it landed on, when the
     edit came from one, so the cursor starts on that word and the bubble
     keeps its width. From a menu there is no tap; the cursor goes to the end. */
  const startEdit = (msg, tap = null) => {
    if (streaming) return;
    /* how far into the shown text the tap landed, so the cursor opens on
       that word (the editor maps it back onto the raw text) */
    let offset = null;
    if (tap?.el) {
      try {
        let range = document.caretRangeFromPoint?.(tap.x, tap.y) || null;
        if (!range && document.caretPositionFromPoint) {
          const p = document.caretPositionFromPoint(tap.x, tap.y);
          if (p) { range = document.createRange(); range.setStart(p.offsetNode, p.offset); }
        }
        if (range && tap.el.contains(range.startContainer)) {
          const before = document.createRange();
          before.selectNodeContents(tap.el);
          before.setEnd(range.startContainer, range.startOffset);
          offset = before.toString().length;
        }
      } catch { offset = null; }
    }
    setInlineEdit({ id: msg.id, at: offset != null ? { offset } : null });
  };

  /* `text` is what the bubble holds when Save is pressed; `changed` is false
     when nothing was touched, so opening an edit and confirming it is not
     an edit. */
  const savedEdit = useRef(null);
  const saveInlineEdit = (text, changed) => {
    /* the page and the editor both save on the way out: one edit is written once */
    if (!inlineEdit || savedEdit.current === inlineEdit) return;
    savedEdit.current = inlineEdit;
    const msg = chat.messages.find((m) => m.id === inlineEdit.id);
    const t = (text || "").trim();
    setInlineEdit(null);
    openEdit.current = null;
    if (!msg || !t || !changed || t === msg.content) return;
    doEdit(msg, t);
  };

  /* leaving the chat with a changed message still open saves it, as its Save does */
  const openEdit = useRef(null);
  const onEditInput = (e) => {
    const msg = inlineEdit && e.target.closest?.(".nv-msg-edit, .nv-edit-box") && chat.messages.find((m) => m.id === inlineEdit.id);
    if (!msg) return;
    const notes = notesOf(msg.content), text = e.target.value.trimEnd();
    openEdit.current = () => saveInlineEdit(notes ? `${text}\n\n${notes}` : text, text !== hideNotes(msg.content).trimEnd());
  };
  useEffect(() => () => openEdit.current?.(), [chatId]);

  /* ---------- gestures ----------

     Two taps on a bubble edit it; that is the only tap gesture. */
  const onBubbleTap = (m) => {
    if (streaming || inlineEdit) return;
    navigator.vibrate?.(8);
    startEdit(m, lastTap.current);
  };

  /* One counter for every bubble rather than one per message: a hook cannot
     live inside the map, and a shared counter is also more correct — tapping
     two different bubbles in quick succession is two first taps, not a double,
     which the target check below enforces. */
  const tapTarget = useRef(null);
  const countTap = useMultiTap({
    max: 2,
    onTap: () => { const m = tapTarget.current; if (m) onBubbleTap(m); },
  });
  const bubbleTap = (m) => (e) => {
    if (tapTarget.current?.id !== m.id) tapTarget.current = m;
    lastTap.current = { x: e.clientX, y: e.clientY, el: e.currentTarget };
    countTap(e);
  };

  /* A change to the messages that can be taken back for a few seconds. The
     undo puts the messages back as they were (lib/undo.js keeps anything
     that happened since), and the notes too unless they have moved on. */
  const changeWithUndo = (label, op) => {
    let before = null;
    let after = null;
    patchChatWith((c) => { before = c; after = op(c); return after; });
    undoToast(label, () => patchChatWith((c) => (!before || !after ? c : {
      ...c,
      messages: restoreList(c.messages, before.messages, after.messages),
      memory: c.memory === after.memory ? before.memory : c.memory,
      scene: c.scene === after.scene ? before.scene : c.scene,
      updatedAt: Date.now(),
    })));
  };

  /* the same change commit() makes, as a function of the chat */
  const withMessages = (c, messages) => ({
    ...c,
    messages,
    updatedAt: Date.now(),
    memory: keepIfCovered(c.memory, messages),
    scene: keepIfCovered(c.scene, messages),
  });

  /* Just this one message. A note that ended on it moves back one, and what
     the phone hung loose on it moves to the message before (keepPhoneOnDelete). */
  const doDelete = (msg) =>
    vanish(scrollerRef.current, new Set([msg.id]), () => changeWithUndo("Message deleted", (c0) => {
      const c = keepPhoneOnDelete(c0, msg.id);
      return {
        ...c,
        messages: c.messages.filter((m) => m.id !== msg.id),
        updatedAt: Date.now(),
        memory: afterDeleting(c.memory, c.messages, msg.id),
        scene: afterDeleting(c.scene, c.messages, msg.id),
      };
    }));

  /* This one and everything after it. */
  const doDeleteFrom = (msg) => {
    const n = belowCount(msg) + 1;
    const from = chat.messages.findIndex((m) => m.id === msg.id);
    vanish(scrollerRef.current, new Set(chat.messages.slice(from).map((m) => m.id)), () => changeWithUndo(`${n} messages deleted`, (c) => {
      const i = c.messages.findIndex((m) => m.id === msg.id);
      return i < 0 ? c : withMessages(c, c.messages.slice(0, i));
    }));
  };

  const copyText = (msg) => {
    try { navigator.clipboard?.writeText(hideNotes(msg.content)); } catch { /* no clipboard here */ }
    navigator.vibrate?.(8);
  };

  /* The long-press menu. The everyday actions are big tiles, the destructive
     ones tall rows at the bottom, set apart. */
  const menuActions = (msg) => {
    const below = belowCount(msg);
    const ai = msg.role === "assistant";
    const acts = [];
    /* the everyday ones, big, up top */
    acts.push({ icon: Copy, label: "Copy", primary: true, run: () => copyText(msg) });
    acts.push({ icon: Pencil, label: "Edit", primary: true, run: () => startEdit(msg) });
    if (ai && !streaming) {
      acts.push({
        icon: RefreshCw, label: "Regenerate", primary: true,
        run: () => withForkWarning(msg, "Regenerate", () => doRegenerate(msg)),
      });
    }
    /* then the rest, as a list */
    if (ai && !streaming) {
      acts.push({ icon: Wand2, label: "Regenerate with a note", sub: "say what to change", run: () => setRegenMsg({ msg, text: "" }) });
      acts.push({
        icon: Play, label: "Continue this reply", sub: "pick up where it stopped",
        run: () => continueMessage(msg),
      });
    }
    if (!streaming) {
      acts.push({ icon: FastForward, label: "Continue the story", sub: "a new reply without you writing", run: () => continueScene() });
    }
    if (ai && canSpeak(data.settings.voice, data.settings.providers)) {
      const on = speakingMsgId === msg.id;
      acts.push({ icon: on ? VolumeX : Volume2, label: on ? "Stop reading" : "Read aloud", run: () => toggleSpeak(msg) });
    }
    acts.push({
      icon: Languages,
      label: translations[msg.id] ? "Hide translation" : "Translate",
      run: () => toggleTranslate(msg),
    });
    acts.push({ icon: msg.hidden ? Eye : EyeOff, label: msg.hidden ? "Show to AI" : "Hide from AI", run: () => toggleHidden(msg) });
    acts.push({
      icon: BookMarked, label: "Bookmark",
      sub: "a checkpoint to jump back to or branch from",
      run: () => { setBookmarkTarget(msg); setShowBookmarks(true); },
    });
    acts.push({
      icon: GitBranch, label: "Branch from here",
      sub: "a new chat with everything up to this message",
      run: () => handleBranch(msg),
    });
    acts.push({
      icon: ImageIcon, label: "Picture this",
      sub: "make an image of this moment",
      run: () => openImageGen({ msg }),
    });
    const sent = ai && requestsOf(chatId).findLast((r) => r.replyId === msg.id);
    /* the text sent is only kept until Nova closes; what it took stays on the message */
    if (sent || msg.usage) acts.push({
      icon: FileText, label: sent ? "What was sent" : "Token use",
      sub: msg.usage && usageLine(msg.usage),
      run: () => { setSentOpen(sent?.id ?? null); setAbout("tokens"); },
    });
    /* and deleting, at the foot: what goes is spelled out on each */
    if (below > 0) {
      acts.push({
        icon: Trash2, label: "Delete only this message",
        sub: `The ${below} message${below > 1 ? "s" : ""} after it stay${below > 1 ? "" : "s"}.`,
        danger: true,
        run: () => doDelete(msg),
      });
      acts.push({
        icon: ListX, label: "Delete this and everything after",
        sub: `This message and the ${below} after it: ${below + 1} in all.`,
        danger: true,
        run: () =>
          setConfirm({
            title: "Delete this and everything after",
            body: `This deletes this message and the ${below} after it (${below + 1} in all). You can undo it right after.`,
            run: () => doDeleteFrom(msg),
          }),
      });
    } else {
      acts.push({ icon: Trash2, label: "Delete this message", danger: true, run: () => doDelete(msg) });
    }
    return acts;
  };

  /* the message itself at the top of its menu, so it is clear which one */
  const menuPreview = (msg) => (
    <div className="rounded-xl px-3.5 py-2.5" style={{ background: "var(--nv-control)", boxShadow: "inset 2px 0 0 var(--nv-ink)" }}>
      <p className="nv-sub mb-1">{msg.role === "user" ? userName || "You" : msg.speaker || charLabel || "Reply"}</p>
      <p className="text-[13px] leading-snug text-zinc-300 line-clamp-3 whitespace-pre-wrap break-words">{plainText(msg.content) || "(a picture)"}</p>
    </div>
  );

  /* labels shown on the composer buttons */
  const styleName = styleLabel(data.settings);
  /* a reply style that already keeps what Nova keeps (memory.js): asked once per chat and style */
  const overlapKey = `${data.settings.stylePreset}:${data.settings.customStyleId || ""}`;
  const overlap = useMemo(
    () => (chat?.memoryOff?.asked === overlapKey || conflictAsked === overlapKey || !chat?.messages?.length ? [] : memoryConflicts(genParams(data.settings), data.settings, chat)),
    [data.settings, chat?.memoryOff, chat?.messages?.length, overlapKey, conflictAsked],
  );
  const endpoint = useEndpointLabel(data.settings);
  const modelName = endpoint.label;

  /* the newest message carries an inline action row */
  const lastMsg = chat?.messages?.[chat.messages.length - 1] || null;

  /* ---------- opening scenarios ----------

     Swapping the opening is offered only while it is still the only message
     in the chat. That is exactly the window where nothing depends on it: once
     you have replied, the scene has been built on top of that opening and
     silently replacing its foundation would leave your own first message
     answering something that no longer happened.

     The choice is stored on the chat by id rather than by index, so editing
     the card and reordering its openings afterwards cannot slide an open chat
     onto a different one. */
  const greets = greetingsOf(isUni ? universe : character);
  const canPickGreeting =
    greets.length > 1 &&
    chat.messages.length === 1 &&
    chat.messages[0]?.role === "assistant" &&
    !streaming;
  const greetIdx = Math.max(0, greets.findIndex((g) => g.id === chat.greetingId));

  const pickGreeting = (i) => {
    const g = greets[i];
    if (!g) return;
    update({
      chats: data.chats.map((c) =>
        c.id === chat.id
          ? {
              ...c,
              greetingId: g.id,
              updatedAt: Date.now(),
              /* the message id is kept so React does not tear the bubble down
                 and replay its entry animation on every tap of the arrows */
              messages: [{ ...c.messages[0], role: "assistant", content: fillNames(g.text, isUni ? universe?.name : character?.name, userName), at: Date.now() }],
            }
          : c
      ),
    });
  };

  const greetLabel = (g, i) => g?.label?.trim() || `Opening ${i + 1}`;


  /* Who can lead a reply, as chips in the cast strip: the chat's own
     character, or in a universe its characters and the narration. The
     cast's own chips follow them. */
  const leadChips = isUni
    ? [
        { id: "narrator", name: "Narrator", narrator: true },
        ...(universe?.characters || []).map((c) => ({ id: c.id, name: c.name, avatar: c.avatar })),
      ]
    : character ? [{ id: character.id, name: character.name, avatar: character.avatar, characterId: character.id }] : [];
  const toggleLead = (who) => setLead((cur) => (cur?.id === who.id ? null : {
    id: who.id,
    ...(who.narrator ? { narrator: true } : { name: who.name }),
    ...(who.characterId ? { characterId: who.characterId } : {}),
  }));

  /* ---------- the World (a universe only) ----------
     The menu's World tab lists the places and where everyone is. */
  const worldBusy = streaming || impersonating;
  /* Go here: a narrator line in the chat (sent the way Send as Narrator
     sends one, so it is stored, undone and deleted like any message), then
     one ordinary reply, narrated, told to open on the arrival. No extra
     model call. */
  const goTo = (place) => {
    if (worldBusy || !place) return;
    setMenu(null);
    setLead(null);
    sendText(`*${userName} heads to ${place}.*`, {
      sendAs: { type: "system", name: "Narrator", id: null },
      lockSendAs: true,
      reply: {
        instruction: `Move the scene to ${place}: the arrival, who is there and what is going on there right now.`,
        lead: { id: "narrator", narrator: true },
      },
    });
  };

  /* Swipes live on the newest reply only, and not on an untouched opening,
     which has the scenario picker instead. */
  const canSwipe = (m) =>
    m.role === "assistant" &&
    m.id === lastMsg?.id &&
    !streaming &&
    !inlineEdit &&
    !(canPickGreeting && m.id === chat.messages[0]?.id);

  const bgs = castBgListOf(theme, ensemble);
  const hasBg = bgs.length > 0;
  const movingBg = bgs.some(b => b.animated || isVideo(b.image));
  const paint = chatAppearance(theme, { hasBackground: hasBg, moving: movingBg });
  const chatVars = { "--nv-chat-edge": paint.composerBorder, "--nv-chat-panel": paint.composerBg, "--nv-chat-control": paint.controlBg, "--nv-chat-blur": paint.composerBlur,
    /* the cards, stats and play area wear the reply bubble (Game.jsx cardStyle) */
    "--nv-chat-bubble": paint.aiBubbleBg, "--nv-chat-bubble-fg": paint.aiBubbleFg, "--nv-chat-bubble-edge": paint.bubbleBorder };
  /* Look → Skin in chats off ("dark" / "light") only takes the skin's
     background out from behind the chat: the page is a solid black or white
     one (index.css). The header, bubbles, buttons and message box wear the
     skin either way. */
  const { userBubbleBg, aiBubbleBg, userBubbleFg, aiBubbleFg, composerBg, composerBlur,
    composerBorder, bubbleBorder, bubbleSheen, glassEdge } = paint;

  /* Look & feel, editable without leaving the scene */
  const saveTheme = (next) => {
    if (isUni && universe) {
      update({ universes: data.universes.map((u) => (u.id === universe.id ? { ...u, theme: next } : u)) });
    } else if (character) {
      update({ characters: data.characters.map((c) => (c.id === character.id ? { ...c, theme: next } : c)) });
    }
  };

  /* ---------- what the rows are given ----------

     Rows are memoised (chat/MessageRow.jsx), so everything handed to them
     has to keep its identity until it really changes: the look as one
     object, and every action through one object that never changes. */

  /* A message's depth only matters to display scripts limited to a depth
     range. Past the deepest limit any rule sets, every depth renders the
     same, so it is capped there — otherwise each new message would change
     the depth of every bubble above it and re-render them all. */
  const deepestRule = useMemo(() => {
    let max = -1;
    for (const r of display) {
      if (r.minDepth != null) max = Math.max(max, r.minDepth);
      if (r.maxDepth != null) max = Math.max(max, r.maxDepth);
    }
    return max;
  }, [display]);
  const depthFor = (d) => (deepestRule < 0 ? 0 : Math.min(d, deepestRule + 1));

  const blurChips = false;
  const look = useMemo(
    () => ({ userBubbleBg, aiBubbleBg, userBubbleFg, aiBubbleFg, bubbleBorder, bubbleSheen, hasBg, blurChips, display }),
    /* the pictures beside each speaker are looked up from these, so a
       change of avatar has to reach the rows through here */
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userBubbleBg, aiBubbleBg, userBubbleFg, aiBubbleFg, bubbleBorder, bubbleSheen, hasBg, blurChips, display, character, universe, sc.cast, data.characters]
  );
  const composerLook = useMemo(
    () => ({ composerBg, composerBorder, composerBlur, glassEdge }),
    [composerBg, composerBorder, composerBlur, glassEdge]
  );

  const rowActions = useStableActions({
    longPress: (m) => longPress(() => setMenuMsg({ m })),
    tap: (m, e) => bubbleTap(m)(e),
    openMenu: (m, anchor) => setMenuMsg({ m, anchor }),
    copy: (m) => copyText(m),
    /* a chip or a phone card under a message: the phone, at that app when given */
    openPhone: (route) => setShowPhone(route && route.app ? route : true),
    /* a speaker's picture, for the voice blocks (StoryText) */
    picOf,
    /* a voice without a picture that is not one of your cards: its way to add one */
    castPic: (name) => {
      const n = String(name || "").trim().toLowerCase();
      if (!n || picOf(name) || [character, ...linkedHere].some((c) => c?.name?.trim().toLowerCase() === n)) return null;
      return () => setPicName(name);
    },
    /* Play (play.js), the game cards in a reply. Each marks the card played
       on its message (m.played[key]) and sends the persona's turn. */
    /* a pick waits in the message box (replacing any other) and goes with what you write; `now`: a timed
       choice that ran out is sent at once */
    playPick: (m, key, option, part, now = false) => {
      if (streaming) return;
      if (now) return sendPick({ mid: m.id, key, text: option.text, silent: !!option.silent, remember: option.remember, part });
      setPick({ mid: m.id, key, text: option.text, silent: !!option.silent, remember: option.remember, part });
      composerRef.current?.focus();
    },
    playQte: (m, key, won, part) => {
      if (streaming || !firstPlay(m, key)) return;
      markPlayed(m.id, key, won ? "won" : "lost");
      showToast(won ? `${part.label}: made it` : `${part.label}: too slow`, won ? {} : { tone: "warn" });
      void sendText(won ? `*${userName} makes it.*` : `*${userName} doesn't make it in time.*`, {
        sendAs: { type: "user", id: null, name: "" },
        reply: { instruction: `${userName} ${won ? "succeeded at" : "failed"} the quick-time event "${part.label}". Play out the result.` },
      });
    },
    /* a game finished (Game.jsx): its card marked, what it gave or took
       (the tag's win or lose, and what the game changed as it went) on the
       persona's line, and that line sent as their turn. `won`: true, false
       or null for an ending that is neither. */
    playGame: (m, key, won, part, result = {}) => {
      if (streaming || !firstPlay(m, key)) return;
      markPlayed(m.id, key, won === true ? "won" : won === false ? "lost" : "mixed");
      const effects = gameEffects(part, won, result.changes);
      const name = part.title || "the game";
      const said = (result.said || []).filter(Boolean).join("; ");
      const ending = String(result.ending || "").trim();
      const notes = (result.notes || []).filter(Boolean).slice(0, 8);
      const how = said ? ` (${said})` : "";
      const verb = won === true ? "succeeds" : won === false ? "fails" : "comes out of";
      const moved = effects.map((e) => `${e.who ? `${e.who}'s` : `${userName}'s`} ${e.thing} ${e.n > 0 ? "+" : ""}${e.n}`);
      /* the result stands, and the next reply has to feel it */
      const weight = won === true
        ? `The win is real: ${userName} gets what they went for, and the scene turns in their favour in a way that lasts (an advantage, an opening, someone's respect or fear).`
        : won === false
          ? `The failure is real and stands: it costs ${userName} something right now (hurt, a loss, exposure, a door closing, someone's trust) and the scene turns against them. No softened failure, no second try handed over, no rescue out of nowhere.`
          : `It ended neither won nor lost: play out exactly the mix it left, what ${userName} got and what it cost.`;
      const detail = [
        ending && `The ending reached: "${ending}".`,
        notes.length && `What happened in it, which the people present saw and react to: ${notes.join("; ")}.`,
        moved.length && `It changed: ${moved.join(", ")}; these are already counted, show them in the story.`,
      ].filter(Boolean).join(" ");
      void sendText(`*${userName} ${verb} ${name}${ending ? `: ${ending}` : ""}${how}.*`, {
        sendAs: { type: "user", id: null, name: "" },
        play: effects,
        outcome: { won: won === true ? true : won === false ? false : null, title: name, ...(said ? { said } : {}), ...(ending ? { ending } : {}), ...(notes.length ? { notes } : {}), mid: m.id, key },
        reply: { instruction: `${userName} ${won === true ? "succeeded at" : won === false ? "failed" : "finished"} "${name}"${how}. ${detail} ${weight} Open on the consequence, carry it forward in later replies, and play out what follows; never write ${userName}'s reaction.` },
      });
    },
    /* an attempt's game, designed for the scene (replyJob designGame); `again`: the plain one is replaced */
    designGame: (m, key, again = false) => {
      if (again) patchChatWith((c) => ({ ...c, messages: c.messages.map((x) => (x.id === m.id && x.games?.[key] ? { ...x, games: Object.fromEntries(Object.entries(x.games).filter(([k]) => k !== key)) } : x)) }));
      void startChatSide({ getData, update, chatId, kind: "game", opts: { mid: m.id, key, again } });
    },
    /* an attempt left to the story: the next reply decides it, fairly */
    playStory: (m, key, part) => {
      if (streaming || !firstPlay(m, key)) return;
      markPlayed(m.id, key, "story");
      void sendText(`*${userName} goes for it${part.title ? `: ${part.title}` : ""}.*`, {
        sendAs: { type: "user", id: null, name: "" },
        reply: { instruction: `${userName} attempts "${part.title || "it"}"${part.stakes ? ` (at stake: ${part.stakes})` : ""} without a game. Decide how it goes from the story so far and everyone's numbers, as fairly as a die would: it can fail, and failing costs something. Open on the result, play out what follows, and move numbers with <gain> and <lose> as it earns; never write ${userName}'s reaction.` },
      });
    },
    /* the people a game may show (the persona first) and the persona's name */
    gameCast: () => {
      const names = [userName, ...(isUni ? universe?.characters || [] : [character]).map((c) => c?.name), ...sc.cast.map((c) => c.name)];
      const seen = new Set();
      return names.map((n) => String(n || "").trim()).filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).map((name) => ({ name, src: picOf(name) }));
    },
    you: () => userName,
    /* everyone's numbers, for a game to read (N.stat) */
    gameStats: () => (playing ? gameStats(stateNow()) : null),
    /* a finished game again, just to watch or play: the reply's game part with its spec, or null */
    gamePart: (o) => {
      const src = o?.mid && chatRef.current.messages.find((x) => x.id === o.mid);
      const part = src && storyParts(src.content).find((p) => p.type === "game" && p.key === o.key);
      return part ? { ...part, spec: src.games?.[o.key] || null } : null;
    },
    /* a tap on someone's picture in a played universe: their numbers */
    openStats: (name) => (playing ? () => setMenu({ tab: "stats", who: name || "" }) : null),
    /* a purchase: one narrator line carrying the cost and the item, no reply */
    playBuy: (m, part, item) => {
      if (streaming) return;
      const state = stateNow();
      const currency = part.currency || state.currency?.name || "";
      if (item.price > 0 && currency && haveOf(state, currency) < item.price) { showToast(`Not enough ${currency}`, { tone: "warn" }); return; }
      const effects = [...(item.price > 0 && currency ? [{ thing: currency, n: -item.price }] : []), { thing: item.name, n: 1 }];
      const line = { id: uid(), role: "system", speaker: "Narrator", at: Date.now(), play: effects,
        content: `*${userName} buys ${item.name}${item.price > 0 && currency ? ` for ${item.price} ${currency}` : ""}${part.name ? ` at ${part.name}` : ""}.*` };
      patchChatWith((c) => ({ ...c, messages: [...c.messages, line], updatedAt: Date.now() }));
      showToast(`${item.name} · ${item.price > 0 && currency ? `−${item.price} ${currency}` : "free"}`);
    },
    saveEdit: saveInlineEdit,
    cancelEdit: () => { openEdit.current = null; setInlineEdit(null); },
    toggleTranslate,
    preview: (url) => setLightboxUrl(url),
    pickGreeting,
    showGreetings: () => setShowGreetings(true),
    swipeBack,
    swipeForward,
    showVersions: (m) => setVersionsId(m.id),
    regenerate: (m) => withForkWarning(m, "Regenerate", () => doRegenerate(m)),
    edit: (m) => startEdit(m),
  });

  const composerActions = useStableActions({
    send,
    /* typing is stepping in: the scene stops playing on its own */
    resetSendAs: () => setSendAs({ type: "user", id: null, name: "", lock: false }),
    toggleGame: () => setForceGame((v) => !v),
    openModel: (anchor) => setShowModelPick(anchor),
    openStyle: (anchor) => setShowStyle(anchor),
    openMenu: (anchor) => setShowComposerMenu(anchor || true),
    stop: stopAll,
    continueScene,
  });


  const openPeople = () => (isUni ? setMenu({ tab: "cast" }) : setShowScope(true));
  const openPhone = (e) => (phoneLevel === "off" ? setPhoneOffMenu(e?.currentTarget || true) : setShowPhone((v) => !v));
  const openFind = () => { closeAbout(); setFinding(true); };

  /* Nova Scope's sheet: alone, or bare as a universe menu's Cast tab */
  const scopeSheet = (bare) => (
    <ScopeSheet
          bare={bare}
          scope={sc}
          kind={isUni ? "universe" : "card"}
          leads={leads}
          characters={data.characters}
          suggestions={castCandidates}
          describing={describing}
          sceneOn={data.settings.sceneEvery > 0}
          scanning={scanning}
          newChats={data.settings.scopeDefault || "off"}
          onNewChats={(mode) => update((d) => ({ ...d, settings: { ...d.settings, scopeDefault: mode } }))}
          onClose={() => { setShowScope(false); setMenu(null); }}
          /* switching on from off reads the card again */
          onChange={(patch) => patchScope((x) => ({
            ...x, ...patch,
            ...(patch.mode && patch.mode !== "off" && x.mode === "off" ? { cardScanned: false } : {}),
          }))}
          onAdd={addToScope}
          onAddCharacter={(c) =>
            patchScope((x) => (x.cast.some((m) => m.characterId === c.id) ? x : {
              ...x,
              /* linked: the whole card is sent, so no description is kept */
              cast: [...x.cast, castMember({ id: uid(), name: c.name, characterId: c.id })],
            }))
          }
          settings={data.settings}
          onAutoPics={(on) => update((d) => ({ ...d, settings: { ...d.settings, autoCastPics: on } }))}
          onEdit={(id, patch) => patchScope((x) => ({ ...x, cast: x.cast.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))}
          onRemove={(m) => patchScope((x) => ({
            ...x,
            cast: x.cast.filter((c) => c.id !== m.id),
            dismissed: m.characterId ? x.dismissed : [...x.dismissed, m.name],
          }))}
          onRedescribe={(m) => {
            if (scopeBusy.current) return;
            scopeBusy.current = true;
            patchScope((x) => ({ ...x, cast: x.cast.map((c) => (c.id === m.id ? { ...c, description: "" } : c)) }));
            describeMember({ ...m, description: "" }, chat.messages).finally(() => { scopeBusy.current = false; });
          }}
        />
  );
  const worldMenu = () => (
      <UniverseMenu
        tab={menu.tab}
        onTab={(tab) => setMenu((m) => ({ ...m, tab }))}
        who={menu.who || ""}
        onWho={(who) => setMenu((m) => ({ ...m, who }))}
        title={universe?.name || "World"}
        userName={userName}
        playing={playing}
        state={gameState}
        people={statsPeople}
        onSaveStats={(name, edits) => {
          const you = !name || name.toLowerCase() === userName.toLowerCase();
          /* `at`: where the story stood, so later gains and losses add on top (play.js playState) */
          patchChatWith((c) => ({ ...c, playEdits: [...(c.playEdits || []), ...edits.map((e) => ({ ...e, ...(you ? {} : { who: name }), ...(c.messages.at(-1)?.id ? { at: c.messages.at(-1).id } : {}) }))] }));
        }}
        onAddStat={(name, value) => update((d) => ({
          ...d,
          universes: d.universes.map((u) => (u.id === universe.id ? { ...u, play: withStat(u.play, name, value, (u.characters || []).map((c) => c.name)) } : u)),
        }))}
        universe={universe}
        chat={chat}
        lead={lead}
        worldBusy={worldBusy}
        news={hubNews}
        /* a row sets that person as the next reply's lead (never unsets) */
        onLead={(c) => { if (lead?.id !== c.id) toggleLead({ id: c.id, name: c.name }); setMenu(null); }}
        onNarrate={() => toggleLead({ id: "narrator", name: "Narrator", narrator: true })}
        onGo={goTo}
        cast={scopeSheet(true)}
        onClose={() => setMenu(null)}
      />
  );

  /* the tabs of the chat's settings (ChatPanel), each drawn only while it is open */
  const people = { character, universe, ensemble, user: userName };
  const held = pinned(app.settings, pin);
  const aboutPages = {
    general: () => (
      <GeneralPage scene={sceneLine(chat.scene?.text)} onRename={() => tools.tools.rename(chat)} onExport={() => tools.tools.exportChat(chat)}>
      <PersonaTab
        personas={data.personas}
        current={chat.personaId || ""}
        username={userNameOf(data, chat, null)}
        onPick={(id) => (id ? patchChat({ personaId: id }) : setNaming(true))}
        /* the persona form, over this chat (App.jsx); saving or closing it comes back here */
        onEdit={(p) => onEdit?.("personas", p)}
        onNew={() => onEdit?.("personas", null, (saved) => patchChat({ personaId: saved.id }))}
        onRemove={(p) => removeWithUndo({ data, update, type: "personas", item: p })}
      />
      <section className="space-y-1 pt-4">
        <h3 className="nv-title">Only with {isUni ? universe?.name : character?.name}</h3>
        <div className="nv-panel-rows">
          <ToggleRow title="Own model" sub={modelName} on={held.model} onClick={() => update((d) => togglePin(d, chat, "model"))} />
          <ToggleRow title="Own instructions" sub={styleName} on={held.style} onClick={() => update((d) => togglePin(d, chat, "style"))} />
        </div>
      </section>
      </GeneralPage>
    ),
    style: () => (
      <div className="space-y-4">
        <p className="nv-sub">{held.style ? `Used only with ${isUni ? universe?.name : character?.name}.` : "Used in every chat."}</p>
        <StyleChips bare settings={data.settings} onChange={(next) => setSettings(() => next)} />
      </div>
    ),
    memory: () => (
      <MemoryPage
        chat={chat}
        settings={data.settings}
        busy={noteBusy}
        writer={modelName}
        onSave={(kind, text) =>
          patchChatWith((c) => {
            const note = c[kind] || {};
            const msgs = c.messages;
            /* A hand-written note needs an anchor to count as current. The
               story so far starts covering from the first message; the
               scene is as of the newest. */
            const anchor = msgs.some((m) => m.id === note.lastId)
              ? note.lastId
              : (kind === "memory" ? msgs[0] : msgs[msgs.length - 1])?.id;
            if (!text.trim()) return { ...c, [kind]: null };
            return {
              ...c,
              [kind]: kind === "memory"
                ? { summary: text.trim(), lastId: anchor, at: Date.now() }
                : { text: text.trim(), lastId: anchor, at: Date.now() },
            };
          })
        }
        onUpdate={(kind) => runNotes(chat.messages, kind === "memory" ? { forceMemory: true } : { forceScene: true })}
      />
    ),
    lore: () => (
      <LorePage
        chat={chat}
        people={people}
        settings={data.settings}
        books={books}
        allBooks={data.lorebooks || []}
        onToggleBook={(id) =>
          patchChatWith((c) => {
            const ids = c.lorebookIds || [];
            return { ...c, lorebookIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] };
          })
        }
      />
    ),
    bookmarks: () => (
      <BookmarksModal
        bare
        chat={chat}
        characterName={charLabel}
        onJump={(bm) => { closeAbout(); handleJump(bm); }}
        onBranch={(bm) => { closeAbout(); handleBranch(bm); }}
        onAddBookmark={handleAddBookmark}
        onDeleteBookmark={handleDeleteBookmark}
      />
    ),
    look: () => (
      <ThemeSection
        theme={isUni ? universe?.theme : character?.theme}
        onChange={saveTheme}
        bubbleScale={data.appearance?.bubbleScale}
        onBubbleScale={(bubbleScale) => update((d) => ({ ...d, appearance: { ...d.appearance, bubbleScale } }))}
      />
    ),
    tokens: () => (
      <div className="space-y-6">
        <TokensPage breakdown={tokenBreakdown} historyBudget={tokenMax} />
        <SpentLine messages={chat.messages} />
        <RequestsPage chatId={chatId} open={sentOpen} onOpen={setSentOpen} />
      </div>
    ),
    ...(about && hasVariables(chat) ? { vars: () => <VariablesPage chat={chat} onSet={setVar} /> } : {}),
  };
  /* the whole screen in the light of who it is with: of several, who spoke last */
  const lastVoice = !isUni && castPeople.length > 1 && chat.messages.findLast((m) => m.role === "assistant" && m.speaker);
  const light = lit(useLight((lastVoice && picOf(lastVoice.speaker)) || headerAvatar));

  const onDragOver = (e) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); };
  const onDrop = (e) => {
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    composerRef.current?.addFiles(files);
  };

  useCommands(() => [
    { id: "find", label: "Find in this chat", icon: Search, key: "mod+f", words: "search", run: openFind },
    { id: "newest", label: "Newest message", icon: ArrowDown, key: "End", menu: false, run: toNewest },
    { id: "panel", label: "Chat settings: memory, lorebooks, look", icon: SlidersHorizontal, key: "mod+i", words: "this panel instructions persona bookmarks", run: () => setAbout((on) => (on ? null : "general")) },
    ...(phoneFeature ? [{ id: "phone", label: "In-chat phone", icon: Smartphone, key: "mod+j", run: () => openPhone() }] : []),
  ], [chatId, phoneFeature, phoneLevel]);

  /* Left and Right change the newest reply's version while nothing has the
     focus and nothing is written; Escape stops the reply being written. */
  const onKey = useRef(null);
  onKey.current = (e) => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || topModal()) return;
    if (e.key === "Escape" && (streaming || impersonating) && !inlineEdit) { e.preventDefault(); stopAll(); return; }
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || !lastMsg) return;
    const at = document.activeElement;
    if ((at && at !== document.body) || !composerRef.current?.isEmpty()) return;
    const by = e.key === "ArrowLeft" ? -1 : 1;
    if (canPickGreeting) { if (greets[greetIdx + by]) pickGreeting(greetIdx + by); return; }
    const next = swipeIndex(lastMsg) + by;
    if (canSwipe(lastMsg) && next >= 0 && next < swipeList(lastMsg).length) showVersion(lastMsg, next);
  };
  useEffect(() => {
    const down = (e) => onKey.current(e);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  return (
    <div onInput={onEditInput} onDragOver={onDragOver} onDrop={onDrop} className="nv-chat-root nv-lit fixed inset-0 flex z-40 nv-safe-x" data-moving={movingBg ? "1" : undefined} data-bg={hasBg || undefined} data-editing={inlineEdit ? "1" : undefined}
      data-plain={plain || undefined} data-lit="1"
      style={{ ...light.style, ...chatVars }}>

      {/* the character's backdrop, behind header, messages and composer */}
      <ChatBackdrop ambient={wide} list={bgs} seconds={theme.bgSeconds} desktopOnly={!!theme.bgDesktopOnly} />
      <div className="nv-chat-main">
      <ChatHeader
        wide={wide}
        title={headTitle || "Chat"}
        people={castPeople.map((c) => ({ name: c.name, src: c.avatar }))}
        picture={headerAvatar}
        isUni={isUni}
        busy={noteBusy}
        onBack={goBack}
        onAbout={() => setAbout("general")}
        onFind={openFind}
        onPhone={phoneFeature ? openPhone : null}
        phoneUnread={phoneUnread}
        phoneOff={phoneLevel === "off"}
        overlay={hasBg}
      />
      {finding && <FindBar messages={chat.messages} shown={from} onShow={(id, rect) => showMessage(id, { still: true, rect })} onClose={() => { setFinding(false); if (wide) composerRef.current?.focus(); }} />}

      {/* messages, over this character's backdrop */}
      <div className="nv-chat-list flex-1 relative overflow-hidden">
        <div
          ref={scrollerRef}
          className="nv-chat-messages absolute inset-0 overflow-y-auto"
        >
          <div className="nv-chat-column nv-chat-rows" data-nopics={!isUni && !voiced && castPeople.length < 2 && !headerAvatar ? "1" : undefined}>
            {from > 0 && <div ref={earlierRef} className="h-px" aria-hidden data-testid="earlier-messages" />}
            {chat.messages.slice(from).map((m, at) => {
              const mi = from + at;
              /* a reply getting a new version is replaced by the stream */
              if (m.id === swipingId && streaming) return null;
              const av = avatarFor(m);
              const isLast = m.id === lastMsg?.id;
              const greetHere = canPickGreeting && mi === 0;
              const before = chat.messages[mi - 1];
              const newDay = !!before && !!m.at && !!before.at && dayOf(before.at) !== dayOf(m.at);
              return (
                <Fragment key={m.id}>
                {newDay && <p className="nv-day"><span>{dayLabel(m.at)}</span></p>}
                <MessageRow
                  run={!newDay && !!before && before.role === m.role && (before.speaker || "") === (m.speaker || "")}
                  m={m}
                  depth={depthFor(chat.messages.length - 1 - mi)}
                  look={look}
                  avSrc={av.src}
                  avName={av.name}
                  label={(m.role === "assistant" || m.role === "system") && m.speaker ? m.speaker : av.name}
                  voiced={voiced}
                  editing={inlineEdit?.id === m.id ? inlineEdit : null}
                  anyEditing={!!inlineEdit}
                  isLast={isLast}
                  busy={isLast && streaming}
                  swipeable={canSwipe(m)}
                  highlight={highlightMsgId === m.id}
                  translation={translations[m.id]}
                  speaking={speakingMsgId === m.id}
                  greetIdx={greetHere ? greetIdx : 0}
                  greetCount={greetHere ? greets.length : 0}
                  greetLabel={greetHere ? greetLabel(greets[greetIdx], greetIdx) : ""}
                  continuing={continuingId === m.id}
                  phone={phoneChips?.get(m.id) || null}
                  phoneBusy={isLast && phoneBusy && m.role === "assistant"}
                  playLive={isUni ? m.id === playTurn : undefined}
                  turn={gameState?.turns.get(m.id)}
                  store={stream}
                  actions={rowActions}
                />
                </Fragment>
              );
            })}

            {/* the reply arriving, in one bubble */}
            {streaming && !continuingId && (
              <StreamingBubble
                store={stream}
                look={look}
                streamSpeaker={streamSpeaker}
                title={title}
                isUni={isUni}
                voiced={voiced}
                universe={universe}
                character={character}
                isThinking={isThinking}
                showActivity={data.appearance?.replyActivity !== false}
                thinkOpen={thinkOpen}
                onToggleThink={() => setThinkOpen((o) => !o)}
                actions={rowActions}
              />
            )}

            {error === "no-key" && (
              <div className="flex flex-col items-center gap-2 py-3 text-center">
                <div className="flex items-center gap-2">
                  <Zap size={13} className="text-zinc-100" />
                  <p className="text-xs text-zinc-400">
                    {(data.settings.providers || []).length ? `Add your ${providerOf(data.settings).name} key in Settings → Connection to get replies.` : "Add a provider in Settings → Connection to get replies."}
                  </p>
                </div>
                <Button size="sm" selected onClick={goConnection} style={{ color: "var(--acc)" }}>
                  Open Settings
                </Button>
              </div>
            )}

            {error === "no-model" && (
              <div className="flex flex-col items-center gap-2 py-3 text-center">
                <p className="text-xs text-zinc-400">Pick a model for {providerOf(data.settings).name} to get replies.</p>
                <Button size="sm" selected onClick={() => { setError(null); setShowModelPick(true); }} style={{ color: "var(--acc)" }}>
                  Pick a model
                </Button>
              </div>
            )}

            {error && error !== "no-key" && error !== "no-model" && (
              <div className="flex flex-col items-center gap-2 py-3 text-center">
                <p className="text-xs text-zinc-100 max-w-sm">{error}</p>
                <Button size="sm" onClick={retry}>
                  Try again
                </Button>
              </div>
            )}
            {notice && <p className="text-center text-xs text-zinc-400 py-2" role="status">{notice}</p>}
            <p className="sr-only" aria-live="polite">{replyDone}</p>
          </div>
        </div>
      </div>

      {/* composer */}
      <div
        ref={dockRef}
        className="nv-chat-dock relative z-10"
      >
        <div className="nv-chat-column relative">
          {away && (
            <button type="button" className="nv-newest" onClick={() => toNewest()} aria-label="Newest message" data-tip="Newest message" data-key="end"><ArrowDown size={18} aria-hidden /></button>
          )}
          {/* this chat's notices: every toast while a chat is open lands
              here, above the message box (Toasts.jsx); only the activity
              island stays at the top */}
          <div ref={setToastHome} className="nv-chat-notices" />
          {/* a universe: what the newest reply waits on (choices, games,
              shops), right above the message box */}
          {isUni && <PlayDock key={hubOpen?.m.id || "none"} open={hubOpen} actions={rowActions} busy={streaming} pick={pick} />}
          {/* Nova Scope: who is in this story, above the message box. A
              chip picks who leads the next reply. In a universe the play
              area takes this place; its people and world are in its menu. */}
          {scopeActive && !isUni && (
            <ScopeStrip
              scope={sc}
              active={scopeActive}
              leads={leadChips}
              lead={lead}
              characters={data.characters}
              suggestions={scopeActive && sc.mode === "manual" ? castCandidates : []}
              describing={describing}
              scanning={scopeActive && scanning}
              onAdd={addToScope}
              onLead={toggleLead}
            />
          )}

          {/* The message box is the same surface as a bubble as far as the eye
              is concerned, so it takes the same opacity rather than the two
              hardcoded values it used to carry. The blur stays tied to having
              a background, since blurring a flat colour does nothing. */}
          {/* your quick replies, when you have any (+ → Quick replies) */}
          <QuickRepliesStrip
            replies={data.settings.quickReplies}
            onTrigger={handleQuickReply}
            onOpenManager={() => setShowQrManager(true)}
            disabled={streaming}
            impersonating={impersonating}
          />

          <Composer
            key={chatId}
            chatId={chatId}
            ref={composerRef}
            actions={composerActions}
            busy={streaming || impersonating}
            scopeActive={scopeActive}
            canContinue={chat.messages.length > 0}
            impersonating={impersonating}
            sendAs={sendAs}
            userName={userName}
            look={composerLook}
            model={modelName}
            modelFull={endpoint.full}
            styleName={styleName}
            pick={pick}
            forceGame={forceGame && playing}
          />
        </div>
      </div>


      </div>
      {about && <ChatPanel tab={about} onTab={setAbout} onClose={closeAbout} pages={aboutPages} />}
      {showNotes && (
        <Modal title="Notes" onClose={() => setShowNotes(false)}>
          <NotesTab
            text={chat.authorsNote?.text || ""}
            presets={data.settings.authorNotePresets}
            onPresets={(next) => update((d) => ({ ...d, settings: { ...d.settings, authorNotePresets: typeof next === "function" ? next(d.settings.authorNotePresets || []) : next } }))}
            onText={(text) => patchChatWith((c) => ({ ...c, authorsNote: { ...(c.authorsNote || DEFAULT_AUTHORS_NOTE), text } }))}
          />
        </Modal>
      )}
      {tools.node}

      {/* Lightbox modal overlay */}
      {/* the persona's phone; drawn before the lightbox so a picture
          opened from its Gallery shows over it */}
      {phoneOffMenu && (
        <ActionMenu
          title="Phone"
          anchor={phoneOffMenu === true ? undefined : phoneOffMenu}
          preview={<p className="text-sm text-zinc-400">The phone is off for this chat. Everything on it is kept.</p>}
          actions={[{ label: "Turn phone on", icon: Smartphone, primary: true, run: turnPhoneOn }]}
          onClose={() => setPhoneOffMenu(false)}
        />
      )}
      {showPhone && phoneLevel !== "off" && (
        <PhoneSlot beside={wide}><Phone
          beside={wide}
          chat={chat}
          data={data}
          persona={persona}
          userName={userName}
          character={character}
          ensemble={ensemble}
          universe={universe}
          onHandset={(fn) => patchChatWith((c) => ({ ...c, handset: fn(handsetOf(c), c) }))}
          onSettings={(patch) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))}
          tick={phoneTick}
          onPreview={setLightboxUrl}
          start={typeof showPhone === "object" ? showPhone : null}
          onClose={() => setShowPhone(false)}
        /></PhoneSlot>
      )}

      {lightboxUrl && <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />}

      {/* The arrows are quick but blind — they change the opening without
          showing you what you are moving to. This sheet is the other half:
          every scenario with its text, so you can read before you commit. */}
      {showGreetings && (
        <Modal title="Where this starts" onClose={() => setShowGreetings(false)}>
          <div className="space-y-2">
            {greets.map((g, i) => {
              const on = i === greetIdx;
              return (
                <button
                  key={g.id}
                  onClick={() => { pickGreeting(i); setShowGreetings(false); }}
                  style={on ? selStyle(true) : {}}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border  ${
                    on ? "" : "border-zinc-800 bg-[var(--nv-control)] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <p className="text-sm text-zinc-100 flex-1 min-w-0 truncate">{greetLabel(g, i)}</p>
                    {on && <Check size={15} style={{ color: "var(--acc)" }} className="shrink-0" />}
                  </div>
                  <p className="nv-sub mt-1 leading-snug line-clamp-1">{g.text}</p>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {/* Every version of a reply, from its counter: read, then jump. */}
      {versionsMsg && (
        <Modal title="Versions" onClose={() => setVersionsId(null)}>
          <div className="space-y-2" data-testid="versions-sheet">
            {swipeList(versionsMsg).map((v, i) => {
              const on = i === swipeIndex(versionsMsg);
              return (
                <button
                  key={i}
                  onClick={() => { showVersion(versionsMsg, i); setVersionsId(null); }}
                  style={on ? selStyle(true) : {}}
                  aria-current={on ? "true" : undefined}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border  ${
                    on ? "" : "border-zinc-800 bg-[var(--nv-control)] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <p className="nv-sub flex-1 min-w-0 truncate">{i + 1}{v.via ? ` · via ${short(v.via)}` : ""}</p>
                    {on && <Check size={15} style={{ color: "var(--acc)" }} className="shrink-0" />}
                  </div>
                  <p className="text-[13px] text-zinc-300 mt-1 leading-snug line-clamp-1 break-words">{plainText(v.text)}</p>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {showScope && scopeSheet(false)}

      {menu && isUni && worldMenu()}

      {/* per-message context menu */}
      {menuMsg && (
        <ActionMenu
          title="Message"
          anchor={menuMsg.anchor}
          preview={menuPreview(menuMsg.m)}
          onClose={() => setMenuMsg(null)}
          actions={menuActions(menuMsg.m)}
        />
      )}

      {/* regenerate with a note */}
      {regenMsg && (
        <Modal title="Regenerate with a note" dirty={!!regenMsg.text.trim()} onClose={() => setRegenMsg(null)}>
          <div className="space-y-3">
              <TextArea
              rows={3}
              autoFocus
              value={regenMsg.text}
              onChange={(e) => setRegenMsg({ ...regenMsg, text: e.target.value })}
              placeholder="e.g. shorter, she gets angry, describe the room..."
            />
            {belowCount(regenMsg.msg) > 0 && (
              <p className="text-xs text-zinc-100">Not the last message: the {belowCount(regenMsg.msg)} below it will be deleted.</p>
            )}
            <AccBtn
              disabled={!regenMsg.text.trim()}
              onClick={() => {
                const { msg, text } = regenMsg;
                setRegenMsg(null);
                doRegenerate(msg, text.trim());
              }}
              className="w-full py-2.5"
            >
              Regenerate
            </AccBtn>
          </div>
        </Modal>
      )}

      {/* generic confirmation */}
      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p className="text-sm text-zinc-300 leading-relaxed">{confirm.body}</p>
          <div className="flex items-center gap-2 mt-5">
            <Button onClick={() => setConfirm(null)} className="flex-1">
              Cancel
            </Button>
            <Button variant="primary" onClick={() => { const run = confirm.run; setConfirm(null); run(); }} className="flex-1">
              Continue
            </Button>
          </div>
        </Modal>
      )}

      {naming && (
        <NamePrompt
          initial={chat.userName ?? data.username ?? ""}
          onUse={(name) => { setNaming(false); patchChat({ personaId: "", userName: name }); }}
          onCancel={() => { setNaming(false); patchChat({ personaId: "", userName: "" }); }}
        />
      )}

      {overlap.length > 0 && !showStyle && (
        <MemoryConflict
          styleName={styleName}
          conflicts={overlap}
          onKeep={() => setConflictAsked(overlapKey)}
          onApply={(parts, everywhere) => {
            setConflictAsked(overlapKey);
            /* every chat: Nova's own switched off in settings; this chat only: on the chat */
            const mine = everywhere ? {} : Object.fromEntries(parts.map((k) => [k, true]));
            if (everywhere) setSettings((s) => memoryOffEverywhere(s, parts));
            update((d) => ({
              ...d,
              chats: d.chats.map((c) => (c.id === chatId ? { ...c, memoryOff: { ...(c.memoryOff || {}), ...mine, asked: overlapKey } } : c)),
            }));
          }}
        />
      )}

      {showStyle && (() => {
        const chips = (bare) => (
          <StyleChips
            bare={bare}
            settings={data.settings}
            onChange={(next, closes = true) => { setSettings(() => next); if (closes) setShowStyle(false); }}
          />
        );
        return wide && showStyle !== true
          ? <Popover title="Reply style" anchor={showStyle} width={380} onClose={() => setShowStyle(false)}>{chips(true)}</Popover>
          : <Modal title="Reply style" onClose={() => setShowStyle(false)}>{chips(false)}</Modal>;
      })()}

      {showModelPick && (
        <ModelPicker
          settings={data.settings}
          anchor={showModelPick === true ? undefined : showModelPick}
          onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
          onClose={() => setShowModelPick(false)}
          onProviders={() => { setShowModelPick(false); goConnection(); }}
        />
      )}

      {showComposerMenu && (
        <ActionMenu
          title="Actions"
          anchor={showComposerMenu === true ? undefined : showComposerMenu}
          onClose={() => setShowComposerMenu(false)}
          actions={[
            ...(phoneFeature ? [{ icon: Smartphone, label: "Phone", lead: true, sub: phoneLevel === "off" ? "Off" : phoneUnread ? `${phoneUnread} new` : undefined, run: () => openPhone(showComposerMenu === true ? undefined : { currentTarget: showComposerMenu }) }] : []),
            { icon: Users, label: "Nova Scope", lead: true, sub: scopeActive ? inScene || "On" : isUni ? undefined : "Off", run: () => openPeople() },
            { icon: Wand2, label: "Picture this", run: () => openImageGen() },
            { icon: StickyNote, label: "Notes", sub: chat.authorsNote?.text?.trim() ? "On" : undefined, run: () => setShowNotes(true) },
            { icon: Zap, label: "Quick replies", run: () => setShowQrManager(true) },
            ...(isUni ? [{ icon: Globe, label: "Stats and world", run: () => setMenu({ tab: playing ? "stats" : "world" }) }] : []),
            ...(playing ? [{ icon: Swords, label: "Game in the next reply", sub: forceGame ? "On" : undefined, run: () => setForceGame((v) => !v) }] : []),
            { icon: ImageIcon, label: "Attach a picture", run: () => composerRef.current?.pickImage() },
            { icon: Pencil, label: "Write my reply", run: () => impersonateUser() },
            { icon: User, label: "Send as…", sub: sendAs.type === "user" ? `You, as ${userName}` : `${sendAs.name}${sendAs.lock ? " (kept)" : ""}`, run: () => setShowSendAs(true) },
            { icon: Slash, label: "Commands", run: () => { composerRef.current?.setDraft("/"); composerRef.current?.focus(); } },
          ]}
        />
      )}

      {/* Send As selector modal */}
      {showSendAs && (
        <SendAsModal
          current={sendAs}
          userName={userName}
          characters={isUni ? universe?.characters || [] : character ? [character, ...ensemble] : []}
          /* a linked member is already among the characters */
          cast={sc.cast.filter((m) => !ensemble.some((c) => c.id === m.characterId))}
          onSelect={(opt) => setSendAs(opt)}
          onClose={() => setShowSendAs(false)}
        />
      )}

      {/* Quick Replies manager modal */}
      {showQrManager && (
        <QuickRepliesManager
          replies={data.settings.quickReplies || []}
          onChange={(next) => update((prev) => ({
            ...prev,
            settings: { ...prev.settings, quickReplies: typeof next === "function" ? next(prev.settings.quickReplies || []) : next },
          }))}
          onClose={() => setShowQrManager(false)}
        />
      )}

      {/* Bookmarks & Checkpoints modal */}
      {showBookmarks && (
        <BookmarksModal
          chat={chat}
          characterName={charLabel}
          targetMessage={bookmarkTarget}
          onClose={() => {
            setShowBookmarks(false);
            setBookmarkTarget(null);
          }}
          onJump={handleJump}
          onBranch={handleBranch}
          onAddBookmark={handleAddBookmark}
          onDeleteBookmark={handleDeleteBookmark}
        />
      )}

      {picName && (() => {
        const side = sc.cast.find((c) => c.name?.trim().toLowerCase() === picName.trim().toLowerCase());
        return (
          <CastPicSheet
            member={side || { name: picName }}
            settings={data.settings}
            onClose={() => setPicName(null)}
            onSave={(avatar) => patchScope((x) => (x.cast.some((c) => c.id === side?.id)
              ? { ...x, cast: x.cast.map((c) => (c.id === side.id ? { ...c, avatar } : c)) }
              : { ...x, cast: [...x.cast, { ...castMember({ id: uid(), name: picName }), avatar }] }))}
          />
        );
      })()}

      {imageGenOpen && (
        <ImageGenModal
          open={imageGenOpen}
          onClose={() => setImageGenOpen(false)}
          initialPrompt={imageGenPrompt}
          settings={data.settings}
          onSendToChat={handleSendImageToChat}
          onSetBackdrop={handleSetBackdrop}
          onSaveSettings={handleSaveImageGenSettings}
          onSettings={(patch) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))}
        />
      )}
    </div>
  );
}

/* the phone and the picture window come in their own files, fetched when the chat is idle */
const Phone = lazyPart(() => import("../components/phone/Phone.jsx"), "Phone");
const ImageGenModal = lazyPart(() => import("../components/ImageGenModal.jsx"), "ImageGenModal");
const PhoneSlot = ({ beside, children }) => (beside ? <div className="nv-phone-slot">{children}</div> : children);

function ImageLightbox({ src, onClose }) {
  const root = useRef(null);
  useBackLayer(onClose, () => root.current);
  return <div ref={root} className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 nv-fade" onClick={onClose} data-testid="image-lightbox">
    <div className="nv-pop relative max-w-4xl max-h-[90vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
      <img src={src} alt="Enlarged preview" className="max-w-full max-h-[85vh] rounded-2xl object-contain border border-[var(--nv-edge-ink)]" />
      <Button type="button" variant="icon" icon={X} onClick={onClose} className="absolute top-3 right-3 rounded-full bg-[var(--nv-control)] text-white border border-[var(--nv-edge-ink)] [--nv-btn-icon:18px]" aria-label="Close preview" title="Close preview" />
    </div>
  </div>;
}
