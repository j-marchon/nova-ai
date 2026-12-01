import { useLayoutEffect, useRef, useState } from "react";
import { BadgeCheck, BarChart2, Heart, Image as ImageIcon, Link2, MessageCircle, Play, Quote, Repeat2, Sparkles } from "lucide-react";
import { ActionMenu, Button, Skeleton } from "../ui.jsx";
import { pop } from "../motion/runtime.js";
import { compactCount } from "../../lib/phone.js";
import { PhoneAvatar, hashOf, openAccount } from "./parts.jsx";
import { canDevelop, develop, useDeveloping } from "./media.js";
import { isVerified as verifiedIn } from "./social.js";

/* ---------- one post on the feed ----------

   Avatar, name, verified check, @handle and age; what it replies to; text;
   its photo (a picture, or the description in a tinted panel with Develop,
   the only way a picture is ever made); the quoted post; and the action row
   of Reply, Repost (Repost or Quote) and Like with compact counts;
   `showParent` also shows the post a reply answers (the profile's Replies). A repost
   shows "X reposted" over the post it repeats; the actions act on that post. */

const isVerified = (ctx, key) => verifiedIn(ctx.h, key);

function Verified() {
  return <BadgeCheck size={14} className="shrink-0" style={{ color: "var(--nv-ink)" }} aria-label="Verified" role="img" data-verified="" />;
}

/* The author row: avatar and name open the account's profile page. */
function Byline({ ctx, post, small = false }) {
  const name = ctx.accounts.nameOf(post.by);
  const handle = ctx.accounts.handleOf(post.by);
  const profile = () => openAccount(ctx, post.by);
  return (
    <div className="flex items-center gap-1 min-w-0 leading-tight">
      <button type="button" onClick={profile} className={`min-w-0 inline-flex items-center gap-1 ${small ? "" : "min-h-6"} text-left`} aria-label={`${name}, @${handle}`} data-profile={post.by}>
        <span className={`truncate font-bold text-zinc-100 ${small ? "text-[13px]" : "text-[15px]"}`}>{name}</span>
        {isVerified(ctx, post.by) && <Verified />}
        <span className={`truncate text-zinc-500 ${small ? "text-xs" : "text-[15px]"}`}>@{handle}</span>
      </button>
      <span className={`shrink-0 text-zinc-500 ${small ? "text-xs" : "text-[15px]"}`} aria-hidden>·</span>
      <span className={`shrink-0 text-zinc-500 tabular-nums ${small ? "text-xs" : "text-[15px]"}`} data-age="">{ctx.ageLabel(post)}</span>
    </div>
  );
}

/* A photo: the picture, a skeleton while it develops, or the description. */
export function Photo({ ctx, post, compact = false }) {
  const developing = useDeveloping(post.id);
  if (post.image) {
    return (
      <button type="button" onClick={() => ctx.onPreview?.(post.image)} className="block w-full max-w-full mt-2 rounded-2xl overflow-hidden border border-[var(--nv-line)]" aria-label="View photo">
        <img src={post.image} alt={post.photo || "Photo"} className={`block w-full object-cover ${compact ? "max-h-40" : "max-h-[420px]"}`} loading="lazy" />
      </button>
    );
  }
  if (!post.photo) return null;
  if (developing) return <Skeleton className="mt-2 w-full aspect-[4/3] rounded-2xl" />;
  const can = !compact && canDevelop(ctx.settings);
  return (
    <div
      className="mt-2 w-full max-w-full rounded-2xl px-4 py-3 border border-[var(--nv-line)]"
      style={{ background: "color-mix(in srgb, var(--nv-ink) 7%, var(--nv-bg))" }}
      data-described-photo=""
    >
      <div className="flex items-start gap-2">
        <ImageIcon size={15} className="mt-0.5 shrink-0 text-zinc-500" aria-hidden />
        <p className={`flex-1 min-w-0 italic leading-relaxed text-zinc-300 break-words ${compact ? "text-xs line-clamp-3" : "text-sm"}`}>
          <span className="sr-only">Photo: </span>{post.photo}
        </p>
      </div>
      {can && (
        <div className="mt-2 flex justify-end">
          <Button type="button" icon={Sparkles} onClick={() => develop(post, ctx)} className="px-3.5 text-xs [--nv-btn-icon:14px] border border-[var(--nv-line)]" data-develop="">
            Develop
          </Button>
        </div>
      )}
    </div>
  );
}

