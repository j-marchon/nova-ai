import { useDeferredValue, useState } from "react";
import { Check, Globe, Plus, Upload, User, Users } from "lucide-react";
import { NamePrompt, PersonaPicker } from "../PersonaPicker.jsx";
import { Button, EmptyState, Modal, Row, TextInput } from "../ui.jsx";
import { rank } from "../../lib/command.js";
import { lineOf } from "./chats.js";

/* what stands where a picture would */
const noPic = (Icon) => <span className="nv-chat-nopic"><Icon size={20} strokeWidth={1.6} aria-hidden="true" /></span>;

/* Who to chat with: tap a character or a universe and it starts, or pick
   several people for a group chat (the first one hosts).
   { data, last (the newest chat), first ({ kind, item }: already chosen),
     onStart(kind, item, personaId, extra), onStartGroup({ memberIds, name }, personaId, extra),
     onWrite, onImport, onClose } */
export function NewChat({ data, last, first, onStart, onStartGroup, onWrite, onImport, onClose }) {
  const { characters, universes, personas } = data;
  const [typed, setTyped] = useState("");
  const q = useDeferredValue(typed.trim());
  const [group, setGroup] = useState(first?.kind === "group" ? first.item : null); // { memberIds, name } while choosing several
  /* who you were last time */
  const [personaId, setPersona] = useState(() => {
    const id = last ? last.personaId : personas[0]?.id;
    return personas.some((p) => p.id === id) ? id : "";
  });
  const [asking, setAsking] = useState(false);
  /* playing as yourself asks what they call you, as the Library does */
  const [naming, setNaming] = useState(() => (first && first.kind !== "group" && !personaId ? first : null));

  const start = (kind, item, extra) => {
    if (!personaId && !extra) { setNaming({ kind, item }); return; }
    onClose();
    (kind === "group" ? onStartGroup(item, personaId, extra || {}) : onStart(kind, item, personaId, extra || {}));
  };

  const name = personas.find((p) => p.id === personaId)?.name || data.username || "Yourself";
  const find = (list, about) => (q ? list.map((x) => [rank(q, x.name, about(x)), x]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).map(([, x]) => x) : list);
  const people = find(characters, (c) => c.tagline || "");
  const worlds = group ? [] : find(universes, (u) => u.tagline || "");
  const flip = (id) => setGroup((g) => ({ ...g, memberIds: g.memberIds.includes(id) ? g.memberIds.filter((x) => x !== id) : [...g.memberIds, id] }));
  const what = group ? "Search characters" : "Search characters and universes";
  const empty = !characters.length && !universes.length;

  const footer = !empty && (personas.length > 0 || group) && (
    <div className="grid gap-3">
      {personas.length > 0 && <Row className="-my-2" icon={User} label="You are" value={name} onClick={() => setAsking(true)} />}
      {group && <>
        <TextInput value={group.name} onChange={(e) => setGroup((g) => ({ ...g, name: e.target.value }))} placeholder="Group name, optional" aria-label="Group name" maxLength={120} />
        <div className="flex items-center gap-2">
          <Button onClick={() => setGroup(null)}>Back</Button>
          <Button variant="primary" className="flex-1" disabled={group.memberIds.length < 2} onClick={() => start("group", group)}>{group.memberIds.length < 2 ? "Pick at least two" : `Start with ${group.memberIds.length}`}</Button>
        </div>
      </>}
    </div>
  );

  /* a chosen character starts by itself; only the name is asked for */
  if (naming) return <NamePrompt initial={last?.userName || ""} onUse={(userName) => start(naming.kind, naming.item, { userName })} onCancel={() => (naming === first ? onClose() : setNaming(null))} />;
  return (
    <>
      <Modal
        title={group ? "Group chat" : "New chat"} onClose={onClose} fixed={characters.length + universes.length > 6} footer={footer || undefined}
        head={empty ? undefined : <TextInput autoFocus={!!window.matchMedia?.("(hover: hover)").matches} type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={what} aria-label={what} />}
      >
        {empty ? (
          <EmptyState
            title="Nobody to chat with yet" subtitle="Write a character or import a card first."
            action={<div className="flex gap-2"><Button variant="primary" icon={Plus} onClick={() => { onClose(); onWrite(); }}>New character</Button><Button icon={Upload} onClick={() => { onClose(); onImport(); }}>Import a card</Button></div>}
          />
        ) : (
          <div className="nv-new">
            {!q && !group && characters.length > 1 && <Row pic={noPic(Users)} label="Several people" sub="A group chat" onClick={() => setGroup({ memberIds: [], name: "" })} />}
            {group && <p className="nv-sub mb-2">The first one you pick opens the chat.</p>}
            {people.map((c) => {
              const at = group ? group.memberIds.indexOf(c.id) : -1;
              return (
                <Row
                  key={c.id} pic={c.avatar || noPic(User)} label={c.name || "Unnamed"} sub={lineOf(c.tagline || c.description, 120)} chevron={false} className="nv-chat-cv"
                  data-on={at >= 0 ? "1" : undefined} aria-pressed={group ? at >= 0 : undefined}
                  value={at === 0 ? "Opens" : at > 0 ? <Check size={16} aria-hidden="true" /> : null}
                  onClick={() => (group ? flip(c.id) : start("character", c))}
                />
              );
            })}
            {worlds.length > 0 && <h3 className="nv-label nv-new-head">Universes</h3>}
            {worlds.map((u) => <Row key={u.id} pic={u.avatar || noPic(Globe)} label={u.name || "Unnamed"} sub={lineOf(u.tagline || u.story, 120)} chevron={false} className="nv-chat-cv" onClick={() => start("universe", u)} />)}
            {!people.length && !worlds.length && <EmptyState title={`Nobody called “${typed.trim()}”`} />}
          </div>
        )}
      </Modal>
      {asking && <PersonaPicker personas={personas} username={data.username || "Yourself"} current={personaId} onPick={setPersona} onClose={() => setAsking(false)} />}
    </>
  );
}
