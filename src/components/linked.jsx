import { useRef, useState } from "react";
import { X } from "lucide-react";
import { Button, useBackLayer } from "./ui.jsx";
import { picturesIn } from "../lib/pictures.js";

/* A picture a card links to (lib/pictures.js). No referrer: imgur refuses
   one that names an app, and the host has no need to know. */
export function LinkedPicture({ url, alt, onOpen }) {
  const [gone, setGone] = useState(false);
  if (gone) return <a className="nv-linked-gone" href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{alt || "Picture"} did not load</a>;
  return (
    <button type="button" className="nv-linked" aria-label={`View ${alt || "picture"}`} onClick={(e) => { e.stopPropagation(); onOpen?.(url); }}>
      <img src={url} alt={alt} referrerPolicy="no-referrer" loading="lazy" decoding="async" draggable={false} onError={() => setGone(true)} />
    </button>
  );
}

/* Every picture a card links to, in a row on its page. */
export function LinkedPictures({ from }) {
  const [open, setOpen] = useState(null);
  const pictures = picturesIn(from);
  if (!pictures.length) return null;
  return (
    <div className="nv-linked-row" aria-label="Pictures" data-noswipe>
      {pictures.map((p) => <LinkedPicture key={p.url} {...p} onOpen={setOpen} />)}
      {open && <ImageLightbox src={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function ImageLightbox({ src, onClose }) {
  const root = useRef(null);
  useBackLayer(onClose, () => root.current);
  return <div ref={root} className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 nv-fade" onClick={onClose} data-testid="image-lightbox">
    <div className="nv-pop relative max-w-4xl max-h-[90vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
      <img src={src} referrerPolicy="no-referrer" alt="Enlarged preview" className="max-w-full max-h-[85vh] rounded-2xl object-contain border border-[var(--nv-edge-ink)]" />
      <Button type="button" variant="icon" icon={X} onClick={onClose} className="absolute top-3 right-3 rounded-full bg-[var(--nv-control)] text-white border border-[var(--nv-edge-ink)] [--nv-btn-icon:18px]" aria-label="Close preview" title="Close preview" />
    </div>
  </div>;
}
