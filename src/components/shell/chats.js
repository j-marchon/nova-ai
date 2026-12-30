import { ensembleTitle, linkedCards } from "../../lib/scope.js";
import { userNameOf } from "../../lib/data.js";
import { unread } from "../../lib/phone.js";
import { withoutPictures } from "../../lib/pictures.js";
import { plainText } from "../../lib/text.js";

/* What a list says about a chat. Everything is kept per chat object: a chat
   that changes is a new object, so only its own row is worked out again. */
const perChat = (work) => {
  const kept = new WeakMap();
  return (chat, ...more) => {
    if (!kept.has(chat)) kept.set(chat, work(chat, ...more));
    return kept.get(chat);
  };
};

/* Everything said in a chat, lowercased for search. Joined on a newline, which
   a search box cannot hold, so no match spans two messages. */
export const searchText = perChat((chat) => chat.messages.map((m) => String(m.content || "").toLowerCase()).join("\n"));

/* one line, so a long reply does not go into the page whole */
export const lineOf = (content, max = 200) => plainText(withoutPictures(content)).replace(/\*+/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/* a chat found by what was said in it: the words around the first match */
export function snippet(chat, q) {
  const said = chat.messages.find((m) => String(m.content || "").toLowerCase().includes(q));
  const text = lineOf(said?.content || "", 20000), at = text.toLowerCase().indexOf(q);
  return at < 40 ? text.slice(0, 160) : `…${text.slice(at - 30, at + 130)}`;
}

/* a function giving every name, picture and line of a chat, for this library */
export function describer({ characters, universes }) {
  const chars = new Map(characters.map((c) => [c.id, c])), unis = new Map(universes.map((u) => [u.id, u]));
  return perChat((chat) => {
    const isUni = chat.kind === "universe";
    const target = isUni ? unis.get(chat.universeId) : chars.get(chat.characterId);
    /* your other characters linked into its Scope cast, if any */
    const linked = isUni || !Array.isArray(chat.scope?.cast) ? [] : linkedCards(chat.scope, characters, chat.characterId);
    const who = target?.name || (isUni ? "Deleted universe" : "Deleted character");
    const cast = linked.length ? ensembleTitle([target, ...linked].filter(Boolean)) : "";
    const last = chat.messages[chat.messages.length - 1];
    const by = last?.role === "user" ? "You: " : linked.length && last?.speaker ? `${last.speaker}: ` : "";
    return {
      isUni, target, who, cast,
      people: linked.length ? [target, ...linked].filter(Boolean).map((c) => ({ name: c.name, src: c.avatar })) : [],
      /* a branch or a group keeps the title it was given */
      name: chat.title?.trim() || cast || who,
      line: last ? `${by}${lineOf(last.content)}` : "Empty chat",
    };
  });
}

/* something new on its in-chat phone; chats without one cost nothing */
export const phoneNews = perChat((chat, data) => {
  if (!chat.handset) return false;
  const persona = data.personas.find((p) => p.id === chat.personaId);
  try { return unread(chat.handset, chat.messages, { userName: userNameOf(data, chat, persona) }).total > 0; } catch { return false; }
});

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");

/* whole days between two times, by the calendar */
function daysAgo(at, now) {
  const d = new Date(at), today = new Date(now);
  return (new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5;
}

/* "14:02" today, "Tue" this week, "3 Dec" this year, "3 Dec 2024" before.
   Written by hand: toLocaleTimeString took 70 ms of a phone's start. */
export function timeOf(at, now = Date.now()) {
  if (!at) return "";
  const d = new Date(at), today = new Date(now), days = daysAgo(at, now);
  if (days === 0) return `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (days > 0 && days < 6.5) return DAYS[d.getDay()];
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === today.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}

/* the heading a chat stands under in the lists */
export function dayOf(at, now = Date.now()) {
  const days = Math.round(daysAgo(at || 0, now));
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "This week" : days < 31 ? "This month" : "Older";
}

export const newestFirst = (chats) => [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
