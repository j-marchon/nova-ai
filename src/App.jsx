import { WebUpdate } from "./components/WebUpdate.jsx";
import { UpdateDialog } from "./components/UpdateDialog.jsx";
import { FallbackPopup } from "./components/FallbackEditor.jsx";
import { watchKeyboard } from "./lib/keyboard.js";
import { applyUiScale, normalizeBubbleScale, layoutViewport, toLayout } from "./lib/uiScale.js";
import { Activity, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MOTION, enter, set, stop, tween } from "./components/motion/runtime.js";
import { withMorph } from "./components/motion/effects.js";
import { useMotionRoot } from "./components/motion/hooks.js";
import { BookOpen, Globe, Keyboard, LayoutGrid, MessagesSquare, Moon, Settings as Cog, SquarePen, Sun, Upload, UserPlus } from "lucide-react";
import { useResolvedScheme } from "./components/scheme.js";
import { PageBackdrop } from "./components/backdrops.jsx";
import { isReordering } from "./components/reorder.js";
import { useStableActions } from "./components/stable.js";
import { Toasts } from "./components/Toasts.jsx";
import { Tooltips } from "./components/Tooltips.jsx";
import { BottomBar, TABS } from "./components/shell/BottomBar.jsx";
import { newestFirst } from "./components/shell/chats.js";
import { useChatTools } from "./components/shell/chatTools.jsx";
import { CommandMenu } from "./components/shell/CommandMenu.jsx";
import { FirstSteps } from "./components/shell/FirstSteps.jsx";
import { NewChat } from "./components/shell/NewChat.jsx";
import { Shortcuts } from "./components/shell/Shortcuts.jsx";
import { Sidebar } from "./components/shell/Sidebar.jsx";
import { openSection, useCommandKeys, useCommands } from "./lib/command.js";
import { setKeyLight } from "./lib/keyLight.js";
import { isWide, useWide } from "./lib/wide.js";
import { ActivityIsland } from "./components/ActivityIsland.jsx";
import { requestActivityOpen } from "./lib/activity.js";
import { showToast } from "./lib/toast.js";
import { bootUpdateCheck, installUpdate, shortVersion } from "./lib/updates.js";
import { edgeBack, isIOS } from "./lib/platform.js";
import { Button, ChatSkeleton, useNeedsSetup, PageSkeleton, ScreenSkeleton, leaveForms, topModal } from "./components/ui.jsx";
import { findBridgeOnce, pageHost } from "./lib/bridgeFind.js";
import { activeProvider, bridgeTrusted, learnBridge, patchProvider } from "./lib/providers.js";
import { forgetBridgeChats } from "./lib/api.js";
import { saveFile, fillNames } from "./lib/cards.js";
import { DEFAULT_AUTHORS_NOTE, greetingsOf, userNameOf } from "./lib/data.js";
import { castMember } from "./lib/scope.js";
import { emptyHandset } from "./lib/phone.js";
import { askForPersistence, loadData, saveData } from "./lib/storage.js";
import { backupName, backupParts, dailyBackup } from "./lib/backup.js";
import { ErrorBoundary, rememberData } from "./components/ErrorBoundary.jsx";
import { RecoveryScreen } from "./components/RecoveryScreen.jsx";
import { Splash } from "./components/Splash.jsx";
import { useSkin } from "./components/useSkin.js";
import { loadedSkin, sceneSetOf, skinOf, skinScheme, storedSkin } from "./skins/skins.js";
import { LayeredScene } from "./skins/LayeredScene.jsx";
import { exportPacks } from "./skins/store.js";
import { appIconOf, applyAppIcon } from "./skins/icons.js";
import { version } from "../package.json";
import { forgetUnfinished, keptReplies } from "./lib/drafts.js";
import { uid } from "./lib/util.js";
import { normalizeStory } from "./lib/storyMode.js";
import { isVideo } from "./lib/video.js";
import { CreatePage } from "./pages/CreatePage.jsx";
import { HistoryPage } from "./pages/HistoryPage.jsx";
import { ChatDataSource } from "./pages/chat/appData.jsx";

/* Chats and the Library are the first screen and come with the app. Everything
   else loads on its own: Settings in the background straight after launch (it
   is pre-rendered, hidden, below), the chat and the editors when the phone is
   idle. A phone parses far less before the first screen can show. */
/* Once its file is in (the idle prefetch below), a page renders straight
   away: React.lazy would still suspend on its first render and hold the
   skeleton for its minimum time, which is most of a first chat open. Each
   mount picks once, so a page that started lazy is never remounted. */
const named = (load, name) => {
  let Ready = null;
  const preload = () => load().then((m) => (Ready = m[name]));
  const Lazy = lazy(() => preload().then((C) => ({ default: C })));
  function Page(props) {
    const [C] = useState(() => Ready || Lazy);
    return <C {...props} />;
  }
  Page.preload = preload;
  return Page;
};
const loadChat = () => import("./pages/ChatPage.jsx");
const loadForms = () => import("./components/forms.jsx");
const loadLorebook = () => import("./components/LorebookForm.jsx");
const ChatPage = named(loadChat, "ChatPage");
const SettingsPage = named(() => import("./pages/SettingsPage.jsx"), "SettingsPage");
const CharacterForm = named(loadForms, "CharacterForm");
const PersonaForm = named(loadForms, "PersonaForm");
const UniverseForm = named(loadForms, "UniverseForm");
const LorebookForm = named(loadLorebook, "LorebookForm");
const StoryPage = named(() => import("./pages/StoryPage.jsx"), "StoryPage");
const StoryForm = named(() => import("./components/StoryForm.jsx"), "StoryForm");

/* A tab's first layout measures all its text, 100 to 180 ms on a slow phone.
   Done here once, unseen and while idle, a first tap costs what later ones do. */
function warmTabs() {
  document.querySelectorAll(".nv-tab").forEach((el, i) => setTimeout(() => {
    if (el.style.display !== "none") return;
    const was = el.style.cssText;
    el.style.cssText = "display:block;visibility:hidden;position:absolute;inset:0";
    void el.offsetHeight;
    el.style.cssText = was;
  }, i * 400));
}

const SPLASH = import.meta.env?.MODE !== "test";

/* A hidden tab keeps the data it last showed, so changes made elsewhere (a
   reply landing in a chat, a spend tally) do not re-render it in the
   background. It catches up the moment it is shown. */
