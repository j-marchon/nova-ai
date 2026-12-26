import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, BookOpen, Check, Download, Ellipsis, Plus, Search, Upload, X } from "lucide-react";
import { DeleteRow } from "./DeleteRow.jsx";
import { EditorPage, TextField } from "./EditorPage.jsx";
import { Fold, SelectRow } from "./SettingRows.jsx";
import { ActionMenu, Block, Button, EmptyState, Modal, Segmented, TextInput, ToggleRow, useEdited } from "./ui.jsx";
import { fileSafe, saveFile, utf8 } from "../lib/cards.js";
import { entryLabel, lorePlace, loreRules, newBook, newEntry, parseLorebook, toWorldInfo } from "../lib/lore.js";
import { showToast, undoToast } from "../lib/toast.js";
import { useWide } from "../lib/wide.js";

/* ---------- lorebook editor ----------

   One page for both kinds of book: a standalone one from the Lorebooks tab,
   and the one a card carries. The entries and the open one stand side by
   side on a desktop; on a phone the open one is a page over the list.

   Keys are typed as a comma-separated line. They are kept as that raw text
   while the page is open (splitting on every keystroke would eat the comma
   before the next key could be typed) and turned into lists on save. */

const keyText = (list) => (list || []).join(", ");
const keyList = (text) => String(text || "").split(",").map((k) => k.trim()).filter(Boolean);

const toDraft = (e) => ({ ...e, keysText: keyText(e.keys), secondaryText: keyText(e.secondaryKeys) });
/* the Advanced numbers and what a blank one means */
const ADVANCED_NUMBERS = { probability: 100, sticky: 0, cooldown: 0, delay: 0, groupWeight: 100, scanDepth: null };
const numOr = (v, d) => (v === "" || v == null || !Number.isFinite(Number(v)) ? d : Math.max(0, Number(v)));

const fromDraft = ({ keysText, secondaryText, ...e }) => {
  const secondaryKeys = keyList(secondaryText);
  const order = e.order === "" || !Number.isFinite(Number(e.order)) ? 100 : Number(e.order);
  for (const [k, d] of Object.entries(ADVANCED_NUMBERS)) if (k in e) e[k] = numOr(e[k], d);
  if ("probability" in e) e.probability = Math.min(100, e.probability);
  return { ...e, order, keys: keyList(keysText), secondaryKeys, selective: !!e.selective && secondaryKeys.length > 0 };
};

/* An entry's place and budget rule live in what it was imported with
   (lorePlace, loreRules), under both names the formats use. */
const PLACES = [
  ["before", "Before the character"], ["after", "After the character"],
  ["emTop", "Before the example talk"], ["emBottom", "After the example talk"],
  ["anTop", "Before the author's note"], ["anBottom", "After the author's note"],
  ["depth", "Between messages"], ["outlet", "Where a prompt asks for it"],
];
const PLACE_NUMBER = { before: 0, after: 1, anTop: 2, anBottom: 3, depth: 4, emTop: 5, emBottom: 6, outlet: 7 };
const ROLES = ["system", "user", "assistant"];
export const placeEntry = (e, patch) => {
  const x = e.imported || {};
  const flat = {}, ext = {};
  if ("where" in patch) flat.position = ext.position = PLACE_NUMBER[patch.where];
  if ("depth" in patch) flat.depth = ext.depth = patch.depth;
  if ("role" in patch) flat.role = ext.role = ROLES.indexOf(patch.role);
  if ("ignoreBudget" in patch) flat.ignoreBudget = ext.ignore_budget = patch.ignoreBudget;
  if ("outletName" in patch) flat.outletName = ext.outlet_name = patch.outletName;
  return { imported: { ...x, ...flat, extensions: { ...x.extensions, ...ext } } };
};

const FILTERS = [{ id: "all", label: "All" }, { id: "on", label: "On" }, { id: "off", label: "Off" }, { id: "always", label: "Always on" }];
const SORTS = [["added", "As added"], ["name", "By name"], ["priority", "By priority"]];
const isOn = { all: () => true, on: (e) => e.enabled !== false, off: (e) => e.enabled === false, always: (e) => !!e.constant && e.enabled !== false };