/* ---------- media an account posts, described in words ----------

   `post.media`: { kind: "gif" | "video" | "photo" | "poll" | "link", text,
   dur? (a video's length), options? (a poll's) }. Nothing is a real file:
   each kind is drawn as its embed (a GIF badge on a looping sheen, a play
   button and the length, a poll's bars, a link card) around the words. */
export const MEDIA_KINDS = ["gif", "video", "photo", "poll", "link"];
const words = (v, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/* a seeded 0..1 from a string and a salt */
const unit = (id, salt) => (hashOf(`${id}:${salt}`) % 10000) / 10000;

/* A poll's shares (whole percents adding up to 100), seeded by the post. */
export function pollShares(id, n) {
  const w = Array.from({ length: n }, (_, i) => 0.15 + unit(id, `poll${i}`) ** 1.6);
  const sum = w.reduce((a, b) => a + b, 0);
  const pct = w.map((x) => Math.floor((x / sum) * 100));
  pct[pct.indexOf(Math.max(...pct))] += 100 - pct.reduce((a, b) => a + b, 0);
  return pct;
}

/* a picture-like box: its colours from the post, the words over it */
function Frame({ id, compact, children, label }) {
  const h = hashOf(id) % 360;
  return (
    <div
      role="img"
      aria-label={label}
      className={`relative mt-2 w-full max-w-full overflow-hidden rounded-2xl border border-[var(--nv-line)] ${compact ? "aspect-[16/7]" : "aspect-[16/10]"}`}
      style={{ backgroundImage: `radial-gradient(120% 90% at 20% 15%, hsl(${h} 55% 38%), transparent 60%), radial-gradient(100% 100% at 85% 90%, hsl(${(h + 70) % 360} 50% 30%), transparent 65%), linear-gradient(160deg, hsl(${(h + 200) % 360} 30% 16%), #0b0b0d)` }}
    >
      {children}
    </div>
  );
}

const Pill = ({ children, className = "" }) => (
  <span className={`absolute rounded-md px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-white ${className}`} style={{ background: "rgb(0 0 0 / .62)" }}>{children}</span>
);

export function Media({ post, compact = false }) {
  const m = post?.media;
  if (!m || typeof m !== "object" || !MEDIA_KINDS.includes(m.kind)) return null;
  const text = words(m.text);
  const id = post.id;
  if (m.kind === "poll") {
    const options = (Array.isArray(m.options) ? m.options : []).map((o) => words(o, 60)).filter(Boolean).slice(0, 4);
    if (options.length < 2) return null;
    const pct = pollShares(id, options.length);
    const top = Math.max(...pct);
    const votes = Math.max(3, Math.round((post.stats?.likes || 10) * (0.4 + unit(id, "votes"))));
    return (
      <div className="mt-2 space-y-1.5" data-media="poll" role="group" aria-label={`Poll: ${text || options.join(", ")}`}>
        {options.map((o, i) => (
          <div key={i} className="relative flex items-center h-9 rounded-lg overflow-hidden" data-poll-option={pct[i]}>
            <span aria-hidden className="absolute inset-y-0 left-0 rounded-lg" style={{ width: `${pct[i]}%`, background: pct[i] === top ? "color-mix(in srgb, var(--acc, #1d9bf0) 45%, transparent)" : "color-mix(in srgb, var(--nv-ink) 14%, transparent)" }} />
            <span className={`relative flex-1 min-w-0 px-3 truncate text-[15px] ${pct[i] === top ? "font-bold text-zinc-100" : "text-zinc-200"}`}>{o}</span>
            <span className={`relative shrink-0 px-3 text-[15px] tabular-nums ${pct[i] === top ? "font-bold text-zinc-100" : "text-zinc-300"}`}>{pct[i]}%</span>
          </div>
        ))}
        <p className="text-[13px] text-zinc-500 tabular-nums">{compactCount(votes)} votes · Final results</p>
      </div>
    );
  }
  if (!text) return null;
  if (m.kind === "link") {
    const domain = (text.match(/\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/i) || [])[1] || "";
    const title = domain ? text.replace(domain, "").replace(/[\s·|—–-]+$/, "").replace(/^[\s·|—–-]+/, "").trim() || text : text;
    return (
      <div className="mt-2 flex items-stretch rounded-2xl overflow-hidden border border-[var(--nv-line)]" data-media="link">
        <span aria-hidden className="shrink-0 w-[88px] flex items-center justify-center" style={{ background: `linear-gradient(150deg, hsl(${hashOf(id) % 360} 45% 32%), #0b0b0d)` }}><Link2 size={22} className="text-white/80" /></span>
        <span className="flex-1 min-w-0 px-3 py-2.5">
          {domain && <span className="block text-[13px] text-zinc-500 truncate">{domain}</span>}
          <span className="block text-[15px] leading-snug text-zinc-100 line-clamp-2">{title}</span>
        </span>
      </div>
    );
  }
  const caption = <p className={`absolute inset-x-0 bottom-0 px-3 pb-2.5 pt-8 text-white leading-snug ${compact ? "text-xs line-clamp-2" : "text-[13px] line-clamp-3"}`} style={{ background: "linear-gradient(transparent, rgb(0 0 0 / .7))" }}>{text}</p>;
  if (m.kind === "gif") {
    return (
      <div data-media="gif">
        <Frame id={id} compact={compact} label={`GIF: ${text}`}>
          <span aria-hidden className="nv-gif-sheen absolute inset-0" />
          {caption}
          <Pill className="left-2.5 top-2.5">GIF</Pill>
        </Frame>
      </div>
    );
  }
  if (m.kind === "video") {
    const dur = words(m.dur, 8);
    return (
      <div data-media="video">
        <Frame id={id} compact={compact} label={`Video${dur ? `, ${dur}` : ""}: ${text}`}>
          <span aria-hidden className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full flex items-center justify-center" style={{ background: "rgb(0 0 0 / .55)", border: "2px solid rgb(255 255 255 / .85)" }}>
            <Play size={20} fill="#fff" className="text-white ml-0.5" />
          </span>
          {caption}
          {dur && <Pill className="left-2.5 top-2.5 tabular-nums">{dur}</Pill>}
        </Frame>
      </div>
    );
  }
  /* a photo in words, like post.photo */
  return (
    <div data-media="photo">
      <Frame id={id} compact={compact} label={`Photo: ${text}`}>
        <ImageIcon size={18} aria-hidden className="absolute left-3 top-3 text-white/70" />
        {caption}
      </Frame>
    </div>
  );
}

/* The quoted post, small, inside the card; tapping it opens it. */
/* a story by id, while it is on the phone */
export const storyById = (ctx, id) => (ctx.v?.stories || []).find((st) => st.id === id) || null;

/* A quoted story ("Post about it"): small, with its owner; tapping opens it. */
function StoryEmbed({ ctx, story }) {
  const name = ctx.accounts.nameOf(story.by);
  return (
    <button
      type="button"
      onClick={() => ctx.open({ app: "murmur", story: story.by })}
      className="mt-2 w-full max-w-full text-left rounded-2xl border border-[var(--nv-line)] overflow-hidden"
      aria-label={`${name}'s story`}
      data-embed-story={story.id}
    >
      <span className="flex items-center gap-2 px-3 pt-2.5 min-w-0">
        <span className="shrink-0 rounded-full p-[1.5px]" style={{ backgroundImage: "linear-gradient(45deg, #f9ce34, #ee2a7b 55%, #6228d7)" }}>
          <PhoneAvatar src={ctx.avatarOf(story.by)} name={name} size={20} />
        </span>
        <span className="min-w-0 truncate text-[13px] font-semibold text-zinc-100">{name}</span>
        <span className="shrink-0 text-xs text-zinc-500">· Story</span>
      </span>
      {story.image
        ? <img src={story.image} alt={story.photo || "Story"} className="block mt-2 w-full max-h-40 object-cover" loading="lazy" />
        : <span className="block px-3 pb-3 pt-1 text-[13px] leading-snug text-zinc-200 whitespace-pre-wrap break-words line-clamp-4">{story.text || story.photo}</span>}
    </button>
  );
}

export function Embed({ ctx, id }) {
  const post = ctx.postById(id);
  const story = post ? null : storyById(ctx, id);
  if (story) return <StoryEmbed ctx={ctx} story={story} />;
  if (!post) {
    return <p className="mt-2 px-3 py-3 rounded-2xl border border-[var(--nv-line)] text-[13px] text-zinc-500">This post is unavailable.</p>;
  }
  const name = ctx.accounts.nameOf(post.by);
  return (
    <div className="mt-2 rounded-2xl border border-[var(--nv-line)] overflow-hidden max-w-full" data-embed={post.id}>
      <div className="flex items-center gap-2 px-3 pt-2.5 min-w-0">
        <PhoneAvatar src={ctx.avatarOf(post.by)} name={name} size={20} />
        <div className="min-w-0 flex-1"><Byline ctx={ctx} post={post} small /></div>
      </div>
      <button type="button" onClick={() => ctx.open({ app: "murmur", post: post.id })} className="block w-full text-left px-3 pb-3 pt-1" aria-label={`Quoted post by ${name}`}>
        {post.text && <p className="text-[13px] leading-snug text-zinc-200 whitespace-pre-wrap break-words line-clamp-4">{post.text}</p>}
      </button>
      {(post.photo || post.image) && <div className="px-3 pb-3 -mt-2"><Photo ctx={ctx} post={post} compact /></div>}
      {post.media && <div className="px-3 pb-3 -mt-2"><Media post={post} compact /></div>}
    </div>
  );
}

function ActionButton({ icon: Icon, count, label, on, onClick, filled, testid }) {
  const icon = useRef(null);
  const was = useRef(on);
  useLayoutEffect(() => {
    if (on && !was.current) pop(icon.current);
    was.current = on;
  }, [on]);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      {...(on === undefined ? {} : { "aria-pressed": !!on })}
      data-action={testid}
      className="inline-flex items-center gap-1 h-9 min-w-10 px-2 rounded-full text-[13px] text-zinc-500 hover:text-zinc-100"
      style={on ? { color: "var(--nv-ink)" } : undefined}
    >
      <span ref={icon} className="inline-flex"><Icon size={17} fill={filled && on ? "currentColor" : "none"} /></span>
      <span className="tabular-nums" data-count="">{compactCount(count)}</span>
    </button>
  );
}