function useWhileShown(value, shown) {
  const [kept, setKept] = useState(value);
  if (shown && kept !== value) setKept(value);
  return shown ? value : kept;
}

/* ============================================================
   NOVA — AI roleplay
   Phone: Chats · Library · Settings (the bar at the bottom).
   Desktop: the sidebar, and everything opens at its right.
   Models: OpenRouter, Google AI Studio, or your own server

   Where things live:
     lib/         no React — storage, prompt assembly, the API, cards,
                  Chub, memory and scene notes, swipes, Nova Scope
     components/  shared pieces: inputs and dialogs, pickers, forms
       shell/     the sidebar, the bar, the lists of chats, Ctrl+K
     pages/       one file per screen (create = the Library, history = Chats)
     App.jsx      navigation, the save loop, starting chats
   ============================================================ */

/* Loading, then the app. The app itself only ever renders with data, so
   nothing in it has to allow for there being none yet — which the React
   Compiler relies on: it reads what a function uses while rendering. */
/* Stored data that cannot be read shows the recovery screen, never the app:
   the app would start empty and its first save would write that over the
   data (storage.js also refuses such saves). */
export default function App() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    askForPersistence();
    loadData().then((d) => { if (alive) setData(d); }).catch((e) => {
      console.error("Could not load saved data", e);
      if (alive) setLoadError(e || new Error("Could not load saved data"));
    });
    return () => { alive = false; };
  }, [attempt]);

  /* The launch splash plays over the app while it loads and draws, then
     lifts away onto it. Not in tests, which drive the app straight away. */
  const [splash, setSplash] = useState(SPLASH);
  const endSplash = useCallback(() => setSplash(false), []);
  /* a skin worn on this device may bring its own (main.jsx put it on) */
  const [SplashView] = useState(() => loadedSkin(storedSkin())?.Splash || Splash);
  const app = loadError ? <RecoveryScreen
    error={loadError}
    onRetry={() => { setLoadError(null); setAttempt((n) => n + 1); }}
    onRestored={(state) => { setLoadError(null); setData(state); }}
  /> : data ? <Nova data={data} setData={setData} /> : null;
  return <>
    {app}
    {splash && <SplashView ready={!!app} onDone={endSplash} />}
  </>;
}

