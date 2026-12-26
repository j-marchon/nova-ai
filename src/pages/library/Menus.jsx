import { useState } from "react";
import { GripVertical, RefreshCw, X } from "lucide-react";
import { Button, Modal, Popover, Segmented, TextInput, ToggleRow } from "../../components/ui.jsx";
import { parseChubPath } from "../../lib/chub.js";
import { CARD_SIZES, CARD_SORTS, CHUB_SORTS } from "./cards.js";

const SIZES = Object.entries(CARD_SIZES).map(([id, label]) => ({ id, label }));

const Part = ({ title, children }) => <div className="lib-part"><p className="nv-label">{title}</p>{children}</div>;

/* How the cards look, the same for yours and Chub's. */
function Look({ size, blurb, setLook }) {
  return (
    <>
      <Part title="Card size"><Segmented options={SIZES} value={size} onChange={(cardSize) => setLook({ cardSize })} /></Part>
      <ToggleRow on={blurb} onClick={() => setLook({ cardDesc: !blurb })} title="Show the line under the name" />
    </>
  );
}

export function ViewMenu({ anchor, onClose, sort, canArrange, onArrange, ...look }) {
  return (
    <Popover title="View" anchor={anchor} onClose={onClose} width={320}>
      <div className="lib-menu">
        <Look {...look} />
        <Part title="Order">
          <Segmented options={CARD_SORTS} value={sort} onChange={(cardSort) => look.setLook({ cardSort })} />
        </Part>
        {canArrange && <Button icon={GripVertical} onClick={() => { onClose(); onArrange(); }} className="w-full">Arrange my order</Button>}
      </div>
    </Popover>
  );
}

export function FilterMenu({ anchor, onClose, find, setFind, safe, toggleSafe, ...look }) {
  return (
    <Popover title="Filter" anchor={anchor} onClose={onClose} width={340}>
      <div className="lib-menu">
        <Part title="Show">
          <Segmented options={CHUB_SORTS} value={find.sort} onChange={(sort) => setFind({ sort })} />
          {find.sort === "random" && <Button variant="ghost" size="sm" icon={RefreshCw} onClick={() => setFind({ shuffle: find.shuffle + 1 })}>Show others</Button>}
        </Part>
        <ToggleRow on={safe} onClick={toggleSafe} title="Hide NSFW" />
        <Look {...look} />
      </div>
    </Popover>
  );
}

/* the tags the results are narrowed to, each one a tap away from gone */
export function FilterChips({ find, setFind }) {
  if (!find.tags.length || find.sort === "favorites") return null;
  return <div className="lib-chips">{find.tags.map((t) => <Button key={t} size="sm" iconRight={X} aria-label={`Remove the tag ${t}`} onClick={() => setFind({ tags: find.tags.filter((x) => x !== t) })}>#{t}</Button>)}</div>;
}

/* A character from a chub.ai link. `run(fullPath)` imports it, or throws. */
export function LinkImport({ run, onClose }) {
  const [link, setLink] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const go = async (e) => {
    e.preventDefault();
    const path = parseChubPath(link);
    if (!path) { setError("That doesn't look like a Chub character link."); return; }
    setBusy(true); setError("");
    try { await run(path); onClose(); } catch (err) { setError(err.message || "The import failed."); setBusy(false); }
  };
  return (
    <Modal title="Import from a link" onClose={onClose} popup>
      <form onSubmit={go} className="space-y-3">
        <TextInput autoFocus value={link} onChange={(e) => { setLink(e.target.value); setError(""); }} placeholder="Paste a chub.ai character link" aria-label="Link to the character" aria-invalid={!!error} />
        {error && <p role="alert" className="nv-sub" style={{ color: "var(--nv-danger)" }}>{error}</p>}
        <Button type="submit" variant="primary" disabled={!link.trim() || busy} className="w-full">{busy ? "Importing" : "Import"}</Button>
      </form>
    </Modal>
  );
}
