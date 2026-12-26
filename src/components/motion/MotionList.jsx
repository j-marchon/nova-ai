import { Children, Component, createRef } from "react";
import { toLayout } from "../../lib/uiScale.js";
import { enter, MOTION, motionMode, onMotionChange, settle, slideFrom, stop, tween } from "./runtime.js";

/* past this many rows, or this many coming and going at once (a filter, an
   import, another tab's list), the list is simply swapped */
const MANY = 50;
const AT_ONCE = 4;
/* a filter typed one letter at a time, or a tag added with Enter */
const typing = () => !!document.activeElement?.matches?.('input:not([type="checkbox"],[type="radio"],[type="range"],[type="file"])');
const rowsOf = (host) => [...host.children].filter((el) => el.dataset.motionKey);
const onScreen = (r) => r.width && r.bottom >= 0 && r.top <= innerHeight && r.right >= 0 && r.left <= innerWidth;

// A list whose rows move only when one is added, removed or put elsewhere:
// never on the first render, when a kept page shows again, while filtering or
// in a long list. React's pre-commit snapshot measures the old layout before
// the DOM changes. A wrapper round each row owns the movement; the control
// inside owns press and drag feedback.
export class MotionList extends Component {
  host = createRef();
  ghosts = new Set();
  componentDidMount() { this.unsubscribe = onMotionChange(() => this.clear()); }
  getSnapshotBeforeUpdate(previous) {
    if (previous.children === this.props.children) return null;
    const keys = Children.toArray(this.props.children).map(child => child.key);
    const was = Children.toArray(previous.children).map(child => child.key);
    /* a plain re-render neither measures nor animates */
    if (keys.length === was.length && keys.every((k, i) => k === was[i])) return null;
    const next = new Set(keys), old = new Set(was);
    const moved = keys.filter(k => !old.has(k)).length + was.filter(k => !next.has(k)).length;
    const host = this.host.current;
    if (!host || motionMode() === "off" || document.hidden || Math.max(keys.length, was.length) > MANY || moved > AT_ONCE || typing() || host.querySelector('[data-lifted="1"]')) return null;
    const bounds = host.getBoundingClientRect();
    const rows = new Map();
    for (const el of rowsOf(host)) {
      const key = el.dataset.motionKey, rect = el.getBoundingClientRect();
      if (!onScreen(rect)) continue;
      const gone = !next.has(key) && !el.firstElementChild?.hasAttribute("data-motion-still");
      rows.set(key, { rect, left: toLayout(rect.left - bounds.left) + host.scrollLeft, top: toLayout(rect.top - bounds.top) + host.scrollTop, clone: gone ? el.cloneNode(true) : null });
    }
    return { rows, was: old };
  }
  componentDidUpdate(_props, _state, before) { if (before) this.arrive(before); }
  clear = () => {
    for (const ghost of this.ghosts) { stop(ghost); ghost.remove(); }
    this.ghosts.clear();
    for (const el of this.host.current?.children || []) settle(el);
  };
  componentWillUnmount() { this.unsubscribe?.(); this.clear(); }
  arrive({ rows, was }) {
    const host = this.host.current;
    if (!host) return;
    /* first every write, then every read, then the animations: one layout pass */
    const now = rowsOf(host).map(el => ({ el, key: el.dataset.motionKey, opacity: was.has(el.dataset.motionKey) ? settle(el) : 0 }));
    for (const row of now) row.rect = row.el.getBoundingClientRect();
    let index = 0;
    for (const { el, key, opacity, rect } of now) {
      const old = rows.get(key), child = el.firstElementChild;
      /* a child that holds its own place, or whose content already arrived elsewhere, stays put */
      if (!onScreen(rect) || child?.hasAttribute("data-motion-still")) continue;
      if (!was.has(key)) {
        if (!child?.hasAttribute("data-arrived")) enter(el, { y: 8, duration: .22, ...this.props.from, delay: index++ * MOTION.stagger });
      } else if (old) {
        const x = toLayout(old.rect.left - rect.left), y = toLayout(old.rect.top - rect.top);
        if (Math.abs(x) + Math.abs(y) >= .5) slideFrom(el, x, y, { opacity });
      }
    }
    for (const { clone, left, top, rect } of rows.values()) {
      if (!clone) continue;
      clone.removeAttribute("data-motion-key");
      clone.dataset.motionGhost = "1"; clone.inert = true; clone.setAttribute("aria-hidden", "true");
      for (const node of [clone, ...clone.querySelectorAll("[id]")]) node.removeAttribute("id");
      Object.assign(clone.style, { position: "absolute", pointerEvents: "none", margin: "0", left: `${left}px`, top: `${top}px`, width: `${toLayout(rect.width)}px`, height: `${toLayout(rect.height)}px` });
      host.append(clone); this.ghosts.add(clone);
      tween(clone, { opacity: 0, scale: .96, duration: MOTION.exit, onComplete: () => { clone.remove(); this.ghosts.delete(clone); } });
    }
  }
  render() {
    const { children, horizontal, style, from: _from, ...props } = this.props;
    return <div {...props} ref={this.host} data-motion-list="" style={{ ...style, position: props.className?.split(" ").includes("fixed") ? "fixed" : "relative" }}>
      {Children.toArray(children).map(child => <div key={child.key} data-motion-key={child.key} style={{ minWidth: 0, ...(horizontal ? { flexShrink: 0 } : {}) }}>{child}</div>)}
    </div>;
  }
}
