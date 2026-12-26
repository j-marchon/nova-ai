import { useDeferredValue, useMemo, useRef, useState } from "react";
import { BookMarked, Download, MapPin, Plus, Trash2, Upload } from "lucide-react";
import { EditorPage, EditorPicture, FieldHead, RowList, TagField, TextField } from "./EditorPage.jsx";
import { LorebookForm } from "./LorebookForm.jsx";
import { Fold } from "./SettingRows.jsx";
import { ThemeSection } from "./theme.jsx";
import { ActionMenu, Avatar, Block, Button, EmptyState, Field, Modal, Row, TextInput, Toggle, ToggleRow, inputCls, useEdited } from "./ui.jsx";
import { characterCardJson, characterCardPng, fileSafe, saveFile } from "../lib/cards.js";
import { DEFAULT_THEME, greetingsOf, packGreetings } from "../lib/data.js";
import { EMOTIONS } from "../lib/sprites.js";
import { readImage, snapshotFile, uid } from "../lib/util.js";
import { completeText, hasKey } from "../lib/api.js";
import { parsePlaySetup, playOf, playSetupRequest } from "../lib/play.js";
import { showToast, undoToast } from "../lib/toast.js";
import { calculateCardTokens, formatTokens } from "../lib/tokens.js";

import { DESCRIPTION, PERSONALITY, dialogueEntries, dialogueText, profileSections, profileText, strings } from "../lib/characterTemplate.js";
import { EntryList, ProfileFields } from "./CharacterProfile.jsx";

/* the first words of a text, for its row */
const firstWords = (text) => String(text || "").replace(/[*_#>`]/g, "").replace(/\s+/g, " ").trim().slice(0, 140);

/* Puts a removed row back where it was, in whatever the list is by now. */
const usePutBack = (rows, onChange) => {
  const now = useRef();
  now.current = { rows, onChange };
  return (row, i, what) => {
    onChange(rows.filter((r) => r !== row));
    undoToast(what, () => { const next = now.current.rows.slice(); next.splice(i, 0, row); now.current.onChange(next); });
  };
};

/* ---------- openings ----------

   One opening is the normal case: a single box with no numbering and no
   name. From the second one on they are rows with their first words, in the
   order the chat offers them; an unnamed one is numbered there too. */
export function GreetingsEditor({ value, onChange, single = "First message", plural = "Openings", placeholder, hint }) {
  const rows = value?.length ? value : [{ id: "new", label: "", text: "" }];
  const many = rows.length > 1;
  const [openId, setOpenId] = useState(null);
  const putBack = usePutBack(rows, onChange);

  const patch = (i, k, v) => onChange(rows.map((g, j) => (j === i ? { ...g, id: g.id === "new" ? uid() : g.id, [k]: v } : g)));
  const add = () => {
    const made = { id: uid(), label: "", text: "" };
    onChange([...rows.map((g) => ({ ...g, id: g.id === "new" ? uid() : g.id })), made]);
    setOpenId(made.id);
  };

  return (
    <div className="space-y-3">
      {many ? <>
        <FieldHead label={`${plural} (${rows.length})`} name={plural} ai="greetings" />
        <RowList rows={rows} onChange={onChange} noun="this scenario" openId={openId} onOpen={setOpenId}
          onRemove={(g, i) => putBack(g, i, "Opening removed")}
          look={(g, i) => ({ title: g.label?.trim() || `Opening ${i + 1}`, sub: firstWords(g.text) || "Empty" })}
          fields={(g, i) => <>
            <TextField line label="Name" value={g.label} onChange={(v) => patch(i, "label", v)} placeholder="Late for the train" />
            <TextField label="Text" rows={5} value={g.text} onChange={(v) => patch(i, "text", v)} placeholder={placeholder} />
          </>} />
      </> : (
        <TextField label={single} ai="greetings" rows={5} value={rows[0].text} onChange={(v) => patch(0, "text", v)} placeholder={placeholder} hint={hint} />
      )}
      <Button type="button" icon={Plus} onClick={add}>Add another opening</Button>
    </div>
  );
}

/* The model returns plain arrays; every row in the app needs a stable id. */
export const withIds = (rows, shape) =>
  (Array.isArray(rows) ? rows : [])
    .filter((r) => r && String(r.name || r.title || r.character || r.keywords || "").trim())
    .map((r) => ({ id: uid(), ...shape, ...r }));

export const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));

