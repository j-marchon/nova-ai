import React, { useLayoutEffect, useRef } from "react";
import { RP_SPAN, hideNotes, tidyRP } from "../lib/text.js";
import { displayHtml } from "../lib/html.js";

/* Changes `old`'s children into `next`'s, keeping every node that can stay:
   replacing them all on each streamed word would close the hover card a
   reader has open. */
function patch(old, next) {
  const have = [...old.childNodes], want = [...next.childNodes];
  want.forEach((w, i) => {
    const h = have[i];
    if (!h) old.appendChild(w);
    else if (h.nodeType !== w.nodeType || h.nodeName !== w.nodeName) old.replaceChild(w, h);
    else if (h.nodeType !== 1) { if (h.nodeValue !== w.nodeValue) h.nodeValue = w.nodeValue; }
    else {
      for (const { name } of [...h.attributes]) if (!w.hasAttribute(name)) h.removeAttribute(name);
      for (const { name, value } of w.attributes) if (h.getAttribute(name) !== value) h.setAttribute(name, value);
      patch(h, w);
    }
  });
  have.slice(want.length).forEach((h) => h.remove());
}

/* `html` is already sanitised (html.js displayHtml) */
function Html({ html }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const open = [...box.querySelectorAll("[tabindex]")].indexOf(document.activeElement);
    const next = document.createElement("template");
    next.innerHTML = html;
    patch(box, next.content);
    /* a tapped tag that had to be rebuilt (a quote closed around it) stays open */
    const tag = open < 0 ? null : box.querySelectorAll("[tabindex]")[open];
    if (tag && tag !== document.activeElement) tag.focus({ preventScroll: true });
  }, [html]);
  return <div ref={ref} className="nv-html nv-pv" />;
}

/* `display` is the active prompt's display regex (html.js), with the
   message's role and depth; with none, the text is shown as text. */
export const RP = React.memo(function RP({ text, display, role = "assistant", depth = 0 }) {
  if (display?.length) {
    const html = displayHtml(text, display, role, depth);
    if (html != null) return <Html html={html} />;
  }
  const parts = tidyRP(hideNotes(text)).split(RP_SPAN).filter(Boolean);
  return parts.map((p, i) => {
    if (p.startsWith("***") && p.endsWith("***"))
      return <strong key={i}><em >{p.slice(3, -3)}</em></strong>;
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("*") && p.endsWith("*")) return <em key={i} >{p.slice(1, -1)}</em>;
    return <span key={i}>{p}</span>;
  });
});
