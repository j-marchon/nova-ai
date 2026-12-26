import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, ImageIcon, Trash2, Wand2, X } from "lucide-react";
import { AiFill } from "./AiFill.jsx";
import { Disclosure } from "./motion/Disclosure.jsx";
import { useAvatarFile } from "./clip.jsx";
import { Media } from "./media.jsx";
import { useReorder } from "./reorder.js";
import { AccBtn, Button, Modal, TextArea, TextInput } from "./ui.jsx";
import { estimateTokens, formatTokens } from "../lib/tokens.js";
import { useWide } from "../lib/wide.js";
import { motionMode } from "./motion/runtime.js";

/* ---------- the page every editor opens as ----------

   { title, dirty, onClose, onSave, saveLabel, canSave, fill, tools, aside, sections, children }

   sections: [{ id, title, note, body }]. On a desktop `aside` (the picture,
   the name) and the list of sections stay in view at the left and the list
   follows the scroll; on a phone the aside is on top and the sections fold,
   the first one open. `fill` is AiFill's props. Without sections, `children`
   is one short page; with them, the pop-ups the page opens. */

const OpenFill = createContext(null);

const grows = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");

export function EditorPage({ title, dirty, onClose, onSave, saveLabel = "Save", canSave = true, fill, tools, aside, sections, children }) {
  const wide = useWide();
  const openFill = useRef(null);
  return (
    <Modal
      title={title}
      dirty={dirty}
      onClose={onClose}
      screen
      fill
      action={
        <div className="nv-ed-actions">
          {dirty && <span className="nv-ed-state" role="status">Not saved yet</span>}
          {tools}
          {fill && <AiFill {...fill} control={openFill} />}
          <AccBtn onClick={onSave} disabled={!canSave} className="shrink-0">{saveLabel}</AccBtn>
        </div>
      }
    >
      <OpenFill.Provider value={fill?.current ? (key) => openFill.current?.(key) : null}>
        <div className="nv-ed" data-plain={sections ? undefined : "1"}>
          {!sections ? children : wide
            ? <WideSections aside={aside} sections={sections} />
            : <>
              {aside && <div className="nv-ed-aside">{aside}</div>}
              {sections.map((s, i) => <FoldSection key={s.id} section={s} start={i === 0} />)}
            </>}
          {sections && children}
        </div>
      </OpenFill.Provider>
    </Modal>
  );
}

const scrollerOf = (el) => el?.closest(".overflow-y-auto");

function WideSections({ aside, sections }) {
  const root = useRef(null), jump = useRef(0);
  const [at, setAt] = useState(sections[0]?.id);
  const ids = sections.map((s) => s.id).join();
  /* the section whose head passed the top third is the one being read */
  useEffect(() => {
    const box = scrollerOf(root.current);
    if (!box) return;
    const read = () => {
      if (performance.now() < jump.current) return;
      const top = box.getBoundingClientRect().top + box.clientHeight / 3;
      const heads = [...root.current.querySelectorAll("[data-ed-section]")];
      const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 4 && box.scrollTop > 0;
      const now = end ? heads.at(-1) : heads.findLast((h) => h.getBoundingClientRect().top <= top);
      setAt((now || heads[0])?.dataset.edSection);
    };
    box.addEventListener("scroll", read, { passive: true });
    return () => box.removeEventListener("scroll", read);
  }, [ids]);
  const go = (id) => {
    jump.current = performance.now() + 500;
    setAt(id);
    root.current.querySelector(`[data-ed-section="${id}"]`)?.scrollIntoView?.({ block: "start", behavior: motionMode() === "full" ? "smooth" : "auto" });
  };
  return (
    <div className="nv-ed-cols" ref={root}>
      <div className="nv-ed-side">
        {aside}
        {sections.length > 1 && (
          <nav aria-label="Sections" className="nv-ed-index">
            {sections.map((s) => (
              <button key={s.id} type="button" onClick={() => go(s.id)} aria-current={at === s.id ? "true" : undefined}>
                <span className="truncate">{s.title}</span>{s.note != null && <span className="nv-ed-note">{s.note}</span>}
              </button>
            ))}
          </nav>
        )}
      </div>
      <div className="nv-ed-main">
        {sections.map((s) => (
          <section key={s.id} data-ed-section={s.id} aria-label={s.title} className="nv-ed-section">
            <h4 className="nv-ed-head">{s.title}</h4>
            <div className="nv-ed-fields">{s.body}</div>
          </section>
        ))}
      </div>
    </div>
  );
}