export function entriesShown(entries, { q, filter, sort }) {
  const words = q.trim().toLowerCase();
  const found = entries.filter((e) => isOn[filter](e) && (!words || `${e.comment}\n${e.keysText}\n${e.secondaryText}\n${e.content}`.toLowerCase().includes(words)));
  if (sort === "name") {
    const by = new Map(found.map((e) => [e, labelOf(e)]));
    const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    return found.sort((a, b) => compare(by.get(a), by.get(b)));
  }
  if (sort === "priority") return found.sort((a, b) => (Number(b.order) || 0) - (Number(a.order) || 0));
  return found;
}
const labelOf = (e) => entryLabel({ comment: e.comment, keys: keyList(e.keysText) });

/* Rows of one height; over 60 only those in view (and a few around) are in
   the page. `seek`: the row to bring into view. */
const ROW = 60, FEW = 60, AROUND = 8;
function EntryRows({ entries, openId, onOpen, seek }) {
  const root = useRef(null);
  const [from, setFrom] = useState(0);
  const [fit, setFit] = useState(24);
  const all = entries.length <= FEW;
  const box = () => root.current?.closest(".nv-lore-scroll, .overflow-y-auto");
  useEffect(() => {
    const el = box();
    if (all || !el) return;
    const look = () => {
      const above = el.getBoundingClientRect().top - root.current.getBoundingClientRect().top;
      const scale = root.current.getBoundingClientRect().height / root.current.offsetHeight || 1;
      setFrom(Math.max(0, Math.floor(above / scale / ROW) - AROUND));
      setFit(Math.ceil((el.clientHeight || 800) / ROW) + AROUND * 2);
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { el.removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, [all, entries.length]);
  useLayoutEffect(() => {
    const el = box(), i = entries.findIndex((e) => e.id === seek);
    if (!el || i < 0 || !el.clientHeight) return;
    const top = root.current.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop + i * ROW;
    if (top < el.scrollTop || top + ROW > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek]);
  const first = all ? 0 : Math.min(from, Math.max(0, entries.length - fit));
  const shown = all ? entries : entries.slice(first, first + fit);
  return (
    <ul ref={root} className="nv-lore-rows" style={{ height: entries.length * ROW }}>
      {shown.map((e, i) => {
        const off = e.enabled === false;
        return (
          <li key={e.id} style={{ top: (first + i) * ROW }}>
            <button type="button" className="nv-lore-row" data-off={off ? "1" : undefined} aria-current={openId === e.id ? "true" : undefined} onClick={() => onOpen(e.id)}>
              <span className="nv-ed-item-text"><span>{labelOf(e)}</span><span>{e.content.slice(0, 120) || "No text yet"}</span></span>
              {(off || e.constant) && <span className="nv-ed-note">{off ? "Off" : "Always on"}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* One entry: its words and text, then when and where it goes in. */
function EntryFields({ e, set, onDelete }) {
  const place = lorePlace(e), rules = loreRules(e);
  const number = (k, label, placeholder, hint, extra) => (
    <TextField line label={label} type="number" min="0" inputMode="numeric" placeholder={placeholder} hint={hint}
      value={k === "probability" && e.useProbability === false ? "" : e[k] ?? ""}
      onChange={(v) => set({ [k]: v === "" ? "" : Number(v), ...extra })} />
  );
  const chance = e.useProbability === false ? 100 : numOr(e.probability, 100);
  const when = e.constant ? "Always" : [e.selective && "Two sets of words", chance < 100 && `${chance}% of the time`].filter(Boolean).join(", ") || "Its words come up";
  return (
    <div className="nv-ed-fields">
      <TextField line label="Title" value={e.comment} onChange={(v) => set({ comment: v })} placeholder="Only for you, not sent" />
      <TextField line label="Keywords" value={e.keysText} onChange={(v) => set({ keysText: v })} placeholder="Vale, the valley, /val+ey/"
        hint={e.constant ? "Always on, so it does not wait for these." : "Separated by commas. Any of them brings the entry in."} />
      <TextField label="Text" rows={6} value={e.content} onChange={(v) => set({ content: v })} placeholder="What the model should know when this comes up" />
      <Block>
        <ToggleRow title="Enabled" on={e.enabled !== false} onClick={() => set({ enabled: e.enabled === false })} />
        <ToggleRow title="Always on" sub="Sent with every reply, whatever is said" on={!!e.constant} onClick={() => set({ constant: !e.constant })} />
      </Block>
      <Block>
        <Fold label="When" value={when}>
          <div className="nv-ed-fields">
            <div className="nv-ed-toggles">
              <ToggleRow title="Match case" on={!!e.caseSensitive} onClick={() => set({ caseSensitive: !e.caseSensitive })} />
              <ToggleRow title="Whole words" on={e.matchWholeWords !== false} onClick={() => set({ matchWholeWords: e.matchWholeWords === false ? null : false })} />
              <ToggleRow title="Check second keywords" on={!!e.selective} onClick={() => set({ selective: !e.selective })} />
            </div>
            {e.selective && <>
              <TextField line label="Second keywords" value={e.secondaryText} onChange={(v) => set({ secondaryText: v })} placeholder="Separated by commas" />
              <div>
                <p className="nv-label mb-1.5">Comes in when the second words are there</p>
                <Segmented value={e.logic || "and_any"} onChange={(logic) => set({ logic })} options={[
                  { id: "and_any", label: "Any" }, { id: "and_all", label: "All" }, { id: "not_any", label: "None" }, { id: "not_all", label: "Not all" },
                ]} />
              </div>
            </>}
            <div className="nv-ed-pair">
              {number("probability", "Chance %", "100", "How often it comes in when it could", { useProbability: true })}
              {number("scanDepth", "Messages to read", "Default", "How far back its words are looked for")}
              {number("sticky", "Stays for", "0", "Messages it stays in after its words")}
              {number("cooldown", "Rests for", "0", "Messages before it can come in again")}
              {number("delay", "Waits for", "0", "Messages a chat needs before it can come in")}
            </div>
            <div className="nv-ed-toggles">
              <ToggleRow title="Not triggered by other entries" on={!!e.excludeRecursion} onClick={() => set({ excludeRecursion: !e.excludeRecursion })} />
              <ToggleRow title="Doesn't trigger other entries" on={!!e.preventRecursion} onClick={() => set({ preventRecursion: !e.preventRecursion })} />
              <ToggleRow title="Only triggered by other entries" on={!!e.delayUntilRecursion} onClick={() => set({ delayUntilRecursion: e.delayUntilRecursion ? 0 : 1 })} />
            </div>
            <TextField line label="Group" value={e.group || ""} onChange={(v) => set({ group: v })} placeholder="None" hint="Of the entries that share a group, one comes in at a time." />
            {e.group?.trim() && <>
              {number("groupWeight", "Group weight", "100", "A higher number is picked more often")}
              <div className="nv-ed-toggles">
                <ToggleRow title="Prioritize in group" on={!!e.groupOverride} onClick={() => set({ groupOverride: !e.groupOverride })} />
                <ToggleRow title="Group scoring" sub="The entry with the most words found wins" on={!!e.useGroupScoring} onClick={() => set({ useGroupScoring: e.useGroupScoring ? null : true })} />
              </div>
            </>}
          </div>
        </Fold>
        <Fold label="Where" value={PLACES.find(([id]) => id === place.where)?.[1]}>
          <div className="nv-ed-fields">
            <div className="nv-ed-toggles">
              <SelectRow label="Place" value={place.where} options={PLACES.map(([value, label]) => ({ value, label }))} onChange={(where) => set(placeEntry(e, { where }))} />
              {place.where === "depth" && <SelectRow label="Written as" value={place.role} options={[{ value: "system", label: "System" }, { value: "user", label: "User" }, { value: "assistant", label: "Assistant" }]} onChange={(role) => set(placeEntry(e, { role }))} />}
              <ToggleRow title="Keep over budget" sub="Sent even when the lorebooks are over their limit" on={rules.ignoreBudget} onClick={() => set(placeEntry(e, { ignoreBudget: !rules.ignoreBudget }))} />
            </div>
            <div className="nv-ed-pair">
              {place.where === "depth" && <TextField line label="Messages from the end" type="number" min="0" inputMode="numeric" value={place.depth} onChange={(v) => set(placeEntry(e, { depth: Number(v) || 0 }))} />}
              {place.where === "outlet" && <TextField line label="Outlet name" value={rules.outletName} onChange={(v) => set(placeEntry(e, { outletName: v }))} placeholder="For {{outlet::name}}" />}
              <TextField line label="Priority" type="number" value={e.order} onChange={(v) => set({ order: v === "" ? "" : Number(v) })} hint="Higher goes in first and nearer the chat" />
            </div>
            {rules.characterFilter && <p className="nv-meta">The file it came from limits it to certain characters. That is kept.</p>}
          </div>
        </Fold>
      </Block>
      <DeleteRow label="Delete entry" onConfirm={onDelete} />
    </div>
  );
}

export function LorebookForm({ initial, title, onSave, onClose, embeddedIn }) {
  const wide = useWide();
  const [book, setBook] = useState(() => {
    const b = initial || newBook();
    return { ...b, entries: (b.entries || []).map(toDraft) };
  });
  const dirty = useEdited(book);
  const [openId, setOpenId] = useState(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("added");
  const [menu, setMenu] = useState(null); // { at, what: "more" | "sort" }
  const [err, setErr] = useState(null);
  const file = useRef(null);

  const search = useDeferredValue(q);
  const shown = useMemo(() => entriesShown(book.entries, { q: search, filter, sort }), [book.entries, search, filter, sort]);
  const open = book.entries.find((e) => e.id === openId) || (wide ? shown[0] : null);

  const setEntry = (id, patch) =>
    setBook((b) => ({ ...b, entries: b.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const addEntry = () => {
    const e = toDraft(newEntry());
    setBook((b) => ({ ...b, entries: [...b.entries, e] }));
    setQ("");
    setFilter("all");
    setOpenId(e.id);
  };
  const dropEntry = (e) => {
    const i = book.entries.indexOf(e);
    setOpenId(null);
    setBook((b) => ({ ...b, entries: b.entries.filter((x) => x.id !== e.id) }));
    undoToast("Entry deleted", () => setBook((b) => ({ ...b, entries: b.entries.toSpliced(i, 0, e) })));
  };

  const finished = () => ({
    ...book,
    name: book.name.trim() || (embeddedIn ? `${embeddedIn}'s lorebook` : "Untitled lorebook"),
    entries: book.entries.map(fromDraft).filter((e) => e.content.trim() || e.keys.length),
  });

  const exportBook = async () => {
    setErr(null);
    try {
      const b = finished();
      const where = await saveFile(`${fileSafe(b.name)}.json`, utf8.encode(JSON.stringify(toWorldInfo(b), null, 2)), "application/json");
      if (where) showToast(`Saved to ${where}`);
    } catch {
      setErr("Could not export the lorebook.");
    }
  };
  const importBook = async (f) => {
    setErr(null);
    try {
      const got = parseLorebook(await f.text(), f.name.replace(/\.json$/i, ""));
      setBook((b) => ({
        ...b,
        name: b.name.trim() ? b.name : got.name || "",
        description: b.description?.trim() ? b.description : got.description || "",
        entries: [...b.entries, ...got.entries.map(toDraft)],
      }));
      showToast(`${got.entries.length} ${got.entries.length === 1 ? "entry" : "entries"} added`);
    } catch (x) {
      setErr(x?.message || "That file could not be read.");
    }
  };

  const none = !book.entries.length;
  const list = <>
    {!embeddedIn && (
      <div className="nv-lore-name">
        <TextField line label="Name" value={book.name} onChange={(name) => setBook((b) => ({ ...b, name }))} placeholder="The Free Cities" />
        <TextField line label="Description" value={book.description} onChange={(description) => setBook((b) => ({ ...b, description }))} placeholder="Only for you, not sent" />
      </div>
    )}
    {err && <p role="alert" className="nv-form-error">{err}</p>}
    {!none && (
      <div className="nv-lore-tools">
        <div className="nv-lore-find">
          <div className="nv-set-search">
            <Search size={16} aria-hidden="true" />
            <TextInput type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${book.entries.length} ${book.entries.length === 1 ? "entry" : "entries"}`} aria-label="Search entries" />
            {q && <Button type="button" variant="icon" size="sm" icon={X} aria-label="Clear search" onClick={() => setQ("")} />}
          </div>
          <Button type="button" variant="icon" icon={ArrowUpDown} title="Sort" aria-label="Sort entries" aria-haspopup="menu" onClick={(e) => setMenu({ at: e.currentTarget, what: "sort" })} />
        </div>
        <Segmented value={filter} options={FILTERS} onChange={setFilter} />
      </div>
    )}
    {none
      ? <EmptyState icon={BookOpen} title="No entries yet" subtitle="An entry is a fact that is sent when its words come up in the chat." action={<Button type="button" icon={Plus} onClick={addEntry}>Add an entry</Button>} />
      : shown.length
        ? <div className={wide ? "nv-lore-scroll" : undefined}><EntryRows entries={shown} openId={wide ? open?.id : null} onOpen={setOpenId} seek={openId} /></div>
        : <p className="nv-ed-empty">Nothing matches.</p>}
  </>;
  const fields = open && <EntryFields key={open.id} e={open} set={(patch) => setEntry(open.id, patch)} onDelete={() => dropEntry(open)} />;

  return (
    <EditorPage
      title={title || (!embeddedIn && book.name.trim()) || (initial ? "Edit lorebook" : "New lorebook")}
      dirty={dirty}
      onClose={onClose}
      onSave={() => onSave(finished())}
      saveLabel={embeddedIn ? "Done" : "Save"}
      tools={<>
        <Button type="button" icon={Plus} className="nv-ed-fill" onClick={addEntry}><span className="nv-ed-fill-label">New entry</span></Button>
        <Button type="button" variant="icon" icon={Ellipsis} title="More" aria-label="More" aria-haspopup="menu" onClick={(e) => setMenu({ at: e.currentTarget, what: "more" })} />
      </>}
    >
      <div className="nv-lore" data-none={none ? "1" : undefined}>
        <div className="nv-lore-side">{list}</div>
        {wide && !none && <div className="nv-lore-entry">{fields}</div>}
      </div>
      <input ref={file} type="file" accept=".json,application/json" className="hidden" aria-label="Lorebook file" onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) importBook(f);
      }} />
      {!wide && open && <Modal screen title={labelOf(open)} onClose={() => setOpenId(null)}><div className="nv-ed" data-plain="1">{fields}</div></Modal>}
      {menu?.what === "more" && (
        <ActionMenu title="Lorebook" anchor={menu.at} onClose={() => setMenu(null)} actions={[
          { icon: Upload, label: "Import", sub: "Add the entries of a file", run: () => file.current?.click() },
          ...(none ? [] : [{ icon: Download, label: "Export", sub: "A SillyTavern World Info file", run: exportBook }]),
        ]} />
      )}
      {menu?.what === "sort" && (
        <ActionMenu title="Sort" anchor={menu.at} onClose={() => setMenu(null)}
          actions={SORTS.map(([id, label]) => ({ icon: sort === id ? Check : undefined, label, run: () => setSort(id) }))} />
      )}
    </EditorPage>
  );
}