function Nova({ data, setData }) {
  /* a wide window (the desktop app, a laptop browser) has the sidebar and no
     Chats page; both start on the Library */
  const desktop = useWide();
  const chats = useMemo(() => newestFirst(data.chats), [data.chats]);
  const [page, setPage] = useState("create"); // create (Library) | history (Chats) | settings | chat | story
  /* stays when a chat is left: it is the one Ctrl+1 goes back to */
  const [activeChatId, setActiveChatId] = useState(() => (isWide() && chats[0]?.id) || null);
  /* the story open on the "story" page (StoryPage) */
  const [activeStoryId, setActiveStoryId] = useState(null);
  const [editing, setEditing] = useState(null); // { type, item }
  const [chatOrigin, setChatOrigin] = useState("history"); // tab a chat was opened from (phone)
  const saveTimer = useRef(null);
  const [saveError, setSaveError] = useState(false);
  const saveGeneration = useRef(0);
  const restoreRecovery = useRef(null);

  /* mirrors of the nav state, so the back handler can stay stable and
     still read current values without being re-registered constantly */
  const pageRef = useRef(page);
  const editingRef = useRef(editing);
  const originRef = useRef(chatOrigin);
  /* back ends on the Library, the first screen */
  const backTo = () => (isWide() ? "create" : originRef.current || "history");
  const scrollPositions = useRef(new Map());
  useEffect(() => {
    const remember = () => { if (pageRef.current !== "chat") scrollPositions.current.set(pageRef.current, window.scrollY); };
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, []);
  useLayoutEffect(() => {
    pageRef.current = page;
    if (typeof window.matchMedia === "function") window.scrollTo(0, scrollPositions.current.get(page) || 0);
  }, [page]);
  useEffect(() => { pageRef.current = page; }, [page]);
  useEffect(() => { editingRef.current = editing; }, [editing]);
  useEffect(() => { originRef.current = chatOrigin; }, [chatOrigin]);
  /* a wide window has no Chats page, and never shows a chat that is gone */
  useLayoutEffect(() => {
    if (!desktop || (page !== "history" && page !== "chat")) return;
    const there = data.chats.some((c) => c.id === activeChatId);
    if (page === "chat" && there) return;
    if (!chats.length) { setPage("create"); return; }
    if (!there) setActiveChatId(chats[0].id);
    setPage("chat");
  }, [desktop, page, activeChatId, data.chats, chats]);

  /* The daily backup, once per launch and a few seconds after it, so
     opening the app is not held up by writing the file. It reads the data as
     it is then, not as it was loaded. */
  const dataRef = useRef(null);
  useEffect(() => { dataRef.current = data; rememberData(data); }, [data]);
  const loaded = !!data;
  /* a newer release found at launch: { latest, url } */
  const [updateNotice, setUpdateNotice] = useState(null);
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      const d = dataRef.current;
      if (d && d.settings.dailyBackup !== false) {
        /* tried once per launch; a failure says so once and waits for the next */
        /* skins too when Include skins is on (Settings → You → Backup) */
        dailyBackup(d, version, undefined, { skins: d.settings.backupSkins ? exportPacks : null }).catch((e) => {
          console.error("Daily backup failed", e);
          showToast("Today's automatic backup could not be saved. Back up from Settings to be safe.", { tone: "warn" });
        });
      }
      /* Check for updates (Settings → You): on every launch while it is on */
      /* iOS updates come as a new IPA, never from inside the app */
      if (d && !isIOS()) bootUpdateCheck(d.settings.updateCheck === true, version).then((u) => {
        if (u?.newer) setUpdateNotice(u);
      });
    }, 5000);
    return () => clearTimeout(t);
  }, [loaded]);

  /* Accepts a patch object, or a function of the previous state for updates
     that have to read what is already there. A running spend tally must not
     be computed from a value captured at render time, or two replies landing
     close together would each overwrite the other's total. */
  /* the state waiting for the save timer, if any */
  const unsaved = useRef(null);
  const save = useCallback((next) => {
    clearTimeout(saveTimer.current);
    const generation = ++saveGeneration.current;
    unsaved.current = next;
    return saveData(next).then(() => {
      if (generation === saveGeneration.current && unsaved.current === next) {
        unsaved.current = null;
        setSaveError(false);
      }
    }).catch((e) => {
      if (generation === saveGeneration.current) setSaveError(true);
      console.error("Could not save", e);
      throw e;
    });
  }, []);
  const update = useCallback((patch, { durable = false } = {}) => {
    if (durable) {
      clearTimeout(saveTimer.current);
      const next = typeof patch === "function" ? patch(dataRef.current) : { ...dataRef.current, ...patch };
      restoreRecovery.current ??= dataRef.current;
      dataRef.current = next;
      setData(next);
      return save(next).then(() => { restoreRecovery.current = null; });
    }
    setData((prev) => {
      const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
      clearTimeout(saveTimer.current);
      unsaved.current = next;
      saveTimer.current = setTimeout(() => { save(next).catch(() => {}); }, 350);
      return next;
    });
  }, [save]);

  /* a reply the app was closed in the middle of */
  useEffect(() => {
    if (keptReplies().length) import("./pages/chat/replyJob.js").then((m) => m.putBackReplies(update)).catch((e) => console.error("Could not put a reply back", e));
  }, [update]);

  /* A chat deleted here takes its threads on the Bridge's services with it,
     once its Undo has passed (a chat brought back keeps them). */
  const chatIds = useRef(null);
  useEffect(() => {
    if (!data?.chats) return;
    const now = new Set(data.chats.map((c) => c.id));
    const gone = chatIds.current ? [...chatIds.current].filter((id) => !now.has(id)) : [];
    chatIds.current = now;
    if (!gone.length) return;
    setTimeout(() => {
      const still = gone.filter((id) => !chatIds.current.has(id));
      if (still.length) forgetBridgeChats(dataRef.current.settings, still);
      forgetUnfinished(still);
    }, 10000);
  }, [data?.chats]);

  /* Leaving the app saves at once: Android may stop a backgrounded app
     before the timer above runs, and the last change would be lost. */
  useEffect(() => {
    const flush = () => { if (unsaved.current) save(unsaved.current).catch(() => {}); };
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [save]);

  /* Nova Bridge keeps its own address up to date: checked at launch and
     each time the app comes back to the front, and moved when a chat request
     found it somewhere new (sendTo in lib/api.js) — the computer's address
     changes now and then, and nobody should have to go and retype it. */
  useEffect(() => {
    if (!loaded) return;
    const moveTo = ({ base, health }) => update((d) => {
      const entry = (d.settings.providers || []).find((p) => p.preset === "nova-bridge");
      /* a paired device moves only between the addresses its Bridge said it has (home, Tailscale) */
      if (!entry || (entry.key && !bridgeTrusted(entry, base))) return d;
      const lan = health?.lan || d.settings.bridgeLan || "";
      const tailnet = health?.tailnet || d.settings.bridgeTailnet || "";
      const learned = learnBridge(entry, base, health);
      if (entry.base === base && lan === d.settings.bridgeLan && tailnet === (d.settings.bridgeTailnet || "") && !learned) return d;
      return { ...d, settings: { ...d.settings, ...patchProvider(d.settings, entry.id, { base, ...learned }), bridgeLan: lan, bridgeTailnet: tailnet } };
    });
    const check = () => {
      const s = dataRef.current?.settings;
      const p = s && activeProvider(s);
      /* one never paired is searched for once, by its card in Settings */
      if (p?.preset !== "nova-bridge" || !p.key) return;
      findBridgeOnce({ saved: p.base, lan: s.bridgeLan, tailnet: s.bridgeTailnet, pageHost: pageHost() })
        .then((hit) => { if (hit) moveTo(hit); })
        .catch((e) => console.error("Nova Bridge lookup failed", e));
    };
    const onMoved = (e) => { if (e.detail?.base) moveTo(e.detail); };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    check();
    window.addEventListener("nova-bridge-moved", onMoved);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check);
    return () => {
      window.removeEventListener("nova-bridge-moved", onMoved);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", check);
    };
  }, [loaded, update]);

  /* Account for native resizing before adding any keyboard clearance. */
  useEffect(() => watchKeyboard(), []);

  /* the chat and the editors, fetched and parsed while the phone is idle
     after launch, so opening one never waits on the file */
  useEffect(() => {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
    /* with a timeout: a screen that animates without pause would otherwise never be idle */
    const h = idle(() => { for (const P of [ChatPage, CharacterForm, PersonaForm, UniverseForm, LorebookForm, StoryPage]) P.preload().catch(() => {}); warmTabs(); }, { timeout: 3000 });
    return () => (window.cancelIdleCallback || clearTimeout)(h);
  }, []);

  /* Every change of page. A picture that was tapped travels into what opens
     (morphFrom); a phone slides one level deeper and back, tabs and a wide
     window only fade, and what a key started does not move at all (`still`). */
  const navigate = (kind, fn, { still = false } = {}) => {
    if (pageRef.current !== "chat") scrollPositions.current.set(pageRef.current, window.scrollY);
    withMorph(() => {
      flushSync(fn);
      const el = document.querySelector(".nv-chat-root, .nv-story") || pageEl.current;
      if (still || !el) return;
      const x = isWide() ? 0 : { open: 24, close: -24, left: 24, right: -24 }[kind] || 0;
      enter(el, { x, y: 0, duration: !x ? .12 : kind === "close" ? .18 : .26, ease: x ? MOTION.drawer : "power2.out" });
    });
  };

  /* Nova Scope's default for new chats, of any kind; the card, world or
     members are read for their cast as soon as the chat opens */
  const scopeStart = (kind) => {
    const picked = ["manual", "auto"].includes(data.settings.scopeDefault) ? data.settings.scopeDefault : null;
    /* a universe is a living world: its cast keeps itself up to date (Auto),
       unless you chose a mode for new chats */
    if (kind === "universe") return { scope: { mode: picked || "auto" } };
    return picked ? { scope: { mode: picked } } : {};
  };
  /* the phone new chats start with (phone.js), off unless you chose a level */
  const phoneStart = () =>
    ["light", "lively"].includes(data.settings.phoneDefault) ? { handset: emptyHandset(data.settings.phoneDefault) } : {};

  /* `extra`: fields the new chat starts with on top (a group chat's Scope
     cast and title) */
  const startChat = (kind, item, personaId, extra = {}) => {
    /* A chat opens on the first scenario. Which one it is gets recorded, so
       the picker in the chat knows where it currently sits and reordering the
       card later cannot quietly change what an open chat thinks it shows. */
    const greets = greetingsOf(item);
    const g = greets[0];
    const userName = userNameOf(data, extra, data.personas.find((p) => p.id === personaId));
    const chat = {
      id: uid(),
      kind,
      ...(kind === "universe" ? { universeId: item.id } : { characterId: item.id }),
      personaId: personaId || "",
      greetingId: g?.id || "",
      authorsNote: { ...DEFAULT_AUTHORS_NOTE },
      bookmarks: [],
      ...scopeStart(kind),
      ...phoneStart(),
      ...extra,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: g?.text ? [{ id: uid(), role: "assistant", content: fillNames(g.text, item.name, userName), at: Date.now() }] : [],
    };
    /* the first steps are over */
    update((d) => ({ ...d, chats: [...d.chats, chat], settings: d.settings.hideSteps ? d.settings : { ...d.settings, hideSteps: true } }));
    openNew(chat.id);
  };

  /* a story opens over the Library and goes back to it */
  const openStory = (id, o) => navigate("open", () => { setActiveStoryId(id); setPage("story"); }, o);
  /* Blank story: an empty document, no premise, straight into the editor */
  const blankStory = () => {
    const story = normalizeStory({ id: uid(), name: "", text: "" });
    update((d) => ({ ...d, stories: [story, ...(d.stories || [])] }));
    openStory(story.id);
  };

  const openNew = (id, o) => openChatFrom(page, id, o);
  const openChatFrom = (origin, id, o) => {
    if (page === "chat" && id === activeChatId) return;
    navigate("open", () => {
      setActiveChatId(id);
      /* from the list at the left of a wide window: Chats, if it gets narrow */
      if (origin !== "chat") setChatOrigin(isWide() ? "history" : origin === "story" ? "create" : origin);
      setPage("chat");
    }, o);
  };

  /* A group chat is a chat with the first character picked (the host: its
     opening, look and lorebook), with Nova Scope already on and the others
     in its cast, linked to their cards so each one's whole card is sent. */
  const startGroupChat = ({ memberIds, name }, personaId, extra = {}) => {
    const picked = (memberIds || []).map((id) => data.characters.find((c) => c.id === id)).filter(Boolean);
    if (!picked.length) return;
    const [host, ...rest] = picked;
    const mode = ["manual", "auto"].includes(data.settings.scopeDefault) ? data.settings.scopeDefault : "manual";
    startChat("character", host, personaId, {
      scope: { mode, cast: rest.map((c) => castMember({ id: uid(), name: c.name, characterId: c.id })) },
      ...(name?.trim() ? { title: name.trim() } : {}),
      ...extra,
    });
  };

  /* leaving a chat returns you wherever you opened it from; a wide window
     has its list at the left and goes to the Library */
  const goBackFromChat = () => navigate("close", () => setPage(backTo()));
  const navRef = useRef(navigate);
  navRef.current = navigate;

  /* ---- swipe between tabs -------------------------------------------
     Touch events rather than pointer events: Chrome on Android fires
     pointercancel the moment its own scroller claims a gesture, which
     killed the swipe halfway through. Touch events keep firing, and
     because we never preventDefault, vertical scrolling and the
     sideways-scrolling tab strip both keep working normally. */
  const TAB_ORDER = TABS.map((t) => t.id);
  const sw = useRef(null);
  /* The page follows the finger by writing its style directly. It used to go
     through state, which re-rendered the whole app — every card in the
     Library included — on every touchmove of a swipe. */
  const pageEl = useRef(null);
  const dragTo = (x) => {
    const el = pageEl.current;
    if (!el) return;
    stop(el);
    /* at rest nothing stays behind: any transform, even a zero one, makes the pop-ups inside open relative to the page's top */
    if (x) set(el, { x: toLayout(x), opacity: 1 - Math.min(Math.abs(x) / 400, .35) });
    else set(el, { clearProps: "transform,opacity" });
    el.style.willChange = x ? "transform" : "";
  };

  const settle = () => {
    const was = sw.current?.dx;
    sw.current = null;
    if (was) dragTo(0);
  };

  const swipe = {
    onTouchStart: (e) => {
      if (isWide() || !TAB_ORDER.includes(pageRef.current) || e.touches.length !== 1) return;
      /* rows fill the page and are buttons: a finger that moves is not a tap on them */
      const ctl = e.target?.closest?.("button, a, input, textarea, select, [data-noswipe]");
      if (ctl && !(ctl.matches(".nv-row-main, .nv-chat-more, .nv-continue-main") && !ctl.closest("[data-noswipe]"))) return;
      const t = e.touches[0];
      sw.current = { x: t.clientX, y: t.clientY, dx: 0, locked: null };
    },
    onTouchMove: (e) => {
      const s = sw.current;
      if (!s || e.touches.length !== 1) return;
      /* a card being dragged into a new place is not a tab swipe */
      if (isReordering()) { settle(); return; }
      const t = e.touches[0];
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (s.locked === null) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;   // too small to judge yet
        s.locked = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";
      }
      if (s.locked !== "x") return;
      s.dx = dx;                                              // keep the raw distance
      const i = TAB_ORDER.indexOf(pageRef.current);
      /* resist at the ends so it feels like a wall, not a bug */
      const atEdge = (dx < 0 && i === TAB_ORDER.length - 1) || (dx > 0 && i === 0);
      dragTo(atEdge ? dx * 0.2 : dx * 0.55);
    },
    onTouchEnd: () => {
      const s = sw.current;
      settle();
      if (!s || s.locked !== "x") return;
      const i = TAB_ORDER.indexOf(pageRef.current);
      if (s.dx <= -60 && i < TAB_ORDER.length - 1) {
        navigate("left", () => setPage(TAB_ORDER[i + 1]));
      } else if (s.dx >= 60 && i > 0) {
        navigate("right", () => setPage(TAB_ORDER[i - 1]));
      }
    },
    onTouchCancel: settle,
  };

  const goTab = (id, o) => {
    if (id !== page) navigate("tab", () => setPage(id), o);
  };

  /* the fallback notice's button (lib/fallback.js): the list as a pop-up, wherever we are */
  const [fallbackOpen, setFallbackOpen] = useState(false);
  useEffect(() => {
    const open = () => setFallbackOpen(true);
    window.addEventListener("nova-open-fallback", open);
    return () => window.removeEventListener("nova-open-fallback", open);
  }, []);

  /* One place that decides what "back" means, used by both the Android
     hardware button and the browser back gesture. Returns false when
     there is nothing left to go back to. */
  /* `instant`: the back gesture has already moved the screen out of the
     way, so it goes without its own animation. */
  const goBack = useCallback(({ instant = false } = {}) => {
    /* an open sheet or editor first, as on any Android screen */
    const m = topModal();
    if (m) { instant ? m.close() : m.dismiss(); return true; }
    if (editingRef.current) { setEditing(null); return true; }
    if (pageRef.current === "chat") {
      const out = () => setPage(isWide() ? "create" : originRef.current || "history");
      if (instant) out();
      else navRef.current("close", out);
      return true;
    }
    if (pageRef.current !== "create") { setPage("create"); return true; }
    return false;
  }, []);

  /* ---- predictive back (Android 14+, NovaBackPlugin) ----
     While the back gesture is held, whatever back would close follows the
     finger: a pop-up sinks and shrinks, an editor or the chat slides toward
     the edge and shrinks, showing the page it will return to underneath, and
     a tab slides toward the first screen. Letting go past the point commits it; going
     back cancels it and everything springs back. All by style, so a gesture
     is no React renders. The plugin is on only while there is somewhere to
     go back to; otherwise back leaves the app as before. */
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    /* iOS: a left-edge swipe stands in for the plugin (lib/platform.js) */
    const nb = window.Capacitor?.Plugins?.NovaBack || (isIOS() ? edgeBack(() => !!topModal()?.screen) : null);
    if (!nb?.addListener) return;
    const sync = () => {
      const can = !!topModal() || !!editingRef.current || pageRef.current !== "create";
      Promise.resolve(nb.setEnabled({ enabled: can })).catch(() => {});
    };
    sync();
    window.addEventListener("nova-modals", sync);
    window.addEventListener("nova-page", sync);

    let layer = null;
    const pick = () => {
      const m = topModal();
      if (m) return { kind: m.screen ? "screen" : "sheet", el: m.el?.() };
      if (pageRef.current === "chat") return { kind: "chat", el: document.querySelector(".nv-chat-root") };
      if (pageRef.current !== "create") return { kind: "tab", el: pageRef.current === "story" ? document.querySelector(".nv-story") : pageEl.current };
      return null;
    };
    const paint = (l, p) => {
      const s = l.el?.style;
      if (!s) return;
      stop(l.el);
      if (l.kind === "sheet") set(l.el, { y: p * 32, scale: 1 - p * .06 });
      else if (l.kind === "tab") set(l.el, { x: p * 56, opacity: 1 - p * .35 });
      else {
        set(l.el, { x: p * layoutViewport().width * .12, scale: 1 - p * .1 });
        s.borderRadius = `${Math.round(p * 32)}px`;
        s.overflow = "hidden";
      }
    };
    const clear = (l) => {
      const s = l.el?.style;
      if (!s) return;
      set(l.el, { clearProps: "transform,opacity,borderRadius,overflow" });
    };
    const handles = [
      nb.addListener("start", ({ progress = 0 } = {}) => {
        layer = pick();
        if (!layer?.el) { layer = null; return; }
        if (layer.kind === "chat") setPeek(true);
        paint(layer, progress);
      }),
      nb.addListener("progress", ({ progress = 0 } = {}) => { if (layer) paint(layer, progress); }),
      nb.addListener("cancel", () => {
        const l = layer;
        layer = null;
        if (!l?.el) return;
        tween(l.el, { x: 0, y: 0, scale: 1, opacity: 1, duration: .22, onComplete: () => { clear(l); setPeek(false); } });
      }),
      nb.addListener("commit", () => {
        const l = layer;
        layer = null;
        /* three-button navigation and older Android: no gesture, just back */
        if (!l?.el) { goBack(); return; }
        tween(l.el, { x: l.kind === "sheet" ? 0 : l.kind === "tab" ? 120 : layoutViewport().width, ...(l.kind === "sheet" ? { scale: .92 } : {}), opacity: 0, duration: .18, onComplete: () => {
          goBack({ instant: true }); clear(l); setPeek(false);
        } });
      }),
    ];
    return () => {
      window.removeEventListener("nova-modals", sync);
      window.removeEventListener("nova-page", sync);
      handles.forEach((h) => Promise.resolve(h).then((x) => x?.remove?.()).catch(() => {}));
      nb.destroy?.();
    };
  }, [goBack]);
  useEffect(() => { window.dispatchEvent(new Event("nova-page")); }, [page, editing]);

  /* Android hardware back. Reached through Capacitor's global plugin
     registry rather than a bare import, so the web build never depends
     on the plugin being installed — if it is missing this simply does
     nothing and the browser handler below still covers the PWA. */
  useEffect(() => {
    const CapApp = window.Capacitor?.Plugins?.App;
    if (!CapApp?.addListener) return;
    let handle;
    let cancelled = false;
    Promise.resolve(
      CapApp.addListener("backButton", () => {
        if (!goBack()) CapApp.exitApp?.();
      })
    )
      .then((h) => {
        if (cancelled) h?.remove?.();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      handle?.remove?.();
    };
  }, [goBack]);

  /* browser / PWA back gesture */
  useEffect(() => {
    const onPop = () => {
      if (goBack()) window.history.pushState(null, "");
    };
    window.history.pushState(null, "");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [goBack]);

  /* Used by the card writer's model row. It patches settings without the
     caller needing the whole object, and reads the previous state rather than
     a value captured at render time. */
  const patchSettings = useCallback((patch) => {
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  }, [update]);

  const saveEntity = (type, saved) => {
    /* when it last changed, so syncing through the Bridge keeps the newer
       copy of something edited on two devices (lib/sync.js) */
    const item = { ...saved, updatedAt: Date.now() };
    const list = data[type];
    const exists = list.some((x) => x.id === item.id);
    update({ [type]: exists ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item] });
    /* an editor opened from a chat (its Persona tab) hears what was saved */
    editing?.onSaved?.(item);
    setEditing(null);
  };

  const scheme = useResolvedScheme(data.appearance?.scheme);
  useLayoutEffect(() => {
    applyUiScale(data.appearance?.uiScale);
  }, [data.appearance?.uiScale]);
  useEffect(() => () => applyUiScale(1), []);

  /* a tab shows when it is the page, and under the chat while a back
     gesture is peeking at the tab the chat will return to */
  const shows = (p) => page === p || (peek && page === "chat" && (desktop ? "create" : chatOrigin || "history") === p);
  const createData = useWhileShown(data, page === "create");
  const historyData = useWhileShown(data, shows("history"));
  const historyChats = useWhileShown(chats, shows("history"));
  const settingsData = useWhileShown(data, page === "settings");
  /* what the tabs call, as one object that never changes, so a hidden tab
     is not re-rendered just because a handler was made again */
  const pageActions = useStableActions({
    edit: (type, item, onSaved) => setEditing({ type, item, onSaved }),
    startChat,
    startGroupChat,
    openChat: (id, o) => openChatFrom(page, id, o),
    openStory,
    blankStory,
    goTab,
    newChat: () => setAsk({ kind: "new" }),
    /* Ctrl+1: the chat you were last in, else the newest, else the Library */
    goChats: (o) => {
      if (!desktop) { goTab("history", o); return; }
      const last = chats.find((c) => c.id === activeChatId) || chats[0];
      if (last) openChatFrom(page, last.id, o); else goTab("create", o);
    },
    nextChat: (by, o) => {
      if (!chats.length) return;
      const at = page === "chat" ? chats.findIndex((c) => c.id === activeChatId) : -1;
      const to = at < 0 ? chats.find((c) => c.id === activeChatId) || chats[0] : chats[Math.max(0, Math.min(chats.length - 1, at + by))];
      openChatFrom(page, to.id, o);
    },
    toggleSide: () => update((d) => ({ ...d, appearance: { ...d.appearance, sidebar: d.appearance?.sidebar === "open" ? "closed" : "open" } })),
    toggleScheme: () => update((d) => ({ ...d, appearance: { ...d.appearance, scheme: light ? "dark" : "light" } })),
    /* a page inside Settings, a tab of the Library, or its file picker */
    section: (to, id, { action, byKey } = {}) => {
      openSection(to, id, action);
      goTab(to, { still: byKey });
    },
  });
  const [lookAround, setLookAround] = useState(false);
  /* what is in front of the pages: { kind: "new" | "search" | "keys", … } */
  const [ask, setAsk] = useState(null);
  const { about, tools, node: chatMenus } = useChatTools({ data, update, openChat: pageActions.openChat });
  useEffect(() => {
    const open = (e) => setAsk({ kind: "search", query: e.detail?.query || "" });
    const fresh = (e) => setAsk({ kind: "new", first: e.detail?.first });
    window.addEventListener("nova-command", open);
    window.addEventListener("nova-new-chat", fresh);
    return () => { window.removeEventListener("nova-command", open); window.removeEventListener("nova-new-chat", fresh); };
  }, []);
  useCommandKeys(() => !!topModal());

  const needsKey = useNeedsSetup(data.settings);
  const motionRoot = useRef(null);
  useMotionRoot(motionRoot, data.appearance?.motion || "full");
  const ap = data.appearance;
  /* a skin drawn for one mode (Aero is light) wears it whatever Mode says */
  /* Look → Skin in chats off: the skin stays on everywhere, bubbles, bar and
     buttons of the chat included; only the chat's background is dropped,
     for a solid black or white page (ChatPage `plain`) */
  const plainChat = page === "chat" && ap.skinInChat !== true;
  const worn = skinOf(ap);
  const light = (skinScheme(worn) || scheme) === "light";
  const skin = useSkin(worn);
  /* its layered scenes, if it has them (Nova's own; a pack's once loaded).
     A plain chat on a phone covers the whole screen, so nothing is drawn
     behind it then (except while a back swipe peeks at the page under it);
     on a desktop the sidebar beside it still sits on the scene. */
  const behindChat = !plainChat || desktop || peek;
  const sceneSet = !behindChat ? null : worn === "nova" || skin ? sceneSetOf(worn) : null;
  /* the desktop app's Nova Bridge window wears the same skin */
  const skinId = skinOf(ap);
  useEffect(() => { window.novaDesktop?.setSkin?.(skinId); }, [skinId]);
  /* and the desktop window's title bar, light or dark with the app */
  useEffect(() => { window.novaDesktop?.setScheme?.(light ? "light" : "dark"); }, [light]);
  /* the app's icon: the skin's own, or the one picked in Look (skins/icons.js) */
  const iconId = appIconOf(ap);
  useEffect(() => { if (loaded) applyAppIcon(iconId); }, [iconId, loaded]);
  const SkinBackground = skin?.Background;
  /* which of the skin's backgrounds is chosen, for its stylesheet and its
     shader (html[data-scene-id], data-scene-ix) */
  const sceneNow = sceneSet ? sceneSet.scenes.findIndex((s) => s.id === ap.scenes?.[worn]) : -1;
  const sceneIx = sceneSet ? Math.max(0, sceneNow) : -1;
  const sceneKey = sceneSet ? sceneSet.scenes[sceneIx]?.id : null;
  useEffect(() => {
    const root = document.documentElement;
    if (sceneKey) { root.dataset.sceneId = sceneKey; root.dataset.sceneIx = String(sceneIx); }
    else { delete root.dataset.sceneId; delete root.dataset.sceneIx; }
  }, [sceneKey, sceneIx]);
  /* for the next startup screen, which shows before the saved data loads */
  useEffect(() => { try { localStorage.setItem("nova-scheme", light ? "light" : "dark"); } catch { /* private mode */ } }, [light]);
  setKeyLight(ap.keyLight !== false);

  /* the shell's own entries of Ctrl+K and its keys; pages add theirs */
  const twoSchemes = !skinScheme(worn);
  useCommands(() => {
    const go = pageActions, still = (fn) => ({ byKey } = {}) => fn({ still: byKey });
    return [
      { id: "new", label: "New chat", icon: SquarePen, key: "mod+n", words: "start", run: go.newChat },
      { id: "search", label: "Search", key: "mod+k", menu: false, run: () => setAsk({ kind: "search", byKey: true }) },
      { id: "chats", label: "Go to chats", icon: MessagesSquare, key: "mod+1", run: still(go.goChats) },
      { id: "library", label: "Go to the library", icon: LayoutGrid, key: "mod+2", words: "create", run: still((o) => go.goTab("create", o)) },
      { id: "settings", label: "Settings", icon: Cog, key: "mod+,", run: still((o) => go.goTab("settings", o)) },
      { id: "settings3", label: "Settings", key: "mod+3", menu: false, run: still((o) => go.goTab("settings", o)) },
      ...(desktop ? [
        { id: "side", label: "Open or close the sidebar", key: "mod+b", menu: false, run: go.toggleSide },
        { id: "next", label: "Next chat", key: "alt+ArrowDown", menu: false, run: still((o) => go.nextChat(1, o)) },
        { id: "prev", label: "Previous chat", key: "alt+ArrowUp", menu: false, run: still((o) => go.nextChat(-1, o)) },
      ] : []),
      { id: "character", label: "New character", icon: UserPlus, words: "create write card", run: () => go.edit("characters") },
      { id: "universe", label: "New universe", icon: Globe, words: "create world", run: () => go.edit("universes") },
      { id: "story", label: "New story", icon: BookOpen, words: "create write blank", run: () => go.blankStory() },
      { id: "card", label: "Import a card", icon: Upload, words: "file character png json charx", run: ({ byKey } = {}) => go.section("create", "characters", { action: "import", byKey }) },
      { id: "chatfile", label: "Import a chat", icon: Upload, words: "file jsonl sillytavern", run: () => tools.pickFile() },
      ...(twoSchemes ? [{ id: "scheme", label: light ? "Switch to dark" : "Switch to light", icon: light ? Moon : Sun, words: "theme toggle mode light dark", run: go.toggleScheme }] : []),
      { id: "keys", label: "Keyboard shortcuts", icon: Keyboard, key: "mod+/", words: "help hotkeys", run: () => setAsk({ kind: "keys" }) },
    ].map((c) => ({ ...c, group: "Everywhere" }));
  }, [desktop, light, twoSchemes, pageActions, tools]);

  const steps = !data.chats.length && !data.settings.hideSteps;
  /* nothing here yet: the steps are the whole page */
  const nothing = steps && !lookAround && !["characters", "universes", "personas", "lorebooks", "stories"].some((k) => data[k]?.length);

  return (
    <div
      ref={motionRoot}
      className="nv-root min-h-screen text-zinc-100 antialiased"
      data-theme={light ? "light" : "dark"}
      /* a GIF or video behind the pages: see "moving backdrops" in index.css */
      data-moving={ap.bgPreset === "custom" && (ap.bgFrame || isVideo(ap.bgImage)) ? "1" : "0"}
      data-motion={ap.motion || "full"}
      data-bubbles={ap.bubbles === "aligned" ? "aligned" : "full"}
      data-flow={ap.fx?.flow ? "1" : "0"}
      data-side={desktop && ap.sidebar !== "open" ? "closed" : undefined}
      data-scene={sceneSet && sceneKey !== "light" ? "1" : undefined}
      style={{ "--nv-bubble-scale": normalizeBubbleScale(ap.bubbleScale) }}
    >
      <WebUpdate prepare={async () => {
        do { await save(unsaved.current || data); } while (unsaved.current);
      }} />
      {fallbackOpen && data && (
        <FallbackPopup
          settings={data.settings}
          setS={(patch) => update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))}
          onClose={() => setFallbackOpen(false)}
        />
      )}
      {updateNotice && (
        <UpdateDialog
          detail={`Nova ${updateNotice.latest} · you have ${shortVersion(version)}`}
          prepare={async () => { do { await save(unsaved.current || data); } while (unsaved.current); }}
          onLater={() => setUpdateNotice(null)}
          install={(onProgress) => installUpdate(updateNotice, onProgress)}
        />
      )}
      {saveError && <div role="alert" className="bg-[var(--nv-pane-base)] text-[var(--nv-ink)] fixed top-0 inset-x-0 z-[9999] flex flex-wrap items-center justify-center gap-2 px-4 pb-3 text-sm border-b border-[var(--nv-line)]" style={{ paddingTop: "calc(var(--sa-t) + .75rem)" }}>
        <span className="mr-2">Changes not saved. Keep this tab open until you retry or export a backup.</span>
        <Button size="sm" selected onClick={() => save(unsaved.current || data).catch(() => {})}>Retry</Button>
        <Button size="sm" onClick={() => saveFile(backupName(), backupParts(data, version), "application/json").catch(() => showToast("Backup download failed", { tone: "warn" }))}>Export backup</Button>
        {restoreRecovery.current && <Button size="sm" onClick={() => saveFile(backupName(), backupParts(restoreRecovery.current, version), "application/json").catch(() => showToast("Backup download failed", { tone: "warn" }))}>Export data from before restore</Button>}
      </div>}
      {/* textured backdrop everywhere but the chat, which has its own */}
      {(page !== "chat" || peek) && !sceneSet && <PageBackdrop />}
      {/* the skin's layered scene, behind every screen (and behind a chat,
          sitting back, unless Look → Skin in chats is off) */}
      {sceneSet && <LayeredScene scenes={sceneSet.scenes} base={sceneSet.base} sceneId={ap.scenes?.[worn]} invert={worn === "nova" && light} centred={worn === "nova"} />}
      {/* a skin's own background, behind every screen and behind
          a chat with no backdrop of its own; a picture of your own covers it */}
      {SkinBackground && behindChat && <SkinBackground dark={!light} paused={ap.bgPreset === "custom" && !!ap.bgImage && page !== "chat"} />}

      {/* pages */}
      <div
        className="nv-page-host relative min-h-screen nv-safe-x"
        onTouchStart={swipe.onTouchStart}
        onTouchMove={swipe.onTouchMove}
        onTouchEnd={swipe.onTouchEnd}
        onTouchCancel={swipe.onTouchCancel}
      >
        {/* The three tabs are pre-rendered and kept: the one showing is
            visible, the others are hidden by <Activity>, which keeps them
            built (switching is instant and keeps your place) while running
            none of their effects. Showing a tab replays its entry animation,
            since an animation restarts when an element is shown again. */}
        <Activity mode={shows("create") ? "visible" : "hidden"}>
          <div className="nv-tab" data-page="create" ref={page === "create" ? pageEl : undefined}>
            {steps && (
              <FirstSteps
                hasModel={!needsKey} hasPeople={data.characters.length + data.universes.length > 0} alone={nothing}
                onModel={() => pageActions.section("settings", "model")} onWrite={() => pageActions.edit("characters")}
                onImport={() => { setLookAround(true); pageActions.section("create", "characters", { action: "import" }); }}
                onBrowse={() => { setLookAround(true); pageActions.section("create", "characters", { action: "chub" }); }} onChat={pageActions.newChat}
                onSkip={() => patchSettings({ hideSteps: true })}
              />
            )}
            <div hidden={nothing}>
            <ErrorBoundary inline resetKey={page}>
            <CreatePage
              data={createData}
              update={update}
              onEdit={pageActions.edit}
              startChat={pageActions.startChat}
              openChat={pageActions.openChat}
              openStory={pageActions.openStory}
              blankStory={pageActions.blankStory}
            />
            </ErrorBoundary>
            </div>
          </div>
        </Activity>
        <Activity mode={shows("history") ? "visible" : "hidden"}>
          <div className="nv-tab" data-page="history" ref={page === "history" ? pageEl : undefined}>
            <ErrorBoundary inline resetKey={page}>
              <HistoryPage data={historyData} chats={historyChats} about={about} tools={tools} openChat={pageActions.openChat} onNew={pageActions.newChat} />
            </ErrorBoundary>
          </div>
        </Activity>
        <Activity mode={shows("settings") ? "visible" : "hidden"}>
          <div className="nv-tab" data-page="settings" ref={page === "settings" ? pageEl : undefined}>
            <ErrorBoundary inline resetKey={page}><Suspense fallback={<PageSkeleton />}>
              <SettingsPage data={settingsData} update={update} />
            </Suspense></ErrorBoundary>
          </div>
        </Activity>
        {page === "story" && (
          <ErrorBoundary inline resetKey={activeStoryId} onBack={() => setPage("create")}><Suspense fallback={<ChatSkeleton />}>
            <StoryPage
              key={activeStoryId}
              data={data}
              update={update}
              storyId={activeStoryId}
              goBack={() => navigate("close", () => setPage("create"))}
              goSettings={() => navigate("close", () => setPage("settings"))}
            />
          </Suspense></ErrorBoundary>
        )}
        {page === "chat" && (
          <ErrorBoundary inline resetKey={activeChatId} onBack={goBackFromChat}><Suspense fallback={<ChatSkeleton />}>
            <ChatPage
              data={data}
              chatId={activeChatId}
              update={update}
              goBack={goBackFromChat}
              goSettings={() => navigate("close", () => setPage("settings"))}
              openChat={(id) => setActiveChatId(id)}
              onEdit={pageActions.edit}
              plain={plainChat ? (light ? "light" : "dark") : undefined}
            />
          </Suspense></ErrorBoundary>
        )}
      </div>

      {desktop
        ? <Sidebar
            data={data} chats={chats} about={about} tools={tools} page={page} activeChatId={activeChatId} closed={ap.sidebar !== "open"} needsKey={needsKey}
            onToggle={pageActions.toggleSide} onNew={pageActions.newChat} onPage={pageActions.goTab} onOpen={pageActions.openChat}
          />
        : page !== "chat" && page !== "story" && <BottomBar page={page} onPage={pageActions.goTab} needsKey={needsKey} />}

      {chatMenus}
      {ask?.kind === "new" && (
        <NewChat
          data={data} last={chats[0]} first={ask.first} onClose={() => setAsk(null)}
          onStart={pageActions.startChat} onStartGroup={pageActions.startGroupChat}
          onWrite={() => pageActions.edit("characters")} onImport={() => pageActions.section("create", "characters", { action: "import" })}
        />
      )}
      {ask?.kind === "search" && (
        <CommandMenu
          data={data} chats={chats} about={about} query={ask.query} byKey={ask.byKey} onClose={() => setAsk((a) => (a?.kind === "search" ? null : a))}
          go={{
            openChat: (id, { byKey } = {}) => pageActions.openChat(id, { still: byKey }),
            start: (kind, item) => setAsk({ kind: "new", first: { kind, item } }),
            edit: pageActions.edit, openStory: pageActions.openStory, section: pageActions.section,
          }}
        />
      )}
      {ask?.kind === "keys" && <Shortcuts onClose={() => setAsk(null)} />}

      {/* create / edit modals */}
      {editing && (
        <ErrorBoundary popup resetKey={editing} onBack={() => setEditing(null)}><Suspense fallback={<ScreenSkeleton />}>
          {editing.type === "personas" && (
            <PersonaForm key={editing.item?.id} initial={editing.item} settings={data.settings} onSave={(f) => saveEntity("personas", f)} onSettings={patchSettings} onClose={() => setEditing(null)} />
          )}
          {editing.type === "characters" && (
            <CharacterForm key={editing.item?.id} initial={editing.item} settings={data.settings} onSave={(f) => saveEntity("characters", f)} onSettings={patchSettings} onClose={() => setEditing(null)} />
          )}
          {editing.type === "lorebooks" && (
            <LorebookForm initial={editing.item} onSave={(b) => saveEntity("lorebooks", b)} onClose={() => setEditing(null)} />
          )}
          {editing.type === "stories" && (
            <StoryForm initial={editing.item} onSave={(f) => saveEntity("stories", f)} onClose={() => setEditing(null)} />
          )}
          {editing.type === "universes" && (
            <UniverseForm key={editing.item?.id} initial={editing.item} existingCharacters={data.characters} settings={data.settings} onSave={(f) => saveEntity("universes", f)} onSettings={patchSettings} onClose={() => setEditing(null)} />
          )}
        </Suspense></ErrorBoundary>
      )}

      <ChatDataSource data={data} />
      <div className="nv-top">
      <ActivityIsland canOpen={(job) => !!(job.owner?.chatId || ["characters", "personas", "universes"].includes(job.owner?.cardKind))} onOpen={(job) => {
        if (["characters", "personas", "universes"].includes(job.owner?.cardKind)) {
          /* the job's own card: the one being rewritten, or a new one */
          const type = job.owner.cardKind;
          const itemId = job.owner.itemId || null;
          const open = editingRef.current;
          const detail = { kind: type, itemId };
          if (open?.type === type && (open.item?.id || null) === itemId) {
            window.dispatchEvent(new CustomEvent("nova-card-studio", { detail }));
            return;
          }
          const item = itemId ? (data[type] || []).find((x) => x.id === itemId) || null : null;
          if (itemId && !item) { showToast("That card is gone. Its draft is still on the island."); return; }
          /* another form may be open: its edits are not thrown away unasked */
          leaveForms(() => {
            requestActivityOpen(job.id);
            setEditing({ type, item });
            window.dispatchEvent(new CustomEvent("nova-card-studio", { detail }));
          });
          return;
        }
        const id = job.owner?.chatId;
        if (id) {
          openChatFrom(page, id);
        }
      }} />
      <Toasts scene={page} />
      </div>
      <Tooltips />
    </div>
  );
}