/* The fields a row has beyond what the app itself manages, so a studio
   rewrite of one part sends them along and gets them back. */
const OWN_KEYS = new Set(["id", "avatar", "links", "name", "description", "personality"]);
export const cardExtras = (row) =>
  Object.fromEntries(Object.entries(row || {}).filter(([k, v]) => !OWN_KEYS.has(k) && ["string", "number", "boolean"].includes(typeof v)));
const keepOwn = (prev, keys) => Object.fromEntries(keys.filter((k) => prev?.[k] !== undefined).map((k) => [k, prev[k]]));
/* takes the name from name, title or character, then drops an alias that
   only repeated it, so it is not sent again as an extra field */
export const named = (row) => {
  const name = str(row.name || row.title || row.character);
  const out = { ...row, name };
  for (const alias of ["title", "character"]) if (alias in out && (!row.name || str(out[alias]) === name)) delete out[alias];
  return out;
};

/* Reading the openings back out of whatever the model actually sent.

   Asking for `greetings` gets `greetings` most of the time, but not always:
   a model that has seen a thousand character cards will reach for
   `alternate_greetings`, and one told to write a single opening will
   sometimes ignore the array and answer with the bare `firstMessage` or
   `opening` string the old schema used. Entries come back as objects with a
   label, or as bare strings, depending on the same coin toss.

   All of that is one field's worth of shapes, so it is handled here rather
   than by making the prompt longer and stricter — a retry costs the user a
   request, and a permissive reader costs nothing. `legacyKey` is the single
   string field to fall back on for this card type. */
/* the form's openings as the card studio writes them, without the ids */
const cardGreetings = (list) => (list || []).filter((g) => g.text?.trim()).map((g) => ({ label: g.label || "", text: g.text }));

export function toGreetings(o, legacyKey) {
  const raw =
    (Array.isArray(o?.greetings) && o.greetings) ||
    (Array.isArray(o?.alternate_greetings) && o.alternate_greetings) ||
    (Array.isArray(o?.alternateGreetings) && o.alternateGreetings) ||
    (Array.isArray(o?.openings) && o.openings) ||
    [];

  const rows = raw
    .map((g) =>
      typeof g === "string"
        ? { id: uid(), label: "", text: str(g) }
        : { id: uid(), label: str(g?.label || g?.name || g?.title), text: str(g?.text ?? g?.content ?? g?.message ?? g?.greeting) }
    )
    .filter((g) => g.text.trim());

  if (rows.length) return rows;

  /* nothing usable in the array — fall back to the old single field */
  const single = str(o?.[legacyKey] ?? o?.firstMessage ?? o?.first_mes ?? o?.opening);
  return single.trim() ? [{ id: uid(), label: "", text: single }] : [];
}

export function PersonaForm({ initial, settings, onSave, onSettings, onClose }) {
  const [f, setF] = useState(initial || { id: uid(), name: "", description: "", avatar: "" });
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  return (
    <EditorPage
      title={f.name.trim() || (initial ? "Edit persona" : "New persona")}
      dirty={useEdited(f)}
      onClose={onClose}
      onSave={() => onSave(f)}
      canSave={!!f.name.trim()}
      fill={{
        kind: "personas", itemId: initial?.id || null, settings, onSettings,
        current: f.name || f.description ? { name: f.name, description: f.description } : null,
        onFill: (o) => {
          /* only the keys the studio sent; the form as it was comes back on Undo */
          let before;
          setF((p) => {
            before = p;
            return { ...p, ...("name" in o ? { name: str(o.name) || p.name } : {}), ...("description" in o ? { description: str(o.description) } : {}) };
          });
          return () => { if (before) setF(before); };
        },
      }}
    >
      <EditorPicture value={f.avatar} onChange={(v) => set("avatar", v)} />
      <TextField line label="Name" value={f.name} onChange={(v) => set("name", v)} placeholder="What characters should call you" />
      <TextField label="Description" ai="description" rows={8} value={f.description} onChange={(v) => set("description", v)} placeholder="How you look, who you are, where you come from" />
    </EditorPage>
  );
}

/* How much of the context a character takes in every reply. Its lorebook only
   goes in when its words come up, so it is not counted. */
function CardSize({ card }) {
  const late = useDeferredValue(card);
  const size = useMemo(() => calculateCardTokens({ character: late }), [late]);
  return <p className="nv-meta">{formatTokens(size)} {size === 1 ? "token" : "tokens"} in every reply</p>;
}

