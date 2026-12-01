/* The phone's world after the 1.4 feedback round: "Skip forward?", follower
   growth, media on posts, a famous persona's buzz, who may post stories,
   familiar faces in the feed, and story characters who are not the
   persona's friends online unless something says so. */
import { describe, expect, it } from "vitest";
import { mergeBatch, owedSlots, parseBatch, phoneBatch, pickVoices, storyAuthors, followersFor, FOLLOWER_BANDS } from "../src/lib/phoneBatch.js";
import { advanceClock, ageUnits } from "../src/lib/phoneClock.js";
import { statsOf } from "../src/lib/phoneStats.js";
import { YOU, addMessage, addPost, emptyHandset, normalizeHandset, setMe, skipPlan, withFollowers, SKIP_POST_MINUTES } from "../src/lib/phone.js";

const A = { id: "m2", swipe: 0 };
const messages = [
  { id: "m1", role: "user", content: "Hi." },
  { id: "m2", role: "assistant", content: "Mira nods." },
];
const characters = [{ key: "char:mira", name: "Mira Sol", handle: "mira_sol", card: "A barista.", present: false }];
const opts = { characters, userName: "Ana", messages };
const seeded = (level = "lively") => ({ ...emptyHandset(level), tick: { n: 1, lastMsgId: null, pending: false, seeded: true } });

describe("Skip forward?", () => {
  it("a DM whose answer is coming later is queued, up to its minute; one nobody answers is not", () => {
    let h = addMessage(seeded(), "npc:bo", "hey", A, { at: 100 });
    const later = { ...h, dmWait: { "npc:bo": { ...h.dmWait["npc:bo"], due: 160 } } };
    expect(skipPlan(later, messages, { kind: "dm", key: "npc:bo" })).toEqual({ queued: true, minutes: expect.any(Number) });
    expect(skipPlan(later, messages, { kind: "dm", key: "npc:bo" }).minutes).toBeGreaterThan(0);
    const never = { ...h, dmWait: { "npc:bo": { ...h.dmWait["npc:bo"], due: null } } };
    expect(skipPlan(never, messages, { kind: "dm", key: "npc:bo" })).toEqual({ queued: false, minutes: 0 });
  });
  it("the time skipped before the answer shows on the persona's post once it wakes", () => {
    let h = addPost(setMe(seeded(), { fame: 2, followers: 50000 }), { text: "hi", at: 0 }, A);
    const id = h.posts[0].id;
    const wake = (x) => mergeBatch(x, {}, { ...opts, mode: "respond", anchor: A, answered: [id] });
    const now = wake(h).posts.find((p) => p.id === id);
    const later = wake(advanceClock(h, SKIP_POST_MINUTES, A, messages)).posts.find((p) => p.id === id);
    const shown = (x, hh) => statsOf(x, ageUnits(x, hh, messages)).likes;
    expect(shown(later, advanceClock(h, SKIP_POST_MINUTES, A, messages))).toBeGreaterThan(shown(now, h) * 1.5);
  });
  it("a fresh post is queued for a couple of hours", () => {
    const h = addPost(setMe(seeded(), { followers: 500 }), { text: "hello world", pot: { likes: 40, reposts: 2, quotes: 1, replies: 3 } }, A);
    expect(skipPlan(h, messages, { kind: "post" })).toEqual({ queued: true, minutes: SKIP_POST_MINUTES });
    expect(skipPlan(seeded(), messages, { kind: "post" }).queued).toBe(false);
  });
});

describe("followers", () => {
  it("engagement on the persona's posts turns into followers once, and the gain is kept to show", () => {
    let h = setMe(seeded(), { followers: 1000 });
    h = { ...h, posts: [{ id: "p1", by: YOU, text: "x", kind: "post", stats: { likes: 400, reposts: 50, quotes: 0, replies: 50 }, pot: { likes: 400, reposts: 50, quotes: 0, replies: 50 }, tick: 1, anchor: A, at: 0 }] };
    const once = withFollowers(h, messages);
    expect(once.me.followers).toBe(1010);
    expect(once.me.followersGain).toBe(10);
    expect(withFollowers(once, messages)).toBe(once);
    expect(normalizeHandset(once).me).toMatchObject({ followers: 1010, engaged: 500, followersGain: 10 });
  });
  it("every new account gets a follower count inside its fame band", () => {
    const h = mergeBatch(seeded(), { accounts: [{ handle: "bigname", fame: 3 }], posts: [{ by: "bigname", text: "hi" }, { by: "nobody", text: "yo" }] }, { ...opts, mode: "refresh", anchor: A });
    const big = Object.values(h.people).find((p) => p.handle === "bigname");
    const small = Object.values(h.people).find((p) => p.handle === "nobody");
    expect(big.followers).toBeGreaterThanOrEqual(FOLLOWER_BANDS[3][0]);
    expect(small.followers).toBeLessThanOrEqual(FOLLOWER_BANDS[0][1]);
    expect(followersFor("npc:x", 1)).toBe(followersFor("npc:x", 1));
  });
});