/* How many saw a post: a seeded multiple of its likes and replies. */
export function viewsOf(post, s) {
  return Math.round(Math.max(1, s.likes) * (14 + 30 * unit(post.id, "views")) + s.replies * 6 + s.reposts * 9);
}

/* Reply, Repost (a menu: Repost or Quote; a second tap undoes a repost),
   Like, and the views (a count, not a control). */
export function ActionRow({ ctx, post, onReply }) {
  const [menu, setMenu] = useState(false);
  const s = ctx.statsOf(post);
  const plural = (n, one, many) => `${compactCount(n)} ${n === 1 ? one : many}`;
  return (
    <div className="mt-0.5 -ml-2 flex items-center justify-between max-w-[340px] flex-nowrap" role="group" aria-label="Post actions">
      <ActionButton icon={MessageCircle} count={s.replies} label={`Reply, ${plural(s.replies, "reply", "replies")}`} onClick={onReply} testid="reply" />
      <ActionButton
        icon={Repeat2}
        count={s.reposts}
        on={!!post.reposted}
        label={post.reposted ? `Undo repost, ${plural(s.reposts, "repost", "reposts")}` : `Repost, ${plural(s.reposts, "repost", "reposts")}`}
        onClick={() => (post.reposted ? ctx.write.repost(post) : setMenu(true))}
        testid="repost"
      />
      <ActionButton
        icon={Heart}
        count={s.likes}
        on={!!post.liked}
        filled
        label={post.liked ? `Unlike, ${plural(s.likes, "like", "likes")}` : `Like, ${plural(s.likes, "like", "likes")}`}
        onClick={() => ctx.write.like(post)}
        testid="like"
      />
      <span className="inline-flex items-center gap-1 h-9 px-2 text-[13px] text-zinc-500" aria-label={`${compactCount(viewsOf(post, s))} views`} data-views="">
        <BarChart2 size={17} aria-hidden /><span className="tabular-nums" aria-hidden>{compactCount(viewsOf(post, s))}</span>
      </span>
      {menu && (
        <ActionMenu
          title="Repost"
          onClose={() => setMenu(false)}
          actions={[
            { icon: Repeat2, label: "Repost", run: () => ctx.write.repost(post) },
            { icon: Quote, label: "Quote", run: () => ctx.open({ app: "murmur", quote: post.id, focus: true }) },
          ]}
        />
      )}
    </div>
  );
}