export function CharacterForm({ initial, settings, onSave, onSettings, onClose }) {
  const [f, setF] = useState(() => {
    if (!initial) {
      return {
        id: uid(), name: "", description: "",
        greetings: [{ id: uid(), label: "", text: "" }],
        exampleDialogs: "", avatar: "",
        theme: { ...DEFAULT_THEME },
        sprites: {},
      };
    }
    return {
      ...initial, description: profileText(DESCRIPTION, initial.description),
      ...(initial.personality != null ? { personality: profileText(PERSONALITY, initial.personality) } : {}),
      exampleDialogs: dialogueText(initial.exampleDialogs),
      tags: strings(initial.tags), greetings: greetingsOf(initial), sprites: initial.sprites || {},
    };
  });
  const [advanced, setAdvanced] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const setNote = (patch) => setF((p) => ({ ...p, depthPrompt: { depth: 4, role: "system", ...p.depthPrompt, ...patch } }));
  const dirty = useEdited(f);
  const description = profileText(DESCRIPTION, f.description);
  const personality = profileText(PERSONALITY, f.personality);
  const examples = dialogueText(f.exampleDialogs);
  const card = () => ({
    ...f, description, personality, exampleDialogs: examples, tags: strings(f.tags),
    ...packGreetings(f.greetings, "firstMessage"),
  });
  const current = {
    name: f.name, tagline: f.tagline || "", description: profileSections(DESCRIPTION, f.description),
    personality: profileSections(PERSONALITY, f.personality), scenario: f.scenario || "",
    greetings: cardGreetings(f.greetings), exampleDialogs: dialogueEntries(f.exampleDialogs),
    creatorNotes: f.creatorNotes || "", systemPrompt: f.systemPrompt || "",
    postHistoryInstructions: f.postHistoryInstructions || "", tags: strings(f.tags),
  };
  const hasContent = f.name || f.tagline || description || personality || f.scenario || examples || current.greetings.length
    || current.tags.length || f.creatorNotes || f.systemPrompt || f.postHistoryInstructions;
  const [editBook, setEditBook] = useState(false);
  const [exportAt, setExportAt] = useState(null); // the button its menu opens at
  const [exporting, setExporting] = useState(false);
  /* Export the current edits even before the user saves to their library. */
  const exportCard = async (format) => {
    setExporting(true);
    try {
      const json = format === "json";
      const data = json ? JSON.stringify(characterCardJson(card()), null, 2) : await characterCardPng(card());
      const where = await saveFile(`${fileSafe(f.name)}.${format}`, data, json ? "application/json" : "image/png");
      if (where) showToast(`Saved to ${where}`);
    } catch {
      showToast("Could not export the card.", { tone: "warn" });
    } finally {
      setExporting(false);
    }
  };
  const book = f.lorebook?.entries?.length || 0;
  const greetings = (f.greetings || []).filter((g) => g.text?.trim()).length;
  const sections = [
    { id: "about", title: "About", body: <>
      {advanced
        ? <ProfileFields fields={DESCRIPTION} value={f.description} onChange={(v) => set("description", v)} />
        : <TextField label="Description" ai="description" rows={8} value={description} onChange={(v) => set("description", v)}
            placeholder="How they look, their past, their habits, the way they speak" />}
      <Block>
        <ToggleRow title="Advanced" sub="Description, personality and example talk as separate fields" on={advanced} onClick={() => setAdvanced(!advanced)} />
      </Block>
    </> },
    { id: "personality", title: "Personality", body: advanced
      ? <ProfileFields fields={PERSONALITY} value={f.personality} onChange={(v) => set("personality", v)} />
      : <TextField label="Personality" ai="personality" rows={5} value={personality} onChange={(v) => set("personality", v)} placeholder="What drives them, what they hide, what they cannot stand" /> },
    { id: "scenario", title: "Scenario", body:
      <TextField label="Scenario" ai="scenario" rows={4} value={f.scenario || ""} onChange={(v) => set("scenario", v)} placeholder="Where things stand when the chat begins" /> },
    { id: "openings", title: "Openings", note: greetings || null, body:
      <GreetingsEditor value={f.greetings} onChange={(v) => set("greetings", v)} placeholder="*She looks up from her book...* Oh, you made it." /> },
    { id: "examples", title: "Example talk", body: advanced
      ? <EntryList label="Example dialogue" entry="dialogue line" multiline value={dialogueEntries(f.exampleDialogs)} onChange={(v) => set("exampleDialogs", v)} />
      : <TextField label="Example dialogue" ai="exampleDialogs" rows={5} value={examples} onChange={(v) => set("exampleDialogs", v)} placeholder={"{{user}}: Hey\n{{char}}: *grins* About time."} /> },
    { id: "instructions", title: "Instructions", body: <>
      <TextField label="System prompt" ai="systemPrompt" rows={3} value={f.systemPrompt || ""} onChange={(v) => set("systemPrompt", v)} placeholder="Read before everything else" />
      <TextField label="Post-history instructions" ai="postHistoryInstructions" rows={3} value={f.postHistoryInstructions || ""} onChange={(v) => set("postHistoryInstructions", v)} placeholder="Read last, after the chat so far" />
      <TextField label="Character's note" rows={3} value={f.depthPrompt?.prompt || ""} onChange={(v) => setNote({ prompt: v })} placeholder="Placed a few messages from the end of the chat" />
      {f.depthPrompt?.prompt?.trim() && (
        <div className="nv-ed-pair">
          <Field label="Depth">
            <TextInput type="number" min={0} inputMode="numeric" value={f.depthPrompt.depth ?? 4}
              onChange={(e) => setNote({ depth: e.target.value === "" ? "" : Number(e.target.value) })} />
          </Field>
          <Field label="Role">
            <select value={f.depthPrompt.role || "system"} onChange={(e) => setNote({ role: e.target.value })} className={inputCls + "cursor-pointer"}>
              <option value="system">System</option>
              <option value="user">User</option>
              <option value="assistant">Assistant</option>
            </select>
          </Field>
        </div>
      )}
      <RegexList
        items={(f.regexScripts || []).map((x, i) => ({ i, name: x.scriptName || "Regex", kind: x.markdownOnly ? "shown" : x.promptOnly ? "sent" : "saved", off: !!x.disabled }))}
        onToggle={(x) => set("regexScripts", f.regexScripts.map((s, j) => (j === x.i ? { ...s, disabled: !s.disabled } : s)))}
        onRemove={(x) => set("regexScripts", f.regexScripts.filter((_, j) => j !== x.i))}
      />
    </> },
    { id: "lorebook", title: "Lorebook", note: book || null, body:
      <BookRow book={f.lorebook} onOpen={() => setEditBook(true)} /> },
    { id: "notes", title: "Notes", body:
      <TextField label="About this card" ai="creatorNotes" rows={5} value={f.creatorNotes || ""} onChange={(v) => set("creatorNotes", v)}
        placeholder="For whoever plays this card" hint="Shown to you, never sent to the model." /> },
    { id: "look", title: "Look", body: <>
      <ThemeSection theme={f.theme} onChange={(t) => set("theme", t)} />
      <Block>
        <Fold label="Emotion pictures" value={Object.values(f.sprites || {}).filter(Boolean).length || "None"}>
          <EmotionSpritesEditor sprites={f.sprites} onChange={(s) => set("sprites", s)} />
        </Fold>
      </Block>
    </> },
  ];

  return (
    <EditorPage
      title={f.name.trim() || (initial ? "Edit character" : "New character")}
      dirty={dirty}
      onClose={onClose}
      onSave={() => onSave(card())}
      canSave={!!f.name.trim()}
      tools={
        <Button type="button" variant="icon" icon={Download} disabled={!f.name.trim() || exporting} aria-label="Export" title="Export"
          aria-haspopup="menu" onClick={(e) => setExportAt(e.currentTarget)} />
      }
      fill={{
        kind: "characters", itemId: initial?.id || null, settings, onSettings, current: hasContent ? current : null,
        onFill: (o) => {
          /* only the keys the studio sent; the form as it was comes back on Undo */
          let before;
          setF((p) => {
            before = p;
            return { ...p, ...o, name: str(o.name) || p.name, ...("greetings" in o ? { greetings: toGreetings(o, "firstMessage") } : {}) };
          });
          return () => { if (before) setF(before); };
        },
      }}
      aside={<>
        <EditorPicture value={f.avatar} onChange={(v) => set("avatar", v)} />
        <TextField line label="Name" value={f.name} onChange={(v) => set("name", v)} placeholder="Character name" />
        <TextField line label="Tagline" ai="tagline" value={f.tagline || ""} onChange={(v) => set("tagline", v)} placeholder="One line that sums them up" />
        <TagField value={strings(f.tags)} onChange={(v) => set("tags", v)} ai="tags" />
        {hasContent && <CardSize card={f} />}
      </>}
      sections={sections}
    >
      {editBook && (
        <LorebookForm
          initial={f.lorebook}
          embeddedIn={f.name || "This character"}
          title={`${f.name || "Character"} lorebook`}
          onSave={(b) => { setF((p) => withBook(p, b)); setEditBook(false); }}
          onClose={() => setEditBook(false)}
        />
      )}
      {exportAt && (
        <ActionMenu title="Export" anchor={exportAt} onClose={() => setExportAt(null)} actions={[
          { icon: Download, label: "Export PNG", sub: "The picture with the card inside", run: () => exportCard("png") },
          { icon: Download, label: "Export JSON", sub: "The text only", run: () => exportCard("json") },
        ]} />
      )}
    </EditorPage>
  );
}