/* A group that folds. Its fields are made when it first opens and then stay,
   so a half-typed field keeps its cursor and its size. */
export function FoldSection({ section, start = false }) {
  const [open, setOpen] = useState(start);
  const [made, setMade] = useState(start);
  const id = useId();
  return (
    <section className="nv-ed-fold" aria-label={section.title}>
      <button type="button" className="nv-ed-fold-head" aria-expanded={open} aria-controls={id} onClick={() => { setMade(true); setOpen(!open); }}>
        <span className="flex-1 truncate">{section.title}</span>
        {section.note != null && <span className="nv-ed-note">{section.note}</span>}
        <ChevronDown size={18} className="nv-chevron" data-angle="180" data-open={open ? "1" : "0"} style={start ? { transform: "rotate(180deg)" } : undefined} aria-hidden="true" />
      </button>
      <Disclosure open={open}>
        <div id={id}>{made && <div className="nv-ed-fields">{section.body}</div>}</div>
      </Disclosure>
    </section>
  );
}

/* A text box as tall as its text. */
export function GrowText({ rows = 3, className = "", style, ...props }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (grows || !ref.current) return;
    ref.current.style.height = "auto";
    ref.current.style.height = `${ref.current.scrollHeight + 2}px`;
  }, [props.value]);
  return <TextArea {...props} ref={ref} rows={rows} className={`nv-grow ${className}`} style={{ ...style, "--rows": rows }} />;
}

/* A labelled field of an editor: label above, tokens at its right, and the
   small button that has the AI write this field only (`ai`: its key in
   lib/cardStudio.js). `line`: one line of text. */
export function TextField({ label, value, onChange, line = false, ai, count = !line, hint, error, ...props }) {
  const id = useId();
  const Box = line ? TextInput : GrowText;
  const described = [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="min-w-0">
      <FieldHead label={<label htmlFor={id}>{label}</label>} name={label} text={count ? value : ""} ai={ai} />
      <Box id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-describedby={described} aria-invalid={error ? true : undefined} {...props} />
      {hint && <p id={`${id}h`} className="nv-meta mt-1.5">{hint}</p>}
      {error && <p id={`${id}e`} role="alert" className="nv-form-error mt-1.5">{error}</p>}
    </div>
  );
}

export function FieldHead({ label, name, text, ai, children }) {
  const openFill = useContext(OpenFill);
  const tokens = text ? estimateTokens(text) : 0;
  return (
    <div className="nv-ed-label">
      <span className="nv-label min-w-0 flex-1">{label}</span>
      {tokens > 0 && <span className="nv-ed-tokens">{formatTokens(tokens)} tokens</span>}
      {children}
      {ai && openFill && (
        <Button type="button" variant="icon" size="sm" icon={Wand2} className="nv-ed-ai" onClick={() => openFill(ai)}
          title={`Write ${String(name).toLowerCase()} with AI`} aria-label={`Write ${String(name).toLowerCase()} with AI`} />
      )}
    </div>
  );
}

/* ---------- rows that open in place ----------

   Openings, people, places: a row shows the first words, a tap opens its
   fields under it, the grip drags it into order (the arrows do the same from
   the keyboard). { rows: [{ id }], onChange, look(row, i) -> { pic, title, sub },
   fields(row, i), noun, openId, onOpen } */
