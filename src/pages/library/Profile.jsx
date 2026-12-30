import { useState } from "react";
import { ChevronDown, MessageCircle, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { Block, Button, Modal, Row } from "../../components/ui.jsx";
import { Media } from "../../components/media.jsx";
import { LinkedPictures } from "../../components/linked.jsx";
import { Disclosure } from "../../components/motion/Disclosure.jsx";
import { lineOf, newestFirst, timeOf } from "../../components/shell/chats.js";
import { DESCRIPTION, PERSONALITY, dialogueText, profileSections } from "../../lib/characterTemplate.js";
import { fillNames } from "../../lib/cards.js";
import { greetingsOf } from "../../lib/data.js";
import { withoutPictures } from "../../lib/pictures.js";
import { useWide } from "../../lib/wide.js";
import { blurbOf, count, nameOf, plainLine } from "./cards.js";
import { NoPicture } from "./Card.jsx";

/* One card up close, yours or one on Chub: a pop-up with the picture at the
   left on a computer, a page with the picture on top on a phone. */
export function Detail({ title, pic, onClose, children }) {
  const wide = useWide();
  return (
    <Modal title={title} onClose={onClose} wide={wide} screen={!wide}>
      <div className="lib-detail">
        <div className="lib-detail-pic" data-morph-to>{pic}</div>
        <div className="lib-detail-body">
          {/* the head has room for one line */}
          {title.length > 24 && <p className="lib-line nv-wide break-words">{title}</p>}
          {children}
        </div>
      </div>
    </Modal>
  );
}

/* a part of the card, its first line shown and the rest a tap away */
function Part({ title, text, name }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lib-known">
      <Row label={title} sub={open ? undefined : plainLine(text, name)} onClick={() => setOpen(!open)} aria-expanded={open} chevron={false} value={<ChevronDown size={16} className="lib-turn" data-open={open ? "1" : undefined} aria-hidden="true" />} />
      <Disclosure open={open}><div><p className="lib-text">{fillNames(withoutPictures(text), name, "you").replace(/\*\*/g, "")}</p></div></Disclosure>
    </div>
  );
}

const textOf = (v) => (Array.isArray(v) ? v.join("\n") : String(v || "")).trim();
/* what the card holds, under the headings its editor uses */
function partsOf(kind, item) {
  if (kind === "universe") return [["Story", item.story], ["Rules", item.rules]];
  const of = (fields, value, free) => {
    const held = profileSections(fields, value);
    return [[free, held.notes], ...fields.filter((f) => f.key !== "notes").map((f) => [f.label, held[f.key]])];
  };
  return [...of(DESCRIPTION, item.description, "Description"), ...of(PERSONALITY, item.personality, "Personality"), ["Scenario", item.scenario], ["Example dialogue", dialogueText(item.exampleDialogs)]];
}

const SOME = 5;

export function Profile({ kind, item, chats, onClose, onOpenChat, onNewChat, onStartWith, onEdit, onMenu }) {
  const [all, setAll] = useState(false);
  const name = nameOf(item, kind), line = plainLine(item.tagline, name, 400) || blurbOf(item, kind);
  const openings = greetingsOf(item), known = partsOf(kind, item).map(([t, v]) => [t, textOf(v)]).filter(([, v]) => v);
  const mine = newestFirst(chats), people = item.characters || [], places = item.locations || [];
  const entries = item.lorebook?.entries?.length || 0;
  return (
    <Detail title={name} onClose={onClose} pic={item.avatar ? <Media src={item.avatar} alt={name} lazy={false} /> : <NoPicture name={name} />}>
      {line && <p className="lib-line">{line}</p>}
      <div className="lib-actions">
        <Button variant="primary" onClick={() => (mine[0] ? onOpenChat(mine[0].id) : onNewChat())}>{mine[0] ? "Continue" : "Start chat"}</Button>
        {mine[0] && <Button icon={Plus} onClick={onNewChat}>New chat</Button>}
        <Button icon={Pencil} onClick={onEdit} aria-label="Edit" title="Edit" />
        <Button icon={MoreHorizontal} onClick={(e) => onMenu(e.currentTarget)} aria-label="More" title="More" />
      </div>
      <LinkedPictures from={item} />
      {openings.length > 0 && (
        <Block title={openings.length > 1 ? "Start with an opening" : "Opening"}>
          {openings.map((g, i) => <Row key={g.id} className="lib-opening" label={g.label || (openings.length > 1 ? `Opening ${i + 1}` : "How it starts")} sub={plainLine(g.text, name, 320)} onClick={() => onStartWith(g.id)} />)}
        </Block>
      )}
      {known.length > 0 && <Block title={kind === "universe" ? "The world" : "What it knows"}>{known.map(([title, text]) => <Part key={title} title={title} text={text} name={name} />)}</Block>}
      {people.length > 0 && <Block title="Characters">{people.map((c) => <Row key={c.id} pic={c.avatar ? c.avatar : <NoPicture name={c.name} />} label={c.name} sub={plainLine(c.description || c.personality, c.name)} />)}</Block>}
      {places.length > 0 && <Block title="Places">{places.map((p) => <Row key={p.id} label={p.name} sub={plainLine(p.description, p.name)} />)}</Block>}
      {entries > 0 && <Block title="Lorebook"><Row label={item.lorebook.name || "Its own lorebook"} value={count(entries, "entry", "entries")} onClick={onEdit} /></Block>}
      {mine.length > 0 && (
        <Block title="Chats">
          {(all ? mine : mine.slice(0, SOME)).map((c) => <Row key={c.id} className="lib-clip" icon={MessageCircle} label={c.title?.trim() || lineOf(c.messages.at(-1)?.content) || "Empty chat"} sub={c.title?.trim() ? lineOf(c.messages.at(-1)?.content) : undefined} value={timeOf(c.updatedAt)} chevron={false} onClick={() => onOpenChat(c.id)} />)}
          {!all && mine.length > SOME && <Row label={`Show all ${mine.length}`} onClick={() => setAll(true)} chevron={false} />}
        </Block>
      )}
    </Detail>
  );
}