/* a card with its own lorebook; an emptied one is taken off */
const withBook = (card, book) => {
  const { lorebook, ...rest } = card;
  return book.entries.length ? { ...rest, lorebook: book } : rest;
};

function BookRow({ book, onOpen }) {
  const n = book?.entries?.length || 0;
  return (
    <Block>
      <Row icon={BookMarked} label={book?.name?.trim() || "Lorebook"} sub="Facts that are sent when their words come up"
        value={n ? `${n} ${n === 1 ? "entry" : "entries"}` : "None"} onClick={onOpen} />
    </Block>
  );
}

/* Regex scripts as one folded list: name, where it acts, a switch, remove.
   items: [{ name, kind: "sent" | "shown" | "saved", off }]; a switched-off
   script is kept but not run. */
export function RegexList({ items, onToggle, onRemove }) {
  if (!items.length) return null;
  const off = items.filter((x) => x.off).length;
  return (
    <Block>
      <Fold label="Regex scripts" value={off ? `${items.length}, ${off} off` : String(items.length)}>
        <ul className="nv-ed-rows">
          {items.map((x, i) => (
            <li key={`${x.kind}${i}`} className="flex items-center gap-2 min-h-11">
              <span className={`text-sm truncate min-w-0 flex-1 ${x.off ? "text-[var(--nv-faint)]" : ""}`}>{x.name}</span>
              <span className="nv-meta shrink-0">{x.kind}</span>
              <button type="button" role="switch" aria-checked={!x.off} aria-label={x.name} onClick={() => onToggle(x)} className="p-1.5 rounded-full shrink-0">
                <Toggle on={!x.off} />
              </button>
              <Button type="button" variant="icon" size="sm" icon={Trash2} onClick={() => onRemove(x)} aria-label={`Remove ${x.name}`} title="Remove" />
            </li>
          ))}
        </ul>
      </Fold>
    </Block>
  );
}