/* One post. `onOpen` makes the text open the post's detail; without it the
   post is shown as the head of its own detail. */
export function PostCard({ ctx, post, onOpen, actions = true, showParent = false, big = false }) {
  if (post.kind === "repost") {
    const target = ctx.postById(post.ref);
    if (!target) return null;
    return (
      <div data-repost-by={post.by}>
        <p className="flex items-center gap-1.5 pt-2 -mb-2 pl-[38px] pr-4 text-[13px] font-semibold text-zinc-500 min-w-0">
          <Repeat2 size={14} className="shrink-0" aria-hidden />
          <span className="truncate">{post.by === "you" ? "You reposted" : `${ctx.accounts.nameOf(post.by)} reposted`}</span>
        </p>
        <PostCard ctx={ctx} post={target} onOpen={onOpen && (() => ctx.open({ app: "murmur", post: target.id }))} actions={actions} showParent={showParent} />
      </div>
    );
  }
  const name = ctx.accounts.nameOf(post.by);
  const parent = post.kind === "reply" ? ctx.postById(post.ref) : null;
  const text = post.text ? <p className={`${big ? "text-[17px] leading-normal" : "text-[15px] leading-snug"} text-zinc-100 whitespace-pre-wrap break-words`}>{post.text}</p> : null;
  if (big) return <BigPost ctx={ctx} post={post} name={name} parent={parent} text={text} actions={actions} />;
  return (
    <article className="flex gap-3 px-4 pt-3 pb-1 min-w-0" aria-label={`${name}: ${post.text || post.photo || post.media?.text || ""}`.slice(0, 120)}>
      <button type="button" onClick={() => openAccount(ctx, post.by)} aria-label={`${name}'s profile`} className="shrink-0 self-start w-10 h-10 rounded-full">
        <PhoneAvatar src={ctx.avatarOf(post.by)} name={name} size={40} />
      </button>
      <div className="flex-1 min-w-0">
        <Byline ctx={ctx} post={post} />
        {parent && (
          <p className="text-[13px] text-zinc-500 truncate" data-reply-to={parent.by}>
            Replying to <span className="text-zinc-300">@{ctx.accounts.handleOf(parent.by)}</span>
          </p>
        )}
        {text && (onOpen ? <button type="button" onClick={onOpen} className="block w-full text-left" data-open-post="">{text}</button> : <div>{text}</div>)}
        {!text && onOpen && <button type="button" onClick={onOpen} className="sr-only">Open post</button>}
        <Photo ctx={ctx} post={post} />
        <Media post={post} />
        {post.kind === "quote" && <Embed ctx={ctx} id={post.ref} />}
        {showParent && post.kind === "reply" && <div data-replied-to={post.ref}><Embed ctx={ctx} id={post.ref} /></div>}
        {actions && <ActionRow ctx={ctx} post={post} onReply={() => ctx.open({ app: "murmur", post: post.id, focus: true })} />}
      </div>
    </article>
  );
}

