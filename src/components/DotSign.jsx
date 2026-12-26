/* A small sign for work in progress: nine dots that light up in an order of
   their own for each kind of work (styles/motion.css). Opacity only; on Calm
   and Off it is still, showing the shape of that work. */

// When each dot lights, in eighths of the turn, read left to right, top down.
const ORDER = {
  write: [0, 1, 2, 3, 4, 5, 6, 7, 8],      // line after line
  remember: [0, 1, 2, 7, 8, 3, 6, 5, 4],   // winding inwards
  draw: [0, 5, 6, 1, 4, 7, 2, 3, 8],       // a brush going down, up and down
  search: [0, 1, 2, 7, null, 3, 6, 5, 4],  // round and round, the middle lit
  sync: [0, 3, 0, 3, 6, 3, 0, 3, 0],       // corners, sides, middle
  think: [4, 2, 4, 2, 0, 2, 4, 2, 4],      // from the middle outwards
};
const TURN = 1.35;

// The sign for a job of lib/activity.js, from its kind.
const SIGNS = [["draw", /image|photo|picture/i], ["remember", /memor|summar|scene/i], ["search", /search|scan|lore|look/i], ["sync", /sync|backup/i], ["write", /reply|card|studio|story|impersonate|continue/i]];
export const signFor = (kind) => SIGNS.find(([, words]) => words.test(String(kind || "")))?.[0] || "think";

// <DotSign kind="write" size={18} />: kinds write, remember, draw, search,
// sync and think. The colour is the text's. The words beside it say what is
// going on; the sign itself is hidden from screen readers.
export function DotSign({ kind = "think", size = 18, className = "" }) {
  const order = ORDER[kind] || ORDER.think;
  return (
    <span className={`nv-dots ${className}`} data-kind={kind} style={{ width: size, height: size }} aria-hidden="true">
      {order.map((at, i) => <i key={i} data-on={at == null || at <= 2 ? "1" : undefined} style={at == null ? { animation: "none" } : { animationDelay: `${((at / 9) - 1) * TURN}s` }} />)}
    </span>
  );
}