export function EmotionSpritesEditor({ sprites = {}, onChange }) {
  const fileInputRefs = useRef({});
  const [err, setErr] = useState(null);

  const setSprite = (emotion, url) => {
    const next = { ...(sprites || {}) };
    if (!url) {
      delete next[emotion];
    } else {
      next[emotion] = url;
    }
    onChange(next);
  };

  const handleFileUpload = async (emotion, file) => {
    if (!file) return;
    setErr(null);
    try {
      const snap = await snapshotFile(file);
      const { data } = await readImage(snap, 800, 0.85);
      setSprite(emotion, data);
    } catch (err) {
      setErr(err?.message || "That picture could not be read.");
    }
  };

  return (
    <div className="space-y-3">
      <p className="nv-meta">In visual novel mode the picture follows what they say and do.</p>
      <div className="nv-ed-rows">
        {EMOTIONS.map(({ id, label }) => {
          const url = sprites?.[id] || "";
          return (
            <div key={id} className="flex items-center gap-2.5 min-h-14 py-1.5">
              <Avatar src={url} name={label} size="w-10 h-10" />
              <span className="text-sm w-20 shrink-0 truncate">{label}</span>
              <TextInput value={url.startsWith("data:") ? "" : url} onChange={(e) => setSprite(id, e.target.value)}
                placeholder={url.startsWith("data:") ? "Your picture" : "Image address"} aria-label={`${label} sprite URL`} />
              <input type="file" accept="image/*" className="hidden" aria-label={`Upload ${label} sprite file`} ref={(el) => (fileInputRefs.current[id] = el)}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(id, file);
                  e.target.value = "";
                }} />
              <Button type="button" variant="icon" icon={Upload} onClick={() => fileInputRefs.current[id]?.click()} title="Choose a picture" aria-label={`Upload ${label} picture`} />
              {url && <Button type="button" variant="icon" icon={Trash2} onClick={() => setSprite(id, "")} title="Remove" aria-label={`Clear ${label} sprite`} />}
            </div>
          );
        })}
      </div>
      {err && <p role="alert" className="nv-form-error">{err}</p>}
    </div>
  );
}

