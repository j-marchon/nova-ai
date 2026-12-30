import { lineOf } from "../../components/shell/chats.js";
import { fold } from "../../lib/command.js";
import { fillNames } from "../../lib/cards.js";
import { greetingsOf } from "../../lib/data.js";
import { withoutPictures } from "../../lib/pictures.js";

export const TYPE_KEY = { character: "characters", universe: "universes", persona: "personas", lorebook: "lorebooks", story: "stories" };
export const KIND = Object.fromEntries(Object.entries(TYPE_KEY).map(([kind, type]) => [type, kind]));

/* One setting for every card grid, Chub's too: how many fit across is up to
   the room the grid has (library.css). */
export const CARD_SIZES = { small: "Small", large: "Large", xl: "Largest" };
export const sizeOf = (appearance) => (Object.hasOwn(CARD_SIZES, appearance?.cardSize ?? "") ? appearance.cardSize : "large");

export const CARD_SORTS = [
  { id: "own", label: "My order" },
  { id: "recent", label: "Last used" },
  { id: "name", label: "Name" },
];

export const CHUB_SORTS = [
  { id: "random", label: "Random" },
  { id: "download_count", label: "Popular" },
  { id: "created_at", label: "New" },
  { id: "favorites", label: "Starred" },
];

/* `used`: when a character or a world was last played, by id */
export function sorted(list, by, used) {
  if (by === "name") return [...list].sort((a, b) => fold(a.name).localeCompare(fold(b.name)));
  if (by === "recent") {
    const at = (x) => used.get(x.id)?.updatedAt || (x.text != null && x.updatedAt) || 0;
    return [...list].sort((a, b) => at(b) - at(a));
  }
  return list;
}

export const nameOf = (item, kind) => String(item?.name || "").trim() || (kind === "story" ? "Untitled story" : "Untitled");
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* a card without a picture still has a colour of its own, the same every time */
export const hueOf = (name) => [...String(name || "")].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) % 360, 7);
export const initialOf = (name) => ([...String(name || "").replace(/[^\p{L}\p{N}]+/gu, "")][0] || "?").toUpperCase();

/* A card's text as one plain sentence: its own name for {{char}}, and none of
   the headings, tags and bracketed notes card writers leave for the model. */
export function plainLine(text, name, max = 200) {
  const said = withoutPictures(String(text || "").slice(0, 6000))
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/\[[^\]]*(?:\]|$)/g, " ")
    .replace(/^\s*(?:#.*|[-=_*]{3,})$/gm, " ");
  const filled = fillNames(said, name, "you").replace(/\{\{[^}]*(?:\}\}|$)/g, " ");
  return lineOf(filled, 4000).replace(/[_`~|]{2,}|^[\s>#:;,.\-|]+/g, "").trim().slice(0, max);
}

const FROM = {
  character: ["tagline", "description", "personality"],
  universe: ["tagline", "story"],
  story: ["tagline", "premise", "text"],
  persona: ["description"],
  lorebook: ["description"],
};
/* kept per item: a changed item is a new object */
const lines = new WeakMap();
export function blurbOf(item, kind) {
  if (!lines.has(item)) {
    const name = nameOf(item, kind);
    lines.set(item, FROM[kind].reduce((line, key) => line || plainLine(item[key], name), ""));
  }
  return lines.get(item);
}

/* Starting with another opening: the chat opens on the first one it finds. */
export const openingFirst = (item, id) => {
  const all = greetingsOf(item), first = all.find((g) => g.id === id);
  return first ? { ...item, greetings: [first, ...all.filter((g) => g !== first)] } : item;
};
