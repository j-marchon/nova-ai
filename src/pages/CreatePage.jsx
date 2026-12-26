import { Suspense, lazy, useDeferredValue, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowRight, BookMarked, BookOpen, Check, ChevronRight, ChevronsLeft, Compass, Copy, FileJson, FilePlus2, History, Image, Link2, MessageSquarePlus, MoreHorizontal, Pencil, Play, Search, Sparkles, SquarePen, Trash2, Upload, UserRound, Users, X } from "lucide-react";
import { NamePrompt, PersonaPicker } from "../components/PersonaPicker.jsx";
import { ActionMenu, Block, Button, EmptyState, Modal, MoreBtn, Row, Skeleton } from "../components/ui.jsx";
import { Media } from "../components/media.jsx";
import { morphFrom, withMorph } from "../components/motion/effects.js";
import { useReorder } from "../components/reorder.js";
import { characterCardJson, characterCardPng, earlierCard, fileSafe, importCardFile, restoreCard, sameCard, saveFile, updateCard, utf8 } from "../lib/cards.js";
import { chubImport, parseChubQuery } from "../lib/chub.js";
import { fold, openNewChat, useSection } from "../lib/command.js";
import { parseLorebook, toWorldInfo } from "../lib/lore.js";
import { importStory } from "../lib/storyMode.js";
import { dropCharacter } from "../lib/scope.js";
import { removeWithUndo } from "../lib/removal.js";
import { showToast, undoToast } from "../lib/toast.js";
import { uid } from "../lib/util.js";
import { useWide } from "../lib/wide.js";
import { Bar, SECTIONS } from "./library/Bar.jsx";
import { CardGrid, LibCard, NoPicture } from "./library/Card.jsx";
import { FilterMenu, LinkImport, ViewMenu } from "./library/Menus.jsx";
import { Profile } from "./library/Profile.jsx";
import { CARD_SORTS, KIND, TYPE_KEY, blurbOf, count, nameOf, openingFirst, sizeOf, sorted } from "./library/cards.js";
import { importPersonas, importUniverses, universeFile } from "./library/files.js";

/* only loaded when Chub is opened */
const ChubBrowser = lazy(() => import("./ChubBrowser.jsx").then((m) => ({ default: m.ChubBrowser })));

const EMPTY = {
  characters: "Everyone you chat with lives here.",
  universes: "A universe is a world with its own cast, rules and places.",
  stories: "A story is a page you write together with the model.",
  personas: "A persona is who you are in a chat.",
  lorebooks: "A lorebook holds facts a chat looks up when they come up.",
};
const ACCEPT = {
  characters: ".png,.json,.charx,image/png,application/json",
  universes: ".json,application/json",
  stories: ".json,.txt,.md,.markdown,application/json,text/plain,text/markdown",
  personas: ".json,application/json",
  lorebooks: ".json,application/json",
};
/* reads one file of a tab: what it adds, by list */
const READ = {
  characters: async (f) => ({ characters: [await importCardFile(f)] }),
  universes: async (f) => ({ universes: importUniverses(await f.text()) }),
  stories: async (f) => { const r = importStory(await f.text(), f.name); return { stories: [r.story], lorebooks: r.books }; },
  personas: async (f) => ({ personas: importPersonas(await f.text()) }),
  lorebooks: async (f) => ({ lorebooks: [parseLorebook(await f.text(), f.name.replace(/\.[^.]+$/, ""))] }),
};

const FIND = { q: "", tags: [], creator: "", sort: "random", shuffle: 0 };

