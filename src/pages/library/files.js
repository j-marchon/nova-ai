import { readBackup } from "../../lib/backup.js";
import { fileSafe } from "../../lib/cards.js";
import { DEFAULT_THEME, packGreetings } from "../../lib/data.js";
import { bookFrom } from "../../lib/lore.js";
import { playOf } from "../../lib/play.js";
import { uid } from "../../lib/util.js";

/* Universes and personas as files. A file can come from anyone: only the
   fields Nova knows are read, each checked for its kind, with new ids. */

const str = (v) => (typeof v === "string" ? v : "");
const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
/* only a picture or a clip that is inside the file: an address would tell its owner who opens it */
const media = (v) => {
  const head = typeof v === "string" && /^data:(?:image|video)\/[\w.+-]+;base64,/.exec(v.slice(0, 100))?.[0];
  return head && !/[^\w+/=]/.test(v.slice(head.length)) ? v : "";
};
const jsonOf = (text) => {
  try { return JSON.parse(String(text || "").replace(/^\uFEFF/, "")); } catch { throw new Error("That file is not JSON."); }
};

/* numbers, switches and plain colours: a theme's strings end up in CSS */
const plain = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) =>
  k !== "__proto__" && (Number.isFinite(v) || typeof v === "boolean" || (typeof v === "string" && /^(?:accent|#[\da-f]{3,8})$/i.test(v)))));
const crop = (b) => (media(b?.image) ? { ...plain(b), image: b.image } : null);

function themeFrom(t) {
  const bgs = rows(t?.bgs?.length ? t.bgs : [t?.bg]).map((b) => {
    const at = crop(b), alt = crop(b.alt), original = media(b.original);
    return at && { ...at, ...(alt ? { alt } : {}), ...(original ? { original } : {}) };
  }).filter(Boolean);
  return { ...DEFAULT_THEME, ...plain(t), ...(bgs.length ? { bgs } : {}) };
}

export function universeFrom(raw) {
  if (!raw || typeof raw !== "object" || !str(raw.name).trim()) return null;
  const named = (list, more) => rows(list).filter((x) => str(x.name).trim()).map((x) => ({ id: uid(), name: str(x.name), description: str(x.description), ...more(x) }));
  const openings = rows(raw.greetings).map((g) => ({ id: uid(), label: str(g.label), text: str(g.text) }));
  const book = bookFrom(raw.lorebook, str(raw.name));
  return {
    id: uid(), name: str(raw.name).trim(), tagline: str(raw.tagline), avatar: media(raw.avatar), story: str(raw.story), rules: str(raw.rules),
    ...packGreetings(openings.some((g) => g.text.trim()) ? openings : [{ text: str(raw.opening) }], "opening"),
    characters: named(raw.characters, (c) => ({ personality: str(c.personality), avatar: media(c.avatar) })),
    locations: named(raw.locations, () => ({})),
    theme: themeFrom(raw.theme),
    ...(raw.play && typeof raw.play === "object" ? { play: playOf(raw) } : {}),
    ...(book ? { lorebook: book } : {}),
  };
}

export const universeFile = (u) => ({
  name: `${fileSafe(u.name)}.nova-universe.json`,
  data: JSON.stringify({ nova: "universe", version: 1, universe: u }, null, 2),
  mime: "application/json",
});

/* A universe Nova saved, or every universe of a Nova backup. */
export function importUniverses(text) {
  const j = jsonOf(text);
  const list = j?.nova === "universe" ? [j.universe] : j?.app === "nova" && j.backup ? readBackup(text).state.universes : [];
  const out = list.map(universeFrom).filter(Boolean);
  if (!out.length) throw new Error("No universes found in that file.");
  return out;
}

/* A SillyTavern persona backup (names and descriptions; its pictures are not
   in it), or every persona of a Nova backup. */
export function importPersonas(text) {
  const j = jsonOf(text);
  const list = j?.app === "nova" && j.backup
    ? readBackup(text).state.personas
    : j?.personas && typeof j.personas === "object" && !Array.isArray(j.personas)
      ? Object.entries(j.personas).map(([id, name]) => ({ name, description: Object.hasOwn(j.persona_descriptions || {}, id) ? j.persona_descriptions[id]?.description : "" }))
      : [];
  const out = rows(list).filter((p) => str(p.name).trim()).map((p) => ({ id: uid(), name: str(p.name).trim(), description: str(p.description), avatar: media(p.avatar) }));
  if (!out.length) throw new Error("No personas found in that file.");
  return out;
}
