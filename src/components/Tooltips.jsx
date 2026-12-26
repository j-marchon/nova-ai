import { useEffect, useRef } from "react";
import { popFrom, slideTip } from "./motion/effects.js";
import { layoutRect, layoutViewport } from "../lib/uiScale.js";

/* The one tooltip of the app: it names the control under the pointer (or the
   keyboard's focus) and travels to the next one instead of many appearing and
   going. Mounted once, in App, inside .nv-root. A control asks for it with
   data-tip="Regenerate", with data-key="R" when a key does the same, and with
   data-tip-side="right" where the row stands upright (the closed sidebar).
   Only where there is a pointer that can rest on something. */

const FIRST_MS = 400; // the first one; the next ones come at once
const GAP_MS = 120;   // crossing the gap between two buttons
const FAR = 260;      // further than this it appears there instead of travelling
const GAP = 8, EDGE = 8;

const canHover = () => !!window.matchMedia?.("(hover: hover)").matches;
const plain = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();

export function Tooltips() {
  const box = useRef(null);
  useEffect(() => {
    const tip = box.current, words = tip.querySelector("span"), key = tip.querySelector("kbd");
    let on = null, wanted = null, timer = 0, away = 0, moving = null;

    const describe = (el, add) => {
      const ids = (el.getAttribute("aria-describedby") || "").split(/\s+/).filter((id) => id && id !== tip.id);
      if (add) ids.push(tip.id);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" ")); else el.removeAttribute("aria-describedby");
    };
    const hide = () => {
      clearTimeout(timer); clearTimeout(away); away = 0; wanted = null;
      if (!on) return;
      describe(on, false); on = null;
      tip.dataset.on = "0";
    };
    const show = (el, keyboard) => {
      clearTimeout(timer); clearTimeout(away); away = 0; wanted = null;
      if (!el.isConnected || !el.getClientRects().length) { hide(); return; }
      const was = on && layoutRect(tip.getBoundingClientRect());
      if (on) describe(on, false);
      on = el;
      words.textContent = el.dataset.tip; key.textContent = el.dataset.key || ""; key.hidden = !el.dataset.key;
      moving?.cancel(); moving = null; tip.style.width = "";
      const at = layoutRect(el.getBoundingClientRect()), view = layoutViewport();
      /* one more: offsetWidth may round down, which would cut the last word */
      const w = tip.offsetWidth + 1, h = tip.offsetHeight;
      const beside = el.dataset.tipSide === "right" && at.left + at.width + GAP + w < view.width;
      let x = beside ? at.left + at.width + GAP : at.left + (at.width - w) / 2;
      let y = beside ? at.top + (at.height - h) / 2 : at.top - h - GAP;
      if (!beside && y < EDGE) y = at.top + at.height + GAP;
      x = Math.round(Math.max(EDGE, Math.min(view.width - w - EDGE, x)));
      y = Math.round(Math.max(EDGE, Math.min(view.height - h - EDGE, y)));
      tip.style.translate = `${x}px ${y}px`; tip.style.width = `${w}px`;
      tip.dataset.on = "1";
      const near = was && Math.hypot(x + w / 2 - was.left - was.width / 2, y - was.top) < FAR;
      if (keyboard) { /* what a key does is never animated */ }
      else if (near) moving = slideTip(tip, { x: was.left, y: was.top, w: was.width }, { x, y, w });
      else popFrom(tip, el.getBoundingClientRect());
      /* the same words as the control's own name would be read out twice */
      const name = plain(el.getAttribute("aria-label") || el.textContent);
      describe(el, !!el.dataset.key || !name.includes(plain(el.dataset.tip)));
    };

    const over = (e) => {
      if (e.pointerType === "touch" || !canHover()) return;
      const el = e.target.closest?.("[data-tip]");
      if (el === on && on) { clearTimeout(away); away = 0; return; }
      if (el && el === wanted) return;
      clearTimeout(timer); wanted = null;
      if (el?.dataset.tip) {
        if (e.buttons) return;
        if (on) show(el);
        else { wanted = el; timer = setTimeout(() => show(el), FIRST_MS); }
      } else if (on && !away) away = setTimeout(hide, GAP_MS);
    };
    const focus = (e) => {
      const el = e.target.closest?.("[data-tip]");
      if (!el?.dataset.tip || !canHover() || !e.target.matches(":focus-visible")) { hide(); return; }
      if (on) show(el, true);
      else { clearTimeout(timer); timer = setTimeout(() => show(el, true), FIRST_MS); }
    };
    const pressed = (e) => { if (!["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) hide(); };
    const scrolled = (e) => { if (on && e.target.contains?.(on)) hide(); };
    const listen = [["pointerover", over], ["focusin", focus], ["focusout", hide], ["pointerdown", hide], ["keydown", pressed], ["scroll", scrolled], ["pointerleave", hide]];
    for (const [name, fn] of listen) document.addEventListener(name, fn, { capture: name !== "pointerleave", passive: true });
    addEventListener("blur", hide);
    return () => {
      for (const [name, fn] of listen) document.removeEventListener(name, fn, { capture: name !== "pointerleave" });
      removeEventListener("blur", hide);
      hide();
    };
  }, []);
  return <div ref={box} id="nv-tip" className="nv-tip" role="tooltip" data-on="0" data-motion-ghost="1"><span /><kbd hidden /></div>;
}