export function CreatePage({ data, update, onEdit, startChat, openChat, openStory, blankStory }) {
  const wide = useWide();
  const [tab, setTab] = useState("characters");
  const [chubOn, setChubOn] = useState(false);
  const [text, setText] = useState("");
  const [find, patchFind] = useState(FIND);
  const setFind = (patch) => patchFind((f) => ({ ...f, ...patch }));
  const [arranging, setArranging] = useState(false);
  const [bad, setBad] = useState([]);           // one line per file that would not import
  const [pop, setPop] = useState(null);         // { id: "view" | "new" | "link", anchor }
  const [menu, setMenu] = useState(null);       // { kind, item, anchor }
  const [profile, setProfile] = useState(null); // { kind, id }
  const [picking, setPicking] = useState(null); // { kind, item }: who you are in it
  const [naming, setNaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [regexAsk, setRegexAsk] = useState(null);
  const [again, setAgain] = useState(null);     // [{ old, fresh }]: cards imported before, now different
  const [older, setOlder] = useState(null);     // the character whose earlier versions are listed
  const [dropping, setDropping] = useState(false);
  const files = useRef(null);

  const chub = chubOn && tab === "characters", kind = KIND[tab], section = SECTIONS.find((s) => s.id === tab);
  const rowsOnly = tab === "personas" || tab === "lorebooks", words = section.words || section.label.toLowerCase();
  const list = data[tab] || [];
  const size = sizeOf(data.appearance), showBlurb = data.appearance?.cardDesc !== false;
  const sort = CARD_SORTS.some((s) => s.id === data.appearance?.cardSort) ? data.appearance.cardSort : "own";
  const setLook = (patch) => update((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const toggleSafe = () => update((d) => ({ ...d, settings: { ...d.settings, chubSafe: d.settings.chubSafe === false } }));

  const go = (id) => { setTab(id); setText(""); setFind({ q: "" }); setArranging(false); setBad([]); };
  const search = (said) => {
    if (!chub) return;
    /* "#tag" words become tag filters, added to the ones already on */
    const { q, tags } = parseChubQuery(said);
    patchFind((f) => ({ ...f, q, tags: [...new Set([...f.tags, ...tags])], sort: said && f.sort === "favorites" ? "random" : f.sort }));
    setText(q);
  };

  /* ---------- what is shown ---------- */

  /* the newest chat with each character and world, by its id */
  const latest = useMemo(() => {
    const m = new Map();
    for (const c of data.chats) {
      const id = c.universeId || c.characterId, now = m.get(id);
      if (id && (!now || c.updatedAt > now.updatedAt)) m.set(id, c);
    }
    return m;
  }, [data.chats]);
  const said = useDeferredValue(chub ? "" : fold(text).trim());
  const shown = useMemo(() => {
    const found = said ? list.filter((x) => fold(`${nameOf(x, kind)} ${blurbOf(x, kind)}`).includes(said)) : list;
    return rowsOnly ? found : sorted(found, arranging ? "own" : sort, latest);
  }, [list, said, kind, rowsOnly, arranging, sort, latest]);

  const reorder = (ids) => update((d) => {
    const byId = new Map(d[tab].map((x) => [x.id, x])), moved = new Set(ids);
    return { ...d, [tab]: [...ids.map((id) => byId.get(id)).filter(Boolean), ...d[tab].filter((x) => !moved.has(x.id))] };
  });
  const drag = useReorder({ ids: shown.map((x) => x.id), onReorder: reorder, enabled: arranging });
  const moveTo = (item, to) => {
    const ids = list.map((x) => x.id), at = ids.indexOf(item.id);
    ids.splice(Math.max(0, Math.min(ids.length - 1, to(at))), 0, ...ids.splice(at, 1));
    reorder(ids);
  };

  /* ---------- chats ---------- */

  /* playing as yourself asks for a name first; `userName` is "" when it was skipped */
  const begin = (k, item, personaId, userName) => {
    setPicking(null);
    if (!personaId && userName === undefined) { setNaming({ kind: k, item }); return; }
    setNaming(null); setProfile(null);
    startChat(k, item, personaId, personaId ? {} : { userName });
  };
  const newChat = (k, item) => { if (data.personas.length) setPicking({ kind: k, item }); else begin(k, item, ""); };
  const open = (id) => { setProfile(null); openChat(id); };

  /* The cards are memoised, so they get one lasting handle to the current
     callbacks: a saved chat anywhere must not draw every card again. */
  const actions = useRef(null);
  actions.current = {
    newChat,
    play: (k, item, lastId, el) => {
      if (!lastId) { newChat(k, item); return; }
      morphFrom(el?.querySelector(".lib-pic"));
      openChat(lastId);
    },
    open: (k, item, el) => {
      if (k === "story") { openStory?.(item.id); return; }
      if (!wide) { actions.current.play(k, item, latest.get(item.id)?.id, el); return; }
      morphFrom(el?.querySelector(".lib-pic"));
      withMorph(() => setProfile({ kind: k, id: item.id }));
    },
    menu: (k, item, anchor) => setMenu({ kind: k, item, anchor }),
  };

  /* ---------- files ---------- */

  const askRegex = (cards) => {
    const scripted = cards.filter((c) => c.regexScripts?.some((x) => !x.disabled));
    if (scripted.length) setRegexAsk(scripted);
  };
  const added = (got) => {
    const all = Object.entries(got).filter(([, items]) => items.length);
    if (!all.length) return;
    update((d) => ({ ...d, ...Object.fromEntries(all.map(([type, items]) => [type, [...items, ...(d[type] || [])]])) }));
    showToast(`Imported ${all.map(([type, items]) => (items.length === 1 ? nameOf(items[0], KIND[type]) : count(items.length, KIND[type], SECTIONS.find((s) => s.id === type).words || type))).join(" and ")}`);
    /* cards with regex scripts: asked once */
    askRegex(got.characters || []);
  };
  /* Characters you may have already: the same card again adds nothing, a
     different one asks. Returns, for each, the character to show for it. */
  const addCharacters = (cards) => {
    const news = [], asked = [], same = [];
    const shows = cards.map((fresh) => {
      const old = earlierCard(data.characters, fresh);
      if (!old) { news.push(fresh); return fresh; }
      if (sameCard(old, fresh)) same.push(old); else asked.push({ old, fresh });
      return old;
    });
    added({ characters: news });
    if (same.length) showToast(same.length === 1 ? `${same[0].name} is already in your library` : `${same.length} cards are already in your library`);
    if (asked.length) setAgain(asked);
    return shows;
  };
  const updateCards = () => {
    const to = new Map(again.map(({ old, fresh }) => [old.id, fresh]));
    update((d) => ({ ...d, characters: d.characters.map((c) => (to.has(c.id) ? updateCard(c, to.get(c.id)) : c)) }));
    showToast(again.length === 1 ? `Updated ${again[0].fresh.name}` : `Updated ${again.length} characters`);
    askRegex(again.map(({ old, fresh }) => ({ ...fresh, id: old.id })));
    setAgain(null);
  };
  const keepBoth = () => { added({ characters: again.map((x) => x.fresh) }); setAgain(null); };
  const restore = (i) => {
    const was = data.characters.find((c) => c.id === older.id);
    const put = (next) => update((d) => ({ ...d, characters: d.characters.map((c) => (c.id === older.id ? next(c) : c)) }));
    put((c) => restoreCard(c, i));
    setOlder(null);
    undoToast("Earlier version restored", () => put(() => was));
  };
  /* each file on its own, so one bad file does not stop the rest */
  const importFiles = async (chosen) => {
    const got = {}, failed = [];
    for (const f of chosen) {
      try { for (const [type, items] of Object.entries(await READ[tab](f))) (got[type] ||= []).push(...items); }
      catch (e) { const why = e.message || "It could not be read."; failed.push(why.includes(f.name) ? why : `${f.name}: ${why}`); }
    }
    setBad(failed);
    const { characters, ...rest } = got;
    added(rest);
    if (characters) addCharacters(characters);
  };
  const importCard = async (path) => { const ch = await chubImport(path); return addCharacters([ch])[0]; };
  const keepRegex = (keep) => {
    const ids = new Set(regexAsk.map((c) => c.id));
    if (!keep) update((d) => ({ ...d, characters: d.characters.map((c) => (ids.has(c.id) ? { ...c, regexScripts: (c.regexScripts || []).map((x) => ({ ...x, disabled: true })) } : c)) }));
    setRegexAsk(null);
  };
  useSection("create", (id, action) => {
    if (!TYPE_KEY[KIND[id]]) return;
    setChubOn(false); go(id);
    if (action === "chub") browse(true);
    if (action === "import") setTimeout(() => files.current?.click(), 60); // once the picker takes that tab's files
  });

  const save = async (what, name, make, mime) => {
    try { showToast(`Saved to ${await saveFile(name, await make(), mime)}`); }
    catch (e) { showToast(e.message || `Could not export the ${what}.`, { tone: "warn" }); }
  };

  /* ---------- the menus ---------- */

  /* the studio lives in the editor, which listens once it is on the page */
  const draft = () => {
    onEdit(tab, null);
    const until = Date.now() + 5000;
    const ask = () => {
      if (document.querySelector('section[aria-label^="Fill with AI"]') || Date.now() > until) return;
      window.dispatchEvent(new CustomEvent("nova-card-studio", { detail: { kind: tab, itemId: null } }));
      setTimeout(ask, 60);
    };
    setTimeout(ask, 60);
  };
  const browse = (on) => { setChubOn(on); setText(""); setFind({ q: "" }); setArranging(false); setBad([]); };
  const newActions = [
    ...(tab === "characters" ? [{ icon: Compass, label: "Browse Chub", sub: "Characters made by others", lead: true, run: () => browse(true) }] : []),
    { icon: SquarePen, label: tab === "stories" ? "Set up a story" : "Write one", sub: tab === "stories" ? "With a premise and a style" : undefined, run: () => onEdit(tab, null) },
    ...(tab === "stories" ? [{ icon: FilePlus2, label: "Blank story", sub: "An empty page, straight in", run: () => blankStory?.() }] : []),
    ...(tab === "stories" || tab === "lorebooks" ? [] : [{ icon: Sparkles, label: "Let the AI draft it", run: draft }]),
    { icon: Upload, label: "Import a file", run: () => files.current?.click() },
    ...(tab === "characters" ? [{ icon: Link2, label: "From a link", sub: "A character on chub.ai", run: () => setPop({ id: "link" }) }] : []),
  ];

  const lost = (k, id) => data.chats.filter((c) => (k === "universe" ? c.universeId === id : c.characterId === id && !dropCharacter(c, id, data.characters))).length;
  /* Gone at once, with Undo. Only a card that takes chats with it asks first. */
  const removeNow = (k, item) => { setProfile(null); removeWithUndo({ data, update, type: TYPE_KEY[k], item }); };
  const remove = (k, item) => { if ((k === "character" || k === "universe") && lost(k, item.id)) setDeleting({ kind: k, item }); else removeNow(k, item); };
  const duplicate = (k, item) => update((d) => ({ ...d, [TYPE_KEY[k]]: d[TYPE_KEY[k]].flatMap((x) => (x.id === item.id ? [x, { ...x, id: uid(), name: `${nameOf(x, k)} (copy)` }] : [x])) }));

  const menuActions = ({ kind: k, item }) => {
    if (arranging) return [
      { icon: ChevronsLeft, label: "Move to the front", run: () => moveTo(item, () => 0) },
      { icon: ArrowLeft, label: "Move back one", run: () => moveTo(item, (at) => at - 1) },
      { icon: ArrowRight, label: "Move on one", run: () => moveTo(item, (at) => at + 1) },
    ];
    const lastId = latest.get(item.id)?.id, plays = k === "character" || k === "universe", gone = plays ? lost(k, item.id) : 0;
    const file = fileSafe(nameOf(item, k));
    return [
      ...(plays && lastId ? [{ icon: Play, label: "Continue", primary: true, run: () => open(lastId) }] : []),
      ...(plays ? [{ icon: MessageSquarePlus, label: "New chat", primary: true, run: () => newChat(k, item) }] : []),
      ...(k === "story" ? [{ icon: BookOpen, label: "Open", primary: true, run: () => openStory?.(item.id) }] : []),
      ...(plays && !profile ? [{ icon: UserRound, label: "Open profile", run: () => setProfile({ kind: k, id: item.id }) }] : []),
      { icon: Pencil, label: k === "story" ? "Edit details" : "Edit", run: () => onEdit(TYPE_KEY[k], item) },
      { icon: Copy, label: "Duplicate", run: () => duplicate(k, item) },
      ...(k === "character" ? [
        { icon: Users, label: "Group chat with…", run: () => { setProfile(null); openNewChat(item.id); } },
        { icon: Image, label: "Export as a picture", sub: "PNG card", run: () => save(k, `${file}.png`, () => characterCardPng(item), "image/png") },
        { icon: FileJson, label: "Export as a file", sub: "JSON card", run: () => save(k, `${file}.json`, () => JSON.stringify(characterCardJson(item), null, 2), "application/json") },
        ...(item.versions?.length ? [{ icon: History, label: "Earlier versions", sub: "From before you updated the card", run: () => setOlder(item) }] : []),
      ] : []),
      ...(k === "universe" ? [{ icon: ArrowDownToLine, label: "Export", run: () => { const f = universeFile(item); return save(k, f.name, () => f.data, f.mime); } }] : []),
      ...(k === "lorebook" ? [{ icon: ArrowDownToLine, label: "Export", run: () => save(k, `${file}.json`, () => utf8.encode(JSON.stringify(toWorldInfo(item), null, 2)), "application/json") }] : []),
      { icon: Trash2, label: `Delete ${k}`, sub: gone ? `and its ${count(gone, "chat")}` : undefined, danger: true, run: () => remove(k, item) },
    ];
  };

  /* ---------- the page ---------- */

  const look = { size, blurb: showBlurb, setLook };
  const narrowed = find.tags.length + (find.creator ? 1 : 0) + (find.sort === "random" ? 0 : 1);
  const profiled = profile && (data[TYPE_KEY[profile.kind]] || []).find((x) => x.id === profile.id);
  const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");

  const row = (item) => {
    const name = nameOf(item, kind), n = kind === "lorebook" ? item.entries?.length : data.chats.filter((c) => c.personaId === item.id).length;
    const many = n ? (kind === "lorebook" ? count(n, "entry", "entries") : count(n, "chat")) : "";
    return (
      <Row
        key={item.id} label={name} sub={[many, blurbOf(item, kind)].filter(Boolean).join(" · ") || undefined}
        pic={kind === "lorebook" ? <BookMarked size={18} strokeWidth={1.7} aria-hidden="true" /> : item.avatar || <NoPicture name={name} />}
        onClick={() => onEdit(tab, item)}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ kind, item, anchor: e.nativeEvent.pointerType === "touch" ? undefined : { x: e.clientX, y: e.clientY } }); }}
        trailing={<MoreBtn label={`${section.one[0].toUpperCase()}${section.one.slice(1)} options`} onClick={(e) => setMenu({ kind, item, anchor: e.currentTarget })}><MoreHorizontal size={18} aria-hidden="true" /></MoreBtn>}
      />
    );
  };

  return (
    <div
      className="nv-page-wrap lib" data-drop={dropping ? "1" : undefined}
      onDragStart={(e) => e.preventDefault()}
      onDragOver={(e) => { if (isFiles(e)) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false); }}
      onDrop={(e) => { if (!isFiles(e)) return; e.preventDefault(); setDropping(false); importFiles([...e.dataTransfer.files]); }}
    >
      <Bar
        wide={wide} tab={tab} onTab={go} text={text} onText={setText} onSearch={search} hint={chub ? "Search Chub, or #tag" : `Search ${words}`}
        chub={chub}
        view={rowsOnly ? null : chub ? { word: "Filter", count: narrowed } : { word: "View" }}
        onView={(anchor) => setPop({ id: "view", anchor })} onNew={(anchor) => setPop({ id: "new", anchor })}
      />
      <input
        ref={files} type="file" multiple hidden accept={ACCEPT[tab]}
        onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ""; if (f.length) importFiles(f); }}
      />

      {bad.length > 0 && (
        <div role="alert" className="lib-note">
          <div className="min-w-0 flex-1">{bad.map((line, i) => <p key={i} className="break-words">{line}</p>)}</div>
          <Button variant="icon" icon={X} onClick={() => setBad([])} aria-label="Dismiss" />
        </div>
      )}
      {arranging && (
        <div className="lib-note" role="status">
          <p className="min-w-0 flex-1">{wide ? "Drag a card to its place, or press it to move it." : "Hold a card and drag it, or tap it to move it."}</p>
          <Button size="sm" icon={Check} onClick={() => setArranging(false)}>Done</Button>
        </div>
      )}

      {tab === "characters" && !arranging && (chub || list.length > 0) && (
        <button type="button" className="lib-chub" aria-pressed={chub} aria-label="Browse Chub" onClick={() => browse(!chub)}>
          {chub ? <ArrowLeft aria-hidden="true" /> : <Compass aria-hidden="true" />}
          <span className="nv-row-text">
            <span className="nv-row-label">{chub ? "Back to your characters" : "Browse Chub"}</span>
            {!chub && <span className="nv-row-sub">Thousands of characters made by others</span>}
          </span>
          {!chub && <ChevronRight size={18} aria-hidden="true" />}
        </button>
      )}

      {chub ? (
        <Suspense fallback={<CardGrid size={size} count={0}>{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="lib-ghost" />)}</CardGrid>}>
          <ChubBrowser data={data} update={update} find={find} setFind={setFind} setText={setText} size={size} blurb={showBlurb} importCard={importCard} onStartChat={(ch) => newChat("character", ch)} />
        </Suspense>
      ) : !list.length ? (
        <section className="lib-empty">
          <p>{EMPTY[tab]}</p>
          <Block>{newActions.map((a) => <Row key={a.label} icon={a.icon} label={a.label} sub={a.sub} data-lead={a.lead ? "1" : undefined} onClick={a.run} />)}</Block>
        </section>
      ) : !shown.length ? (
        <EmptyState icon={Search} title={`No ${words} found`} subtitle={`Nothing matches "${text.trim()}".`} action={<Button onClick={() => setText("")}>Clear search</Button>} />
      ) : rowsOnly ? (
        <div className="lib-rows">{shown.map(row)}</div>
      ) : (
        <CardGrid key={tab} size={size} wide={tab !== "characters"} count={shown.length}>
          {shown.map((item) => (
            <div key={item.id} {...(arranging ? drag.item(item.id) : null)}>
              <LibCard kind={kind} item={item} name={nameOf(item, kind)} blurb={showBlurb ? blurbOf(item, kind) : ""} lastId={latest.get(item.id)?.id} desk={wide} arranging={arranging} actions={actions} />
            </div>
          ))}
        </CardGrid>
      )}

      {pop?.id === "view" && (chub
        ? <FilterMenu {...look} anchor={pop.anchor} onClose={() => setPop(null)} find={find} setFind={setFind} safe={data.settings.chubSafe !== false} toggleSafe={toggleSafe} />
        : <ViewMenu {...look} anchor={pop.anchor} onClose={() => setPop(null)} sort={sort} canArrange={list.length > 1} onArrange={() => { setText(""); setLook({ cardSort: "own" }); setArranging(true); }} />)}
      {pop?.id === "new" && <ActionMenu title={`New ${section.one}`} anchor={pop.anchor} onClose={() => setPop((p) => (p?.id === "new" ? null : p))} actions={newActions} />}
      {pop?.id === "link" && <LinkImport onClose={() => setPop(null)} run={async (path) => { const ch = await importCard(path); setProfile({ kind: "character", id: ch.id }); }} />}

      {profiled && (
        <Profile
          kind={profile.kind} item={profiled} chats={data.chats.filter((c) => (profile.kind === "universe" ? c.universeId : c.characterId) === profiled.id)}
          onClose={() => setProfile(null)} onOpenChat={open} onNewChat={() => newChat(profile.kind, profiled)}
          onStartWith={(id) => newChat(profile.kind, openingFirst(profiled, id))}
          onEdit={() => onEdit(TYPE_KEY[profile.kind], profiled)} onMenu={(anchor) => setMenu({ kind: profile.kind, item: profiled, anchor })}
        />
      )}
      {menu && (
        <ActionMenu
          title={nameOf(menu.item, menu.kind)} anchor={menu.anchor} onClose={() => setMenu(null)} actions={menuActions(menu)}
          preview={menu.kind !== "lorebook" && (
            <div className="lib-preview">
              <span className="nv-row-pic">{menu.item.avatar ? <Media src={menu.item.avatar} alt="" thumb={160} /> : <NoPicture name={nameOf(menu.item, menu.kind)} />}</span>
              <p className="nv-sub">{blurbOf(menu.item, menu.kind) || section.one}</p>
            </div>
          )}
        />
      )}

      {again && (
        <Modal title={again.length === 1 ? "You have this card" : "You have these cards"} popup onClose={() => setAgain(null)}>
          {again.length > 1 && <ul className="text-sm space-y-1 mb-3">{again.map(({ old }) => <li key={old.id}>{old.name}</li>)}</ul>}
          <p className="text-sm leading-relaxed">
            {again.length === 1 ? <>This copy of <span className="font-semibold">{again[0].old.name}</span> is different.</> : "These copies are different."} Updating keeps your chats, and you can go back to the version you have now.
          </p>
          <div className="flex items-center gap-2 mt-5">
            <Button onClick={keepBoth} className="flex-1">Keep both</Button>
            <Button variant="primary" onClick={updateCards} className="flex-1">Update</Button>
          </div>
        </Modal>
      )}
      {older && (
        <Modal title="Earlier versions" popup onClose={() => setOlder(null)}>
          <Block>
            {older.versions.map((v, i) => (
              <Row key={v.at} pic={v.card.avatar || undefined} label={v.card.characterVersion ? `Version ${v.card.characterVersion}` : v.card.name} sub={`Replaced ${new Date(v.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`} value="Restore" chevron={false} onClick={() => restore(i)} />
            ))}
          </Block>
        </Modal>
      )}
      {regexAsk && !again && (
        <Modal title="Regex scripts" onClose={() => keepRegex(false)}>
          {regexAsk.length === 1
            ? <p className="text-sm">This card has {count(regexAsk[0].regexScripts.length, "regex script")}.</p>
            : <ul className="text-sm space-y-1">{regexAsk.map((c) => <li key={c.id}>{c.name} · {count(c.regexScripts.length, "regex script")}</li>)}</ul>}
          <div className="flex items-center gap-2 mt-5">
            <Button onClick={() => keepRegex(false)} className="flex-1">Skip</Button>
            <Button variant="primary" onClick={() => keepRegex(true)} className="flex-1">Keep</Button>
          </div>
        </Modal>
      )}
      {deleting && (
        <Modal title={`Delete ${deleting.kind}`} popup onClose={() => setDeleting(null)}>
          <p className="text-sm leading-relaxed">Delete <span className="font-semibold">{nameOf(deleting.item, deleting.kind)}</span>? {count(lost(deleting.kind, deleting.item.id), "chat")} will be deleted too.</p>
          <div className="flex items-center gap-2 mt-5">
            <Button onClick={() => setDeleting(null)} className="flex-1">Cancel</Button>
            <Button variant="danger" onClick={() => { removeNow(deleting.kind, deleting.item); setDeleting(null); }} className="flex-1">Delete</Button>
          </div>
        </Modal>
      )}
      {picking && <PersonaPicker personas={data.personas} onPick={(id) => begin(picking.kind, picking.item, id)} onClose={() => setPicking(null)} />}
      {naming && <NamePrompt onUse={(name) => begin(naming.kind, naming.item, "", name)} onCancel={() => begin(naming.kind, naming.item, "", "")} />}
    </div>
  );
}