describe("media", () => {
  it("a gif, a video, a poll and a link card are read, kept and shown to the model", () => {
    const parsed = parseBatch({ posts: [
      { by: "a", text: "me rn", media: { kind: "gif", text: "cat falling off a table" } },
      { by: "b", text: "", video: { text: "crowd chanting", dur: "0:14" } },
      { by: "c", text: "settle this", media: { type: "poll", text: "best era", options: ["old", "new"] } },
      { by: "d", text: "read this", media: { kind: "link", text: "Harbour closes for good" } },
      { by: "e", text: "bad poll", media: { kind: "poll", text: "?", options: ["only one"] } },
    ] });
    const h = mergeBatch(seeded(), parsed, { ...opts, mode: "refresh", anchor: A });
    const by = (t) => h.posts.find((p) => p.text === t);
    expect(by("me rn").media).toEqual({ kind: "gif", text: "cat falling off a table" });
    expect(h.posts.find((p) => p.media?.kind === "video").media).toEqual({ kind: "video", text: "crowd chanting", dur: "0:14" });
    expect(by("settle this").media.options).toEqual(["old", "new"]);
    expect(by("read this").media.kind).toBe("link");
    expect(by("bad poll").media).toBeUndefined();
    expect(normalizeHandset(h).posts.find((p) => p.text === "me rn").media.kind).toBe("gif");
    expect(phoneBatch({ mode: "refresh", handset: h, ...opts }).user).toContain("[gif: cat falling off a table]");
  });
});

describe("a famous persona", () => {
  it("a star's post gets quotes and buzz; a private person's gets neither", () => {
    const run = (fame) => {
      const h = addPost(setMe(seeded(), { fame, followers: fame >= 3 ? 5e6 : 100 }), { text: "new album friday" }, A);
      return owedSlots({ handset: h, messages, characters });
    };
    const star = run(3);
    expect(star.some((s) => s.kind === "buzz")).toBe(true);
    expect(star.some((s) => s.kind === "quote")).toBe(true);
    const nobody = run(0);
    expect(nobody.some((s) => s.kind === "buzz" || s.kind === "quote")).toBe(false);
    const req = phoneBatch({ mode: "respond", handset: addPost(setMe(seeded(), { fame: 3 }), { text: "new album friday" }, A), ...opts });
    expect(req.user).toMatch(/fan account, meme page, gossip or news account posts about Ana/);
  });
  it("a star liking a small account's post is screenshotted", () => {
    let h = setMe(mergeBatch(seeded(), { posts: [{ by: "tiny", text: "my band's first gig" }] }, { ...opts, mode: "refresh", anchor: A }), { fame: 3 });
    const post = h.posts[0];
    const hits = Array.from({ length: 20 }, (_, i) => owedSlots({ handset: h, messages, characters, actions: [{ kind: "like", post: post.id }], seed: i }).some((s) => s.kind === "buzz")).filter(Boolean).length;
    expect(hits).toBeGreaterThan(10);
  });
});

describe("story characters online", () => {
  it("a story character who never texted the persona answers like anyone else, not like a friend", () => {
    let h = mergeBatch(seeded(), { posts: [{ by: "mira_sol", text: "closing early" }] }, { ...opts, mode: "refresh", anchor: A });
    const post = h.posts[0];
    h = addPost(h, { kind: "reply", ref: post.id, text: "why??" }, A);
    const answered = Array.from({ length: 40 }, (_, i) => owedSlots({ handset: h, messages, characters, seed: i }).some((s) => s.by === "char:mira")).filter(Boolean).length;
    expect(answered).toBeLessThan(36);
    expect(phoneBatch({ mode: "refresh", handset: h, ...opts }).user).toContain("not connected to Ana online");
  });
});

describe("stories and voices", () => {
  it("stories come only from story characters, famous accounts and people the persona talked to", () => {
    let h = mergeBatch(seeded(), { accounts: [{ handle: "celeb", fame: 3 }], stories: [{ by: "celeb", text: "a" }, { by: "rando", text: "b" }, { by: "mira_sol", text: "c" }] }, { ...opts, mode: "refresh", anchor: A });
    expect(h.stories.map((x) => x.text).sort()).toEqual(["a", "c"]);
    h = addMessage(h, "npc:rando", "hi", A);
    expect(storyAuthors(h, characters).has("npc:rando")).toBe(true);
  });
  it("familiar side accounts come back, but nobody posts in every batch", () => {
    let h = seeded();
    h = mergeBatch(h, { posts: ["a", "b", "c", "d", "e", "f"].map((x) => ({ by: `acc_${x}`, text: `hi from ${x}` })) }, { ...opts, mode: "refresh", anchor: A });
    const counts = new Map();
    for (let s = 0; s < 60; s++) for (const v of pickVoices({ handset: h, characters, seed: s, count: 4 })) if (v.by) counts.set(v.by, (counts.get(v.by) || 0) + 1);
    expect(counts.size).toBeGreaterThan(3);
    const voices = pickVoices({ handset: h, characters, seed: 1, count: 4 });
    expect(new Set(voices.filter((v) => v.by).map((v) => v.by)).size).toBe(voices.filter((v) => v.by).length);
    expect(phoneBatch({ mode: "refresh", handset: h, ...opts }).system).toMatch(/Banned: vague mood posts/);
  });
});
