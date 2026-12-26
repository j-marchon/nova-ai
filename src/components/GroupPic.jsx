import { Media } from "./media.jsx";

/* One picture for several people: the first two, overlapping. Still, so a list
   of chats costs nothing while nobody touches it. */
export function GroupPic({ people, size = "", className = "" }) {
  const pics = (people || []).filter((p) => p?.src).slice(0, 2);
  if (!pics.length) return null;
  return (
    <span className={`nv-group-pic ${size} ${className}`} data-n={pics.length} role="img" aria-label={people.map((p) => p.name).filter(Boolean).join(", ")}>
      {pics.map((p, i) => <Media key={i} src={p.src} alt="" thumb={160} />)}
    </span>
  );
}
