import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Row, Slider } from "./ui.jsx";
import { Disclosure } from "./motion/Disclosure.jsx";

/* The rows Settings is made of, beside Row and ToggleRow (ui.jsx). */

/* One of a list, chosen in the row itself. options: [{ value, label }]; the
   value comes back as it was given, not as text. */
export function SelectRow({ label, sub, value, options, onChange, disabled, "aria-label": aria, ...props }) {
  return (
    <Row {...props} label={label} sub={sub} trailing={(
      <span className="nv-select">
        <select aria-label={aria || label} value={String(value)} disabled={disabled} onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)?.value)}>
          {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
        </select>
        <ChevronDown size={14} aria-hidden="true" />
      </span>
    )} />
  );
}

/* A slider that rests on named stops; the name is the row's second line, with
   `note` after it. A value saved between two stops keeps its place.
   `settle`: onChange only once the knob is let go, for a value that would move
   the slider itself (the size of everything). */
export function StopsRow({ label, value: saved, stops, onChange, note, settle = false }) {
  const [draft, setDraft] = useState(null);
  const value = draft ?? saved;
  const done = () => { if (draft != null) { setDraft(null); if (draft !== saved) onChange(draft); } };
  /* the knob can be let go anywhere */
  useEffect(() => {
    if (draft == null) return undefined;
    const ends = ["pointerup", "pointercancel"];
    ends.forEach((t) => window.addEventListener(t, done));
    return () => ends.forEach((t) => window.removeEventListener(t, done));
  });
  const near = stops.reduce((a, b) => (Math.abs(b.value - value) < Math.abs(a.value - value) ? b : a));
  const word = near.value === value ? near.label : `${near.label}, about`;
  return <Row label={label} sub={note ? `${word} · ${note}` : word} trailing={(
    <span className="contents" {...(settle && { onKeyUp: done, onBlur: done })}>
      <Slider bare label={label} stops={stops} value={value} onChange={settle ? setDraft : onChange} />
    </span>
  )} />;
}

/* A row that opens in place. What it holds is only made once it is open. */
export function Fold({ start = false, icon, label, sub, value, children }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="nv-fold">
      <Row icon={icon} label={label} sub={sub} aria-expanded={open} onClick={() => setOpen(!open)} chevron={false}
        value={<><span className="truncate">{value}</span><ChevronDown size={16} className="nv-chevron" data-angle="180" data-open={open ? "1" : "0"} aria-hidden="true" /></>} />
      <Disclosure open={open}>{open ? <div className="nv-fold-body">{children}</div> : <div />}</Disclosure>
    </div>
  );
}
