/* ---------- pictures a card links to ----------

   Cards from Chub link pictures on imgur, catbox and the like: in the
   creator's notes, an opening, or a list the character shows from. A chat
   draws a linked picture only when its address is written in the card
   itself: an address a model made up could carry the chat's words to a
   stranger's server. The sanitiser (html.js) still lets no picture through. */

const FILE = String.raw`https?:\/\/(?:[^\s"'<>()\[\]\\]+\.(?:png|jpe?g|gif|webp|avif)(?:\?[^\s"'<>()\[\]\\]*[^\s"'<>()\[\]\\.,;:!?*])?|(?:www\.|m\.)?imgur\.com\/[a-z0-9]{5,8})(?![\w/])`;
/* Hidden notes, styles and tags are matched first, so an address inside one is left alone.
   shortcut: a picture in the middle of a card's own HTML layout splits that layout, draw it inside html.js if such cards matter. */
const PICTURE = new RegExp([
  String.raw`<!--[\s\S]*?-->`,
  String.raw`<style\b[\s\S]*?<\/style\s*>`,
  String.raw`(?:\[\s*)?!\[(?<alt>[^\]]*)\]\(\s*<?(?<md>https?:\/\/[^\s)>]+)>?[^)]*\)(?:\s*\]\([^)]*\))?`,
  String.raw`<img\b[^>]*?\bsrc\s*=\s*["']?(?<img>https?:\/\/[^\s"'>]+)[^>]*>`,
  String.raw`<[a-z/][^>]*>`,
  String.raw`\[(?<label>[^\]\n]*)\]\(\s*(?<link>${FILE})\s*\)`,
  `(?<bare>${FILE})`,
].join("|"), "gi");

/* One address however it was written: https, and an imgur page as its file. */
const addressOf = (url) => url.replace(/&amp;/g, "&").replace(/^http:/i, "https:")
  .replace(/^https:\/\/(?:www\.|m\.)?imgur\.com\/([a-z0-9]{5,8})$/i, "https://i.imgur.com/$1.jpg");

/* The text cut at its pictures: strings and { url, alt }, in order. With
   `allowed` (a Set of addresses) every other picture stays text. */
export function splitPictures(text, allowed) {
  const s = String(text ?? "");
  if (!/https?:/i.test(s)) return [s];
  const out = [];
  let from = 0;
  for (const m of s.matchAll(PICTURE)) {
    const g = m.groups, found = g.md || g.img || g.link || g.bare;
    const url = found && addressOf(found);
    if (!url || (allowed && !allowed.has(url))) continue;
    out.push(s.slice(from, m.index), { url, alt: (g.alt || g.label || "").trim() });
    from = m.index + m[0].length;
  }
  return [...out, s.slice(from)].filter((p) => typeof p !== "string" || p.trim());
}

export const withoutPictures = (text) => splitPictures(text).filter((p) => typeof p === "string").join("").trim();

const textsIn = (v) => (typeof v === "string" ? (v.startsWith("data:") ? [] : [v]) : v && typeof v === "object" ? Object.values(v).flatMap(textsIn) : []);

/* Every picture linked anywhere in a card (or a text), once each. */
export function picturesIn(card) {
  const all = new Map();
  for (const t of textsIn(card)) for (const p of splitPictures(t)) if (p.url && !all.has(p.url)) all.set(p.url, p);
  return [...all.values()];
}