/* A post as the head of its own page: the author over the text, the text
   larger, then when, the views and the counts spelled out, then the actions. */
function BigPost({ ctx, post, name, parent, text, actions }) {
  const s = ctx.statsOf(post);
  const n = (v, one, many) => (
    <span className="whitespace-nowrap"><span className="font-bold text-zinc-100 tabular-nums">{compactCount(v)}</span> <span className="text-zinc-500">{v === 1 ? one : many}</span></span>
  );
  return (
    <article className="px-4 pt-3 min-w-0" aria-label={`${name}: ${post.text || post.photo || post.media?.text || ""}`.slice(0, 120)} data-big-post="">
      <div className="flex items-center gap-3 min-w-0">
        <button type="button" onClick={() => openAccount(ctx, post.by)} aria-label={`${name}'s profile`} className="shrink-0 w-10 h-10 rounded-full">
          <PhoneAvatar src={ctx.avatarOf(post.by)} name={name} size={40} />
        </button>
        <button type="button" onClick={() => openAccount(ctx, post.by)} className="min-w-0 text-left leading-tight" aria-label={`${name}, @${ctx.accounts.handleOf(post.by)}`} data-profile={post.by}>
          <span className="flex items-center gap-1 min-w-0"><span className="truncate text-[15px] font-bold text-zinc-100">{name}</span>{isVerified(ctx, post.by) && <Verified />}</span>
          <span className="block truncate text-[15px] text-zinc-500">@{ctx.accounts.handleOf(post.by)}</span>
        </button>
      </div>
      {parent && (
        <p className="mt-2 text-[15px] text-zinc-500 truncate" data-reply-to={parent.by}>
          Replying to <span className="text-zinc-300">@{ctx.accounts.handleOf(parent.by)}</span>
        </p>
      )}
      {text && <div className="mt-2">{text}</div>}
      <Photo ctx={ctx} post={post} />
      <Media post={post} />
      {post.kind === "quote" && <Embed ctx={ctx} id={post.ref} />}
      <p className="mt-3 text-[15px] text-zinc-500 tabular-nums">
        <span data-age="">{ctx.ageLabel(post)}</span> · <span className="font-bold text-zinc-100">{compactCount(viewsOf(post, s))}</span> Views
      </p>
      {(s.reposts > 0 || s.quotes > 0 || s.likes > 0) && (
        <p className="mt-3 py-3 border-t border-[var(--nv-line)] flex flex-wrap gap-x-5 gap-y-1 text-[15px]" data-testid="post-counts">
          {s.reposts > 0 && n(s.reposts, "Repost", "Reposts")}
          {s.quotes > 0 && <span data-testid="quote-count">{n(s.quotes, "Quote", "Quotes")}</span>}
          {s.likes > 0 && n(s.likes, "Like", "Likes")}
        </p>
      )}
      {actions && (
        <div className="border-t border-[var(--nv-line)] py-0.5">
          <ActionRow ctx={ctx} post={post} onReply={() => ctx.open({ app: "murmur", post: post.id, focus: true })} />
        </div>
      )}
    </article>
  );
}

