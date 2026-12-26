import { useLayoutEffect, useRef } from "react";
import { MOTION, stop, travelTo, tween } from "./runtime.js";

// Calls `measure` once the row's layout is known, and again when its size
// changes. A ResizeObserver reports right after the browser's own layout and
// before the frame is drawn, so nothing here ever forces a layout pass.
function onceLaidOut(host, measure) {
  if (typeof ResizeObserver !== "function") { measure(); return () => {}; }
  const watch = new ResizeObserver(measure);
  watch.observe(host);
  return () => watch.disconnect();
}

// The marker of a tab row, and the row itself: the marker travels to the
// chosen tab, and a tab chosen out of view glides to the middle (so the row's
// own snapping cannot pull it back out).
export function useSelectionMarker(ref, value) {
  const shown = useRef();
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    return onceLaidOut(host, () => {
      const tab = host.querySelector('[aria-pressed="true"],[aria-selected="true"]');
      if (!tab) return;
      const x = tab.offsetLeft, w = tab.offsetWidth, at = host.scrollLeft, view = host.clientWidth;
      if (!w) return;
      const changed = shown.current !== value;
      travelTo(host.querySelector("[data-selection-marker]"), { x, y: 0, w, h: 0 }, { animate: changed });
      if (changed && (x < at || x + w > at + view)) tween(host, { scrollLeft: Math.max(0, x - (view - w) / 2), duration: MOTION.move });
      shown.current = value;
    });
  }, [value]);
}

// The marker of the main navigation, on the page that is open.
export function useNavigationMarker(page) {
  const ref = useRef(null);
  const shown = useRef();
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    return onceLaidOut(host, () => {
      const tab = host.querySelector('[aria-current="page"]');
      if (!tab?.offsetWidth) return;
      travelTo(host.querySelector(".nv-nav-marker"), { x: tab.offsetLeft, y: tab.offsetTop, w: tab.offsetWidth, h: tab.offsetHeight }, { animate: shown.current !== page });
      shown.current = page;
    });
  }, [page]);
  return ref;
}

// A mouse wheel scrolls a horizontal tab row sideways. Touchpads that already
// scroll sideways keep their own deltas; nothing is smoothed natively.
export function wheelSideways(row, event) {
  if (!row || Math.abs(event.deltaX) >= Math.abs(event.deltaY) || row.scrollWidth <= row.clientWidth) return;
  const max = row.scrollWidth - row.clientWidth;
  const step = event.deltaY * (event.deltaMode === 1 ? 32 : 1);
  if ((step < 0 && row.scrollLeft <= 0) || (step > 0 && row.scrollLeft >= max)) return;
  event.preventDefault();
  const target = Math.max(0, Math.min(max, Number(row.dataset.wheelTo ?? row.scrollLeft) + step));
  row.dataset.wheelTo = target;
  tween(row, { scrollLeft: target, duration: .24, onComplete: () => { delete row.dataset.wheelTo; } });
}

export function useWheelScroll(ref) {
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    const wheel = event => wheelSideways(row, event);
    row.addEventListener("wheel", wheel, { passive: false });
    return () => { row.removeEventListener("wheel", wheel); stop(row); };
  }, []);
}

/* The same for every row marked data-wheel-x inside `ref` (rows that come
   and go, like the strips above the message box): one listener on the host. */
export function useWheelRows(ref) {
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const wheel = event => wheelSideways(event.target.closest?.("[data-wheel-x]"), event);
    host.addEventListener("wheel", wheel, { passive: false });
    return () => host.removeEventListener("wheel", wheel);
  }, []);
}
