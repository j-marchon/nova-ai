import { memo, useEffect, useRef } from "react";
import { Check, MoreHorizontal, Plus, Star } from "lucide-react";
import { Button } from "../../components/ui.jsx";
import { Media } from "../../components/media.jsx";
import { useLongPress } from "../../components/gestures.js";
import { motionMode } from "../../components/motion/runtime.js";
import { chubPicture } from "../../lib/chub.js";
import { lit, useLight } from "../../lib/keyLight.js";
import { hueOf, initialOf } from "./cards.js";

/* the light turns with the pointer up to here; past it, only the edge lights */
const GLARE_MAX = 40;

/* The grid counts its columns by its own width. One listener moves the light
   and the tilt of whichever card the pointer is over. */
export function CardGrid({ size, wide = false, count, children }) {
  const grid = useRef(null);
  useEffect(() => {
    const el = grid.current;
    if (count > GLARE_MAX || document.documentElement.dataset.weak || !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    let card = null, at = null, frame = 0;
    const rest = () => { if (card) { card.style.transform = ""; card = null; } };
    const draw = () => {
      frame = 0;
      const now = motionMode() === "full" ? at.target.closest?.(".lib-card") : null;
      if (now !== card) rest();
      if (!now) return;
      card = now;
      const r = now.parentElement.getBoundingClientRect();
      const x = (at.clientX - r.left) / r.width, y = (at.clientY - r.top) / r.height;
      now.style.setProperty("--x", `${x * 100}%`); now.style.setProperty("--y", `${y * 100}%`);
      now.style.transform = `perspective(900px) rotateX(${((.5 - y) * 6).toFixed(2)}deg) rotateY(${((x - .5) * 6).toFixed(2)}deg)`;
    };
    const move = (e) => { at = e; frame ||= requestAnimationFrame(draw); };
    const leave = () => { cancelAnimationFrame(frame); frame = 0; rest(); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { leave(); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, [count > GLARE_MAX]);
  return <div className="lib-room"><div ref={grid} className="lib-grid" data-size={size} data-wide={wide ? "1" : undefined}>{children}</div></div>;
}

/* the name's first letter on a dark tint of the card's own colour */
export const NoPicture = ({ name }) => <span className="lib-initial nv-wide" style={{ "--h": hueOf(name) }} aria-hidden="true"><span>{initialOf(name)}</span></span>;

/* What every card shares, Chub's too: the picture whole, the name and one line on it. */
function Frame({ name, blurb, light, pic, onOpen, main, children, actions, ...props }) {
  return (
    <div data-chat-card className="nv-card lib-card nv-hold" style={lit(light).style} {...props}>
      <button type="button" className="lib-main" onClick={onOpen} {...main}>
        <span className="lib-pic">{pic}</span>
        <span className="nv-card-caption lib-caption" data-do={actions ? "1" : undefined}>
          <span className="lib-words">
            <span className="lib-name nv-wide">{name}</span>
            {blurb && <span className="lib-blurb">{blurb}</span>}
          </span>
        </span>
      </button>
      <span className="lib-glare" aria-hidden="true" />
      {actions}
      {children}
    </div>
  );
}

/* A character, a world or a story. Memoised, with one lasting handle to the
   page's callbacks: a saved chat anywhere must not draw every card again. */
export const LibCard = memo(function LibCard({ kind, item, name, blurb, lastId, desk, arranging, actions }) {
  const found = useLight(item.avatar), hold = useLongPress();
  const light = item.avatar ? found : { h: hueOf(name), c: .07 };
  const menu = (anchor) => actions.current.menu(kind, item, anchor);
  const open = (e) => {
    if (arranging) menu(e.currentTarget);
    else actions.current.open(kind, item, e.currentTarget.closest(".lib-card"));
  };
  return (
    <Frame
      name={name} blurb={blurb} light={light} onOpen={open}
      pic={item.avatar ? <Media src={item.avatar} alt="" /> : <NoPicture name={name} />}
      {...(arranging ? {} : hold(() => menu()))}
      onContextMenu={(e) => { e.preventDefault(); if (e.nativeEvent.pointerType !== "touch") menu({ x: e.clientX, y: e.clientY }); }}
      actions={desk && kind !== "story" && !arranging && (
        <span className="lib-do">
          <Button variant="primary" size="sm" onClick={(e) => actions.current.play(kind, item, lastId, e.currentTarget.closest(".lib-card"))}>{lastId ? "Continue" : "Start chat"}</Button>
          {lastId && <Button size="sm" icon={Plus} aria-label="New chat" onClick={() => actions.current.newChat(kind, item)} />}
        </span>
      )}
    >
      <button type="button" className="nv-card-corner lib-corner" aria-label="Card options" onClick={(e) => menu(e.currentTarget)}><MoreHorizontal size={17} aria-hidden="true" /></button>
    </Frame>
  );
});

/* A result on Chub. Its picture comes from another site, so its hue cannot be read. */
export const ChubCard = memo(function ChubCard({ hit, blurb, mine, fav, actions }) {
  return (
    <Frame
      name={hit.name} blurb={blurb} light={{ h: 260, c: 0 }} onOpen={(e) => actions.current.open(hit, e.currentTarget.closest(".lib-card"))}
      pic={(
        /* the full portrait, or Chub's small square if it will not load */
        <img src={chubPicture(hit)} alt="" loading="lazy" decoding="async" onError={(e) => { if (hit.avatar && e.currentTarget.src !== hit.avatar) e.currentTarget.src = hit.avatar; }} />
      )}
    >
      {mine && <span className="lib-mine"><Check size={12} aria-hidden="true" />Imported</span>}
      <button type="button" className="nv-card-corner lib-corner" data-on={fav ? "1" : undefined} aria-pressed={fav} aria-label={fav ? "Remove from favourites" : "Add to favourites"} onClick={() => actions.current.toggleFav(hit)}><Star size={16} fill={fav ? "currentColor" : "none"} aria-hidden="true" /></button>
    </Frame>
  );
});
