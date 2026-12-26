import { Component, createRef } from "react";
import { toLayout } from "../../lib/uiScale.js";
import { enter, MOTION, motionMode, onMotionChange, settle, slideFrom, stop, tween } from "./runtime.js";

// Geometry commits once; neighboring sections travel with transforms only.
export class Disclosure extends Component {
  host = createRef();
  moving = new Set();
  ghost = null;
  componentDidMount() { this.unsubscribe = onMotionChange(this.clear); }
  clear = () => {
    if (this.ghost) { stop(this.ghost); this.ghost.remove(); this.ghost = null; }
    for (const node of this.moving) settle(node);
    this.moving.clear();
  };
  componentWillUnmount() { this.unsubscribe?.(); this.clear(); }
  getSnapshotBeforeUpdate(previous) {
    if (previous.open === this.props.open || motionMode() === "off") return null;
    const host = this.host.current;
    const siblings = new Map();
    let branch = host;
    for (let level = 0; level < 2 && branch?.parentElement; level++, branch = branch.parentElement) {
      for (let next = branch.nextElementSibling; next; next = next.nextElementSibling) siblings.set(next, next.getBoundingClientRect());
    }
    const rect = host.getBoundingClientRect();
    return { siblings, clone: !this.props.open && rect.height ? host.firstElementChild?.cloneNode(true) : null, height: toLayout(rect.height) };
  }
  componentDidUpdate(_props, _state, snapshot) {
    if (!snapshot) return;
    this.clear();
    const host = this.host.current;
    if (this.props.open) { this.moving.add(host.firstElementChild); enter(host.firstElementChild, { y: 6, duration: .22 }); }
    else if (snapshot.clone) {
      const ghost = snapshot.clone; this.ghost = ghost;
      ghost.inert = true; ghost.dataset.motionGhost = "1"; ghost.setAttribute("aria-hidden", "true");
      for (const el of [ghost, ...ghost.querySelectorAll('[id]')]) el.removeAttribute('id');
      Object.assign(ghost.style, { position: "absolute", inset: "0 0 auto", height: `${snapshot.height}px`, pointerEvents: "none" });
      host.append(ghost);
      tween(ghost, { opacity: 0, y: -4, duration: .12, onComplete: () => { ghost.remove(); if (this.ghost === ghost) this.ghost = null; } });
    }
    if (motionMode() !== "full") return;
    const after = [...snapshot.siblings.keys()].map(node => node.getBoundingClientRect());
    let at = 0;
    for (const [node, before] of snapshot.siblings) {
      const now = after[at++], y = toLayout(before.top - now.top);
      if (!y || !now.width || now.bottom < 0 || now.top > innerHeight) continue;
      this.moving.add(node);
      slideFrom(node, 0, y, { duration: .22, ease: MOTION.ease });
    }
  }
  render() {
    return <div ref={this.host} className="nv-collapse relative" data-motion-disclosure="" data-open={this.props.open ? "1" : "0"}>{this.props.children}</div>;
  }
}
