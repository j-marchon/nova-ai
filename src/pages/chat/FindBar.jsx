import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { Button } from "../../components/ui.jsx";
import { fold } from "../../lib/command.js";
import { plainText } from "../../lib/text.js";

/* The ids of the messages that hold the words, oldest first. */
export function findIn(messages, query) {
  /* the marks for bold and italics are not on the screen, so they do not count */
  const words = (s) => fold(s).replace(/[*_]+/g, "").trim();
  const q = words(query);
  return q ? messages.filter((m) => words(plainText(m.content)).includes(q)).map((m) => m.id) : [];
}

/* Every place the words stand in one drawn message, also across bold or
   quoted parts. */
function rangesIn(el, q) {
  let text = "";
  const at = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    let i = 0;
    for (const ch of n.data) {
      for (const f of fold(ch)) { text += f; at.push([n, i, i + ch.length]); }
      i += ch.length;
    }
  }
  const out = [];
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) {
    const r = document.createRange();
    r.setStart(at[i][0], at[i][1]);
    const end = at[i + q.length - 1];
    r.setEnd(end[0], end[2]);
    out.push(r);
  }
  return out;
}

const paint = (name, ranges) => {
  /* shortcut: no marks before Chromium 105 and iOS 17.2, only the outline round the message; wrap the words when such devices matter */
  if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") return;
  if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
  else CSS.highlights.delete(name);
};

/* Find in chat: a bar under the header. It starts at the newest message that
   holds the words; Enter goes to the one before, Shift+Enter to the one after.
   `onShow(id, rect)` brings a message into view, `shown` changes when older
   rows are drawn. */
export function FindBar({ messages, shown, onShow, onClose }) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const hits = useMemo(() => findIn(messages, query), [messages, query]);
  const [id, setId] = useState(null);
  const at = hits.indexOf(id);
  const input = useRef(null);
  const current = useRef([]);
  useEffect(() => { input.current?.focus(); }, []);

  const show = (next) => { setId(next); if (next) onShow(next, () => current.current[0]?.getBoundingClientRect()); };
  useEffect(() => { show(hits.at(-1) || null); }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const q = fold(query).trim();
    const others = [];
    current.current = [];
    if (q) {
      for (const hit of hits) {
        const row = document.getElementById(`msg-${hit}`);
        if (!row) continue;
        for (const el of row.querySelectorAll(".nv-msg")) (hit === id ? current.current : others).push(...rangesIn(el, q));
      }
    }
    paint("nova-find", others);
    paint("nova-find-now", current.current);
  }, [hits, id, query, shown]);
  useEffect(() => () => { paint("nova-find", []); paint("nova-find-now", []); }, []);

  const step = (by) => { if (hits.length) show(hits[(Math.max(at, 0) + by + hits.length) % hits.length]); };
  return (
    <div className="nv-find" role="search" aria-label="Find in chat">
      <Search size={16} aria-hidden />
      <input
        ref={input} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Find in chat" aria-label="Find in chat" enterKeyHint="search"
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? 1 : -1); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
        }}
      />
      <span className="nv-meta nv-num" role="status">{query.trim() ? (hits.length ? `${at + 1} of ${hits.length}` : "Not found") : ""}</span>
      <Button variant="icon" icon={ChevronUp} onClick={() => step(-1)} disabled={!hits.length} aria-label="Previous message found" />
      <Button variant="icon" icon={ChevronDown} onClick={() => step(1)} disabled={!hits.length} aria-label="Next message found" />
      <Button variant="icon" icon={X} onClick={onClose} aria-label="Close find" />
    </div>
  );
}
