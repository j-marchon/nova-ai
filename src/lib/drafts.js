/* ---------- unfinished text, per chat, on this device only ----------

   What you are typing in a chat, and the reply being written in it. Kept in
   localStorage and not in the library: it is written in one step, so it
   survives the app being closed, and no sync or backup carries it. */
const DRAFT = "nova-draft:", REPLY = "nova-reply:";
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* full or private: the copy in memory still holds */ }
};

/* the pictures are too big for localStorage: they last while the app is open */
const drafts = new Map();
export const draftOf = (chatId) => drafts.get(chatId) || { text: read(DRAFT + chatId) || "", images: [] };
export function keepDraft(chatId, text, images) {
  if (text || images.length) drafts.set(chatId, { text, images });
  else drafts.delete(chatId);
  write(DRAFT + chatId, text);
}

/* The reply being written in a chat: { id, ... } (pages/chat/replyJob.js). */
export const keepReply = (chatId, reply) => write(REPLY + chatId, JSON.stringify(reply));
export function dropReply(chatId, id) {
  if (keptReply(chatId)?.id === id) write(REPLY + chatId, null);
}
const keptReply = (chatId) => { try { return JSON.parse(read(REPLY + chatId) || "null"); } catch { return null; } };
/* every one left behind by an app that was closed: [[chatId, reply]] */
export function keptReplies() {
  let keys = [];
  try { keys = Object.keys(localStorage); } catch { /* blocked storage */ }
  return keys.filter((k) => k.startsWith(REPLY)).map((k) => k.slice(REPLY.length)).map((id) => [id, keptReply(id)]).filter(([, reply]) => reply);
}

export function forgetUnfinished(chatIds) {
  for (const id of chatIds) { keepDraft(id, "", []); write(REPLY + id, null); }
}

/* Runs `fn` as the app goes to the background or closes: Android may stop it
   there without another word. Returns the way to stop listening. */
export function onLeaving(fn) {
  const hidden = () => { if (document.visibilityState === "hidden") fn(); };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", fn);
  return () => {
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", fn);
  };
}