/* ---------- universe builder ---------- */

export function UniverseForm({ initial, existingCharacters, settings, onSave, onSettings, onClose }) {
  const [f, setF] = useState(() =>
    initial
      ? { ...initial, greetings: greetingsOf(initial) }
      : {
          id: uid(), name: "", tagline: "", avatar: "", story: "", rules: "",
          greetings: [{ id: uid(), label: "", text: "" }],
          characters: [], locations: [], theme: { ...DEFAULT_THEME },
        }
  );
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const dirty = useEdited(f);
  const [importing, setImporting] = useState(false);
  const [editBook, setEditBook] = useState(false);
  const [openRow, setOpenRow] = useState(null);

  const setChar = (i, k, v) => {
    /* a renamed character keeps their numbers */
    const was = f.characters[i]?.name;
    if (k === "name" && was != null && f.play?.cast?.[was] != null) {
      const { [was]: line, ...rest } = f.play.cast;
      setF((p) => ({ ...p, play: { ...p.play, cast: { ...rest, [v]: line } } }));
    }
    set("characters", f.characters.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  };
  /* Play (play.js): its numbers are read from the card, then can be changed */
  const play = playOf({ play: f.play });
  const setPlay = (k, v) => setF((p) => ({ ...p, play: { ...(p.play || {}), [k]: v } }));
  const [reading, setReading] = useState(false);
  const readCard = async () => {
    const card = { ...f, characters: f.characters.filter((c) => c.name.trim()) };
    setReading(true);
    try {
      const res = await completeText({ settings, activity: { kind: "Play · Read the Card" }, ...playSetupRequest(card), maxTokens: 900 });
      const made = parsePlaySetup(res.text, card);
      if (made) setF((p) => ({ ...p, play: { ...(p.play || {}), ...made } }));
      else showToast("No stats in that reply. Try again.", { tone: "warn" });
    } catch (e) {
      showToast(e?.message || "Could not read the card", { tone: "warn" });
    } finally {
      setReading(false);
    }
  };
  const hasCard = !!(f.story?.trim() || f.rules?.trim() || f.characters.some((c) => c.name?.trim()));
  const setLoc = (i, k, v) =>
    set("locations", f.locations.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const putCharBack = usePutBack(f.characters, (v) => set("characters", v));
  const putPlaceBack = usePutBack(f.locations, (v) => set("locations", v));
  const add = (key, row) => { set(key, [...f[key], row]); setOpenRow(row.id); };

  const greetings = f.greetings.filter((g) => g.text?.trim()).length;
  const book = f.lorebook?.entries?.length || 0;
  const crowded = (f.characters.length > 10 || f.locations.length > 10) &&
    <p role="status" className="nv-meta">Every character and place is sent with every reply, so replies use more tokens, get slower and cost more. Scope only scans the first part of a very large universe.</p>;

  const sections = [
    { id: "story", title: "Story", body:
      <TextField label="Story and setting" ai="story" rows={8} value={f.story} onChange={(v) => set("story", v)} placeholder="The state of the world, where the story picks up, what is happening" /> },
    { id: "rules", title: "Rules", body:
      <TextField label="World rules" ai="rules" rows={6} value={f.rules} onChange={(v) => set("rules", v)} placeholder="How the world works, what is possible and what is not, the tone" /> },
    { id: "opening", title: "Opening", note: greetings || null, body:
      <GreetingsEditor value={f.greetings} onChange={(v) => set("greetings", v)} single="Opening scene"
        placeholder="*Rain sweeps across the harbour as the last ferry comes in...*" /> },
    { id: "people", title: "People", note: f.characters.length || null, body: <>
      {crowded}
      <RowList rows={f.characters} onChange={(v) => set("characters", v)} noun="character" openId={openRow} onOpen={setOpenRow}
        onRemove={(c, i) => putCharBack(c, i, `${c.name || "Character"} removed`)}
        look={(c) => ({ pic: <Avatar src={c.avatar} name={c.name} size="w-9 h-9" />, title: c.name || "No name yet", sub: firstWords(c.description) })}
        fields={(c, i) => <>
          <EditorPicture value={c.avatar} onChange={(v) => setChar(i, "avatar", v)} />
          <TextField line label="Name" value={c.name} onChange={(v) => setChar(i, "name", v)} placeholder="Name"
            error={c.name?.trim() ? "" : (c.description?.trim() || c.personality?.trim()) && "Without a name they are left out when you save."} />
          <TextField label="Description" rows={4} value={c.description} onChange={(v) => setChar(i, "description", v)} placeholder="Who they are, how they look, their role" />
          <TextField label="Personality" rows={2} value={c.personality} onChange={(v) => setChar(i, "personality", v)} placeholder="How they act and speak" />
          {play.on && play.made && c.name?.trim() && (
            <TextField line label="Stats" value={f.play?.cast?.[c.name] || ""} onChange={(v) => setPlay("cast", { ...(f.play?.cast || {}), [c.name]: v })} placeholder="Health 80" aria-label={`${c.name}'s stats`} />
          )}
        </>} />
      {!f.characters.length && <p className="nv-ed-empty">Nobody lives here yet.</p>}
      <div className="nv-ed-listhead">
        <Button type="button" icon={Plus} onClick={() => add("characters", { id: uid(), name: "", avatar: "", description: "", personality: "" })}>New</Button>
        {existingCharacters.length > 0 && <Button type="button" onClick={() => setImporting(true)}>Import existing</Button>}
      </div>
    </> },
    { id: "places", title: "Places", note: f.locations.length || null, body: <>
      {crowded}
      <RowList rows={f.locations} onChange={(v) => set("locations", v)} noun="place" openId={openRow} onOpen={setOpenRow}
        onRemove={(l, i) => putPlaceBack(l, i, `${l.name || "Place"} removed`)}
        look={(l) => ({ pic: <MapPin size={18} strokeWidth={1.7} className="shrink-0 text-[var(--nv-faint)]" aria-hidden="true" />, title: l.name || "No name yet", sub: firstWords(l.description) })}
        fields={(l, i) => <>
          <TextField line label="Name" value={l.name} onChange={(v) => setLoc(i, "name", v)} placeholder="Place name"
            error={l.name?.trim() ? "" : l.description?.trim() && "Without a name it is left out when you save."} />
          <TextField label="Description" rows={4} value={l.description} onChange={(v) => setLoc(i, "description", v)} placeholder="What this place is like" />
        </>} />
      {!f.locations.length && <p className="nv-ed-empty">No places yet.</p>}
      <div className="nv-ed-listhead">
        <Button type="button" icon={Plus} onClick={() => add("locations", { id: uid(), name: "", description: "" })}>Add place</Button>
      </div>
    </> },
    { id: "play", title: "Play", note: play.on ? "On" : null, body: <>
      <Block>
        <button type="button" role="switch" aria-checked={play.on} data-testid="universe-play" onClick={() => setPlay("on", !play.on)} className="nv-toggle-row">
          <span className="min-w-0 flex-1">
            <span className="nv-row-label block">Play it as a game</span>
            <span className="nv-row-sub block">Choices, stats, money and items woven into the story. Off, it is a normal group chat.</span>
          </span>
          <Toggle on={play.on} />
        </button>
      </Block>
      {play.on && (
        <div className="space-y-4" data-testid="universe-stats">
          {play.made ? (
            <div className="nv-ed-pair">
              <TextField line label="Money" value={f.play?.currency || ""} onChange={(v) => setPlay("currency", v)} placeholder="None" />
              <TextField line label="Starting money" type="number" inputMode="numeric" min="0" value={f.play?.start ?? ""} onChange={(v) => setPlay("start", v === "" ? "" : Number(v))} placeholder="0" />
              <TextField line label="Stats" value={f.play?.stats || ""} onChange={(v) => setPlay("stats", v)} placeholder="Health 100" />
              <TextField line label="Starting items" value={f.play?.items || ""} onChange={(v) => setPlay("items", v)} placeholder="None" />
            </div>
          ) : (
            <p className="nv-meta">Stats are read from the card when the first chat starts.</p>
          )}
          <Button type="button" disabled={reading || !hasCard || !hasKey(settings)} onClick={readCard}>
            {reading ? "Reading…" : play.made ? "Read the card again" : "Read the card"}
          </Button>
        </div>
      )}
    </> },
    { id: "lorebooks", title: "Lorebook", note: book || null, body:
      <BookRow book={f.lorebook} onOpen={() => setEditBook(true)} /> },
    { id: "look", title: "Look", body: <ThemeSection theme={f.theme} onChange={(t) => set("theme", t)} /> },
  ];

  return (
    <EditorPage
      title={f.name.trim() || (initial ? "Edit universe" : "Create universe")}
      dirty={dirty}
      onClose={onClose}
      onSave={() => onSave({ ...f, ...packGreetings(f.greetings, "opening"), characters: f.characters.filter((c) => c.name.trim()), locations: f.locations.filter((l) => l.name.trim()) })}
      canSave={!!f.name.trim()}
      fill={{
        kind: "universes", itemId: initial?.id || null, settings, onSettings,
        current: f.name || f.story || f.rules || f.greetings?.some((g) => g.text) || f.characters.length || f.locations.length ? {
          name: f.name, tagline: f.tagline || "", story: f.story, rules: f.rules,
          greetings: cardGreetings(f.greetings),
          characters: f.characters.map((c) => ({ ...cardExtras(c), name: c.name, description: c.description, personality: c.personality || "" })),
          locations: f.locations.map((l) => ({ ...cardExtras(l), name: l.name, description: l.description })),
        } : null,
        onFill: (o) => {
          /* only the keys the studio sent; the form as it was comes back on Undo */
          let before;
          setF((p) => {
            before = p;
            return {
              ...p,
              ...("name" in o ? { name: str(o.name) || p.name } : {}),
              ...("tagline" in o ? { tagline: str(o.tagline) } : {}),
              ...("story" in o ? { story: str(o.story) } : {}),
              ...("rules" in o ? { rules: str(o.rules) } : {}),
              ...("greetings" in o ? { greetings: toGreetings(o, "opening") } : {}),
              ...("characters" in o ? {
                characters: withIds(o.characters, { avatar: "", description: "", personality: "" })
                  /* a rewrite keeps each existing character's picture and links */
                  .map((c, i) => named({
                    ...c,
                    ...keepOwn(p.characters[i], ["id", "avatar", "links"]),
                    description: str(c.description), personality: str(c.personality),
                  })),
              } : {}),
              /* places keep the model's extra fields too, and their own id */
              ...("locations" in o ? {
                locations: withIds(o.locations, { description: "" }).map((l, i) => named({
                  ...l,
                  ...keepOwn(p.locations[i], ["id"]),
                  description: str(l.description),
                })),
              } : {}),
            };
          });
          return () => { if (before) setF(before); };
        },
      }}
      aside={<>
        <EditorPicture value={f.avatar} onChange={(v) => set("avatar", v)} label="Universe cover" />
        <TextField line label="Universe name" value={f.name} onChange={(v) => set("name", v)} placeholder="The Drowned City" />
        <TextField line label="Tagline" ai="tagline" value={f.tagline || ""} onChange={(v) => set("tagline", v)} placeholder="One line that sums up the setting" />
      </>}
      sections={sections}
    >
      {editBook && (
        <LorebookForm
          initial={f.lorebook}
          embeddedIn={f.name || "This universe"}
          title={`${f.name || "Universe"} lorebook`}
          onSave={(b) => { setF((p) => withBook(p, b)); setEditBook(false); }}
          onClose={() => setEditBook(false)}
        />
      )}
      {importing && (
        <ImportPeople characters={existingCharacters} onClose={() => setImporting(false)} onPick={(c) => {
          set("characters", [...f.characters, { id: uid(), name: c.name, avatar: c.avatar || "", description: c.description || "", personality: c.personality || "" }]);
          setImporting(false);
        }} />
      )}
    </EditorPage>
  );
}

function ImportPeople({ characters, onPick, onClose }) {
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase();
  const found = words ? characters.filter((c) => c.name?.toLowerCase().includes(words)) : characters;
  return (
    <Modal title="Import character" onClose={onClose}>
      <div className="space-y-3">
        {characters.length > 8 && <TextInput type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search characters" />}
        {found.length
          ? <Block>{found.map((c) => <Row key={c.id} pic={<Avatar src={c.avatar} name={c.name} size="w-9 h-9" />} label={c.name} sub={firstWords(c.description)} chevron={false} onClick={() => onPick(c)} />)}</Block>
          : <EmptyState title="Nobody by that name" />}
      </div>
    </Modal>
  );
}
