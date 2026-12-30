import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, RefreshCw, Search, Star, User } from "lucide-react";
import { Button, EmptyState, Skeleton } from "../components/ui.jsx";
import { LinkedPictures } from "../components/linked.jsx";
import { Media } from "../components/media.jsx";
import { morphFrom, withMorph } from "../components/motion/effects.js";
import { CHUB_PAGE, chubCreator, chubNotes, chubPicture, chubSearch, isAdultHit } from "../lib/chub.js";
import { withoutPictures } from "../lib/pictures.js";
import { calculateCardTokens } from "../lib/tokens.js";
import { CardGrid, ChubCard } from "./library/Card.jsx";
import { FilterChips } from "./library/Menus.jsx";
import { Detail } from "./library/Profile.jsx";
import { plainLine } from "./library/cards.js";

/* ---------- Chub ----------

   What the Library's grid shows while its Chub button is on. The search, the
   sort and the filters live in the Library's bar (`find`); here are the
   results, 24 at a time as the list is scrolled, a card's page and its
   creator's. Starred cards are kept on this device. */
export const compact = (n) => (n == null ? null : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));

export function ChubBrowser({ data, update, find, setFind, setText, size, blurb, importCard, onStartChat }) {
  const { q, tags, creator, sort, shuffle } = find;
  const [hits, setHits] = useState([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(null);
  const [detail, setDetail] = useState(null);     // a hit
  const [importing, setImporting] = useState(null); // fullPath in flight
  const [importErr, setImportErr] = useState(null);
  const reqRef = useRef(0);
  const sentinel = useRef(null);

  const safe = data.settings.chubSafe !== false;
  const allFavs = data.settings.chubFavorites || [];
  const favs = useMemo(() => (safe ? allFavs.filter((f) => !isAdultHit(f)) : allFavs), [allFavs, safe]);
  /* looked up once per card, so built once per change */
  const favPaths = useMemo(() => new Set(allFavs.map((f) => f.fullPath)), [allFavs]);
  const localByPath = useMemo(() => {
    const m = new Map();
    for (const c of data.characters) {
      const p = c.source?.fullPath;
      if (p && !m.has(p)) m.set(p, c);
    }
    return m;
  }, [data.characters]);
  const showingFavs = sort === "favorites";

  const toggleFav = (hit) =>
    update((d) => {
      const list = d.settings.chubFavorites || [];
      const has = list.some((f) => f.fullPath === hit.fullPath);
      return { ...d, settings: { ...d.settings, chubFavorites: has ? list.filter((f) => f.fullPath !== hit.fullPath) : [hit, ...list] } };
    });

  const load = async (n, reset) => {
    const id = ++reqRef.current;
    setLoading(true);
    setErr(null);
    try {
      const r = await chubSearch({ q, page: n, sort, safe, tags, creator });
      if (id !== reqRef.current) return;
      setHits((prev) => {
        const base = reset ? [] : prev;
        const seen = new Set(base.map((h) => h.fullPath));
        return [...base, ...r.hits.filter((h) => !seen.has(h.fullPath))];
      });
      setPage(n);
      setDone((r.raw ?? r.hits.length) < CHUB_PAGE);
    } catch (e) {
      if (id === reqRef.current) setErr(e.message || "Could not reach Chub.");
    } finally {
      if (id === reqRef.current) setLoading(false);
    }
  };

  /* a new search or sort starts over */
  useEffect(() => {
    if (showingFavs) return;
    setHits([]);
    setDone(false);
    load(1, true);
  }, [q, sort, shuffle, safe, tags.join("\n"), creator]);

  /* next page when the bottom of the list scrolls into view */
  useEffect(() => {
    const el = sentinel.current;
    if (!el || showingFavs || done || loading || err) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) load(page + 1, false); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [page, done, loading, err, showingFavs, hits.length]);

  const runImport = async (fullPath) => {
    setImporting(fullPath);
    setImportErr(null);
    try { await importCard(fullPath); }
    catch (e) { setImportErr(e.message || "The import failed."); }
    finally { setImporting(null); }
  };

  /* from a card's page: its creator's profile, or every card with a tag */
  const openCreator = (name) => { setDetail(null); setText(""); setFind({ creator: name, tags: [], q: "", ...(showingFavs || sort === "random" ? { sort: "download_count" } : {}) }); };
  const searchTag = (t) => { setDetail(null); setText(""); setFind({ creator: "", q: "", tags: [t], ...(showingFavs ? { sort: "download_count" } : {}) }); };

  /* The cards are memoised, so they get one lasting handle to the current callbacks. */
  const actions = useRef(null);
  actions.current = {
    open: (h, el) => { morphFrom(el?.querySelector(".lib-pic")); withMorph(() => { setDetail(h); setImportErr(null); }); },
    toggleFav,
  };

  const shown = showingFavs ? favs : hits;
  const narrowed = !!(q || tags.length || creator);
  const d = detail, mine = d ? localByPath.get(d.fullPath) : null, maker = d && (d.creator || d.fullPath.split("/")[0]);

  return (
    <>
      <FilterChips find={find} setFind={setFind} />
      {creator && !showingFavs && <CreatorHeader username={creator} onBack={() => setFind({ creator: "" })} />}

      <CardGrid size={size} count={shown.length}>
        {shown.map((h) => <div key={h.fullPath}><ChubCard hit={h} blurb={blurb ? plainLine(h.tagline, h.name) : ""} mine={localByPath.has(h.fullPath)} fav={favPaths.has(h.fullPath)} actions={actions} /></div>)}
        {/* the shape of the cards on their way */}
        {loading && !showingFavs && Array.from({ length: hits.length ? 3 : 8 }, (_, i) => <Skeleton key={i} className="lib-ghost" />)}
      </CardGrid>
      {loading && !showingFavs && <span role="status" className="sr-only">Loading</span>}

      {showingFavs && !favs.length && <EmptyState icon={Star} title="No favourites yet" subtitle="Press the star on a card to keep it here." action={<Button onClick={() => setFind({ sort: "random" })}>Show all of Chub</Button>} />}
      {!showingFavs && !loading && !err && page > 0 && !hits.length && (
        <EmptyState icon={Search} title="Nothing found" action={narrowed && <Button onClick={() => { setText(""); setFind({ q: "", tags: [], creator: "" }); }}>Clear search</Button>} />
      )}
      {err && !showingFavs && <EmptyState title={err} action={<Button icon={RefreshCw} onClick={() => load(hits.length ? page + 1 : 1, !hits.length)}>Try again</Button>} />}
      {!showingFavs && <div ref={sentinel} className="h-1" />}

      {d && (
        <Detail title={d.name} onClose={() => setDetail(null)} pic={<Media src={mine?.avatar || chubPicture(d)} alt={d.name} lazy={false} />}>
          <ChubNotes fullPath={d.fullPath} tagline={d.tagline} />
          <div className="lib-actions">
            {mine
              ? <Button variant="primary" onClick={() => { setDetail(null); onStartChat(mine); }}>Start chat</Button>
              : <Button variant="primary" disabled={importing === d.fullPath} onClick={() => runImport(d.fullPath)}>{importing === d.fullPath ? "Importing" : "Import"}</Button>}
            <Button aria-label={favPaths.has(d.fullPath) ? "Remove from favourites" : "Add to favourites"} aria-pressed={favPaths.has(d.fullPath)} onClick={() => toggleFav(d)}>
              <Star className="nv-btn-icon" fill={favPaths.has(d.fullPath) ? "currentColor" : "none"} aria-hidden="true" />
            </Button>
            <a className="nv-btn" href={`https://chub.ai/characters/${d.fullPath}`} target="_blank" rel="noreferrer" aria-label="Open on chub.ai" title="Open on chub.ai"><ExternalLink className="nv-btn-icon" aria-hidden="true" /></a>
          </div>
          {importErr && <p role="alert" className="nv-sub" style={{ color: "var(--nv-danger)" }}>{importErr}</p>}
          <div>
            {maker && <Button variant="ghost" icon={User} className="lib-maker" onClick={() => openCreator(maker)} aria-label={`See every card by ${maker}`}>{maker}</Button>}
            <p className="nv-sub">
              {[
                d.stars != null && `${compact(d.stars)} downloads`,
                d.chats != null && `${compact(d.chats)} chats`,
                d.favorites != null && `${compact(d.favorites)} favourites`,
                d.rating != null && `${d.rating.toFixed(1)}★${d.ratings ? ` (${compact(d.ratings)})` : ""}`,
                d.tokens != null ? `${compact(d.tokens)} tokens` : mine && `~${compact(calculateCardTokens({ character: mine }))} tokens`,
                d.createdAt && `made ${new Date(d.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`,
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
          {d.topics?.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Tags">
              {d.topics.slice(0, 24).map((t) => <button key={t} type="button" className="lib-tag" onClick={() => searchTag(t)} aria-label={`Every card tagged ${t}`}>{t}</button>)}
            </div>
          )}
        </Detail>
      )}
    </>
  );
}

/* A creator's profile, the way chub.ai shows it above their cards: their
   picture and name, followers and card count, and their bio. */
function CreatorHeader({ username, onBack }) {
  const [u, setU] = useState(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    let alive = true;
    setU(null); setMore(false);
    chubCreator(username).then((x) => alive && setU(x)).catch(() => alive && setU({ username, name: username, bio: "", avatar: "" }));
    return () => { alive = false; };
  }, [username]);
  const bio = u?.bio || "";
  return (
    <section aria-label={`${username} on Chub`} className="nv-fade nv-block lib-creator">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack} aria-label="Back to all of Chub" className="w-8 px-0 shrink-0" />
        {u?.avatar
          ? <img src={u.avatar} alt="" className="w-12 h-12 rounded-full object-cover shrink-0" />
          : <span className="w-12 h-12 rounded-full bg-[var(--nv-control)] inline-flex items-center justify-center shrink-0"><User size={18} /></span>}
        <div className="min-w-0 flex-1">
          <p className="text-base font-medium truncate">{u?.name || username}</p>
          <p className="nv-sub">
            {[u?.name && u.name !== username && `@${username}`, u?.cards != null && `${compact(u.cards)} cards`, u?.followers != null && `${compact(u.followers)} followers`].filter(Boolean).join(" · ") || "Creator"}
          </p>
        </div>
        <a href={`https://chub.ai/users/${encodeURIComponent(username)}`} target="_blank" rel="noreferrer" className="nv-btn nv-btn--icon shrink-0" aria-label="Open their profile on chub.ai">
          <ExternalLink size={16} />
        </a>
      </div>
      {bio && (
        <div>
          <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${more ? "" : "line-clamp-3"}`}>{bio}</p>
          {bio.length > 180 && <button type="button" onClick={() => setMore((m) => !m)} className="nv-sub underline underline-offset-2 mt-1">{more ? "Less" : "More"}</button>}
        </div>
      )}
    </section>
  );
}

/* The card's full public description, fetched when its page opens. */
/* The card's words. Chub cuts its short line at 200 characters, mid-word, so Read more opens the whole description. */
function ChubNotes({ fullPath, tagline }) {
  const [said, setSaid] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    setSaid(null); setOpen(false);
    chubNotes(fullPath).then((n) => alive && setSaid(n)).catch(() => alive && setSaid(""));
    return () => { alive = false; };
  }, [fullPath]);
  const line = String(tagline || "").trim(), notes = said === null ? null : withoutPictures(said);
  if (!line && notes === null) return <Skeleton className="h-16" />;
  if (!line && !said) return null;
  const more = line ? !!notes && notes !== line : notes.length > 240;
  const full = !line || notes?.startsWith(line.slice(0, 60)) ? notes : `${line}\n\n${notes}`;
  const cut = line.length > 190 && /[\p{L}\p{N},]$/u.test(line);
  return (
    <div>
      <p className={`lib-line whitespace-pre-wrap break-words ${line || open ? "" : "line-clamp-4"}`}>{open || !line ? full : cut ? `${line}…` : line}</p>
      {more && <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="lib-more">{open ? "Read less" : "Read more"}</button>}
      <LinkedPictures from={said} />
    </div>
  );
}