export function RowList({ rows, onChange, look, fields, noun, openId, onOpen, onRemove }) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const order = useReorder({ ids: rows.map((r) => r.id), enabled: rows.length > 1, onReorder: (ids) => onChange(ids.map((id) => byId.get(id))) });
  const shift = (i, by) => {
    const next = rows.slice();
    next.splice(i + by, 0, ...next.splice(i, 1));
    onChange(next);
  };
  if (!rows.length) return null;
  return (
    <div className="nv-block nv-ed-rows">
      {rows.map((r, i) => {
        const { pic, title, sub } = look(r, i);
        const open = openId === r.id;
        const { onPointerDown: _press, onContextMenu: _menu, className: _class, ...item } = order.item(r.id); // only the grip lifts a row: its fields need the press
        return (
          <div key={r.id} {...item} className="relative">
            <div className="nv-ed-item">
              {rows.length > 1 && <span className="nv-ed-grip" aria-hidden="true" {...order.handle(r.id)}><GripVertical size={16} /></span>}
              <button type="button" className="nv-ed-item-main" aria-expanded={open} onClick={() => onOpen(open ? null : r.id)}>
                {pic}
                <span className="nv-ed-item-text"><span>{title}</span>{sub && !open && <span>{sub}</span>}</span>
                <ChevronDown size={16} className="nv-chevron text-[var(--nv-faint)] shrink-0" data-angle="180" data-open={open ? "1" : "0"} aria-hidden="true" />
              </button>
            </div>
            {open && (
              <div className="nv-ed-item-open">
                {fields(r, i)}
                <div className="nv-ed-listhead">
                  {rows.length > 1 && <>
                    <Button type="button" variant="icon" size="sm" icon={ArrowUp} disabled={i === 0} onClick={() => shift(i, -1)} aria-label="Move up" title="Move up" />
                    <Button type="button" variant="icon" size="sm" icon={ArrowDown} disabled={i === rows.length - 1} onClick={() => shift(i, 1)} aria-label="Move down" title="Move down" />
                  </>}
                  <span className="flex-1" />
                  <Button type="button" variant="danger" size="sm" icon={Trash2} onClick={() => onRemove(r, i)} aria-label={`Remove ${noun}`}>Remove</Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* The picture of what is being made: tap it to choose one (a photo or a clip,
   then the crop), with the way to take it off beside it. */
export function EditorPicture({ value, onChange, label = "Picture", children }) {
  const pick = useAvatarFile(onChange, label);
  return (
    <div>
      <div className="nv-ed-pic">
        <button type="button" className="nv-ed-pic-btn" onClick={pick.open} aria-label={value ? `Change ${label.toLowerCase()}` : `Choose ${label.toLowerCase()}`} title={value ? "Change" : undefined}>
          {value ? <Media src={value} alt="" /> : <span className="nv-ed-pic-empty"><ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />Picture</span>}
        </button>
        <div className="nv-ed-pic-side">
          {children}
          {value && <>
            <Button type="button" size="sm" onClick={pick.open}>Change</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange("")}>Remove</Button>
          </>}
        </div>
      </div>
      {pick.input}
      {pick.err && <p role="alert" className="nv-form-error mt-2">{pick.err}</p>}
      {pick.editor}
    </div>
  );
}

/* Tags as chips: Enter or a comma keeps the word, Backspace on nothing takes
   the last one back into the box. */
export function TagField({ label = "Tags", value, onChange, ai }) {
  const id = useId();
  const [text, setText] = useState("");
  const tags = value || [];
  const keep = (raw) => {
    const next = raw.split(",").map((t) => t.trim()).filter((t) => t && !tags.includes(t));
    if (next.length) onChange([...tags, ...new Set(next)]);
    setText("");
  };
  return (
    <div>
      <FieldHead label={<label htmlFor={id}>{label}</label>} name={label} ai={ai} />
      <div className="nv-ed-tags">
        {tags.map((t, i) => (
          <span key={`${t}${i}`} className="nv-ed-tag"><span>{t}</span>
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((_, j) => j !== i))}><X size={14} aria-hidden="true" /></button>
          </span>
        ))}
        <input id={id} value={text} placeholder={tags.length ? "" : "Add a tag"} enterKeyHint="done"
          onChange={(e) => (e.target.value.includes(",") ? keep(e.target.value) : setText(e.target.value))}
          onBlur={() => text.trim() && keep(text)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); keep(text); }
            else if (e.key === "Backspace" && !text && tags.length) { e.preventDefault(); setText(tags.at(-1)); onChange(tags.slice(0, -1)); }
          }} />
      </div>
    </div>
  );
}