/* A card of a streaming batch (tick.preview): a post, story or reply the
   job has written but not saved yet, at full strength and in a saved
   post's exact geometry (the action row stands there, inert, without
   counts), so the saved post takes its place without anything moving. Its
   author is the raw handle the model wrote, matched to a known account when
   there is one. Nothing on it is interactive. */
export function PreviewCard({ ctx, item, story = false, reply = false, replyingTo = "" }) {
  const raw = String(item.by || "").replace(/^@+/, "").trim();
  const key = raw ? ctx.accounts.keyOf?.(raw) || null : null;
  const name = key ? ctx.accounts.nameOf(key) : raw || "Someone";
  const handle = key ? ctx.accounts.handleOf(key) : raw;
  const verified = key ? isVerified(ctx, key) : false;
  return (
    <article className="flex gap-3 px-4 pt-3 pb-1 min-w-0" aria-label={`${name}: ${item.text || item.photo || ""}`.slice(0, 120)} data-preview={story ? "story" : reply ? "reply" : "post"}>
      <div className="shrink-0 self-start w-10 h-10 rounded-full">
        <PhoneAvatar src={key ? ctx.avatarOf(key) : null} name={name} size={40} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1 min-w-0 min-h-6 leading-tight">
          <span className="truncate text-[15px] font-bold text-zinc-100">{name}</span>
          {verified && <Verified />}
          {handle && <span className="truncate text-[15px] text-zinc-500">@{handle}</span>}
          {story && <span className="shrink-0 text-[15px] text-zinc-500">· Story</span>}
        </div>
        {reply && replyingTo && (
          <p className="text-[13px] text-zinc-500 truncate">Replying to <span className="text-zinc-300">@{replyingTo}</span></p>
        )}
        {item.text && <p className="text-[15px] leading-snug text-zinc-100 whitespace-pre-wrap break-words">{item.text}</p>}
        {item.media && <Media post={{ id: String(item.id || item.text || name), media: item.media, stats: { likes: 10 } }} />}
        {item.photo && (
          <div className="mt-2 w-full max-w-full rounded-2xl px-4 py-3 border border-[var(--nv-line)]" style={{ background: "color-mix(in srgb, var(--nv-ink) 7%, var(--nv-bg))" }} data-described-photo="">
            <p className="flex items-start gap-2 text-sm italic leading-relaxed text-zinc-300 break-words">
              <ImageIcon size={15} className="mt-0.5 shrink-0 text-zinc-500" aria-hidden />
              <span className="flex-1 min-w-0"><span className="sr-only">Photo: </span>{item.photo}</span>
            </p>
          </div>
        )}
        {!story && (
          <div aria-hidden className="mt-0.5 -ml-2 flex items-center justify-between max-w-[340px] text-zinc-600" data-preview-actions="">
            {[MessageCircle, Repeat2, Heart, BarChart2].map((Icon, i) => <span key={i} className="inline-flex items-center h-9 min-w-10 px-2"><Icon size={17} /></span>)}
          </div>
        )}
      </div>
    </article>
  );
}
