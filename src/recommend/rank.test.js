import { titleKey } from "../api/tmdb";
import { mergeMoods } from "./moods";
import { rankCandidates, sessionBlockedGenres, passesThresholds } from "./rank";

let n = 0;
const mk = (o = {}) => ({
  mediaType: "movie",
  id: ++n + 1000,
  title: `T${n}`,
  year: "2020",
  posterPath: null,
  backdropPath: null,
  voteAverage: 7,
  voteCount: 1000,
  genreIds: [],
  overview: "",
  ...o,
});

const noMood = { boost: [], block: [], keywords: [] };
const run = (o) =>
  rankCandidates({
    seeds: [],
    recsBySeed: new Map(),
    discovered: [],
    exclude: new Set(),
    moodByType: { movie: noMood, tv: noMood },
    extraBlockedGenres: [],
    ...o,
  });

test("mergeMoods unions boosts and intersects blocks", () => {
  const m = mergeMoods(["laugh", "feelgood"], "movie");
  expect(m.boost).toEqual(expect.arrayContaining([35, 10751, 10749, 16]));
  expect([...m.block].sort((a, b) => a - b)).toEqual([27, 10752]);
});

test("mergeMoods handles zero moods and tv keywords", () => {
  expect(mergeMoods([], "movie")).toEqual({ boost: [], block: [], keywords: [] });
  expect(mergeMoods(["scary", "romance"], "tv").keywords).toEqual(["horror", "romance"]);
  expect(mergeMoods(["scary"], "movie").keywords).toEqual([]);
});

test("title in two seeds' recs outranks title in one", () => {
  const s1 = mk();
  const s2 = mk();
  const A = mk();
  const B = mk();
  const out = run({
    seeds: [
      { title: s1, weight: 1 },
      { title: s2, weight: 1 },
    ],
    recsBySeed: new Map([
      [titleKey(s1), [B, A]],
      [titleKey(s2), [A]],
    ]),
  });
  expect(out[0].id).toBe(A.id);
  expect(out[0].score - out[1].score).toBe(3);
});

test("reason is the heaviest seed", () => {
  const s1 = mk();
  const s2 = mk();
  const X = mk();
  const out = run({
    seeds: [
      { title: s1, weight: 0.6 },
      { title: s2, weight: 1.0 },
    ],
    recsBySeed: new Map([
      [titleKey(s1), [X]],
      [titleKey(s2), [X]],
    ]),
  });
  expect(out[0].reason).toEqual({ kind: "seed", seed: s2 });
});

test("drops seeds, excluded, blocked genre, low rating, low votes", () => {
  const seed = mk();
  const watched = mk();
  const blocked = mk({ genreIds: [27] });
  const lowRating = mk({ voteAverage: 6.2 });
  const lowVotes = mk({ voteCount: 199 });
  const recs = [seed, watched, blocked, lowRating, lowVotes];
  const base = {
    seeds: [{ title: seed, weight: 1 }],
    recsBySeed: new Map([[titleKey(seed), recs]]),
    exclude: new Set([titleKey(watched)]),
    moodByType: { movie: { boost: [], block: [27], keywords: [] }, tv: noMood },
  };
  expect(run(base)).toEqual([]);
  // one assertion per reason: each alone is dropped, a clean title survives
  const clean = mk();
  const withClean = run({
    ...base,
    recsBySeed: new Map([[titleKey(seed), [...recs, clean]]]),
  });
  expect(withClean.map((t) => t.id)).toEqual([clean.id]);
  expect(run({ ...base, moodByType: { movie: noMood, tv: noMood }, recsBySeed: new Map([[titleKey(seed), [blocked]]]), extraBlockedGenres: [27] })).toEqual([]);
});

test("each drop reason applies on its own", () => {
  const seed = mk();
  const one = (t, extra = {}) =>
    run({
      seeds: [{ title: seed, weight: 1 }],
      recsBySeed: new Map([[titleKey(seed), [t]]]),
      ...extra,
    });
  expect(one(seed)).toEqual([]);
  const w = mk();
  expect(one(w, { exclude: new Set([titleKey(w)]) })).toEqual([]);
  const b = mk({ genreIds: [27] });
  expect(one(b, { moodByType: { movie: { boost: [], block: [27], keywords: [] }, tv: noMood } })).toEqual([]);
  expect(one(mk({ voteAverage: 6.2 }))).toEqual([]);
  expect(one(mk({ voteCount: 199 }))).toEqual([]);
});

test("block list uses the candidate's own mediaType", () => {
  const seed = mk();
  const tvT = mk({ mediaType: "tv", genreIds: [27] });
  const out = run({
    seeds: [{ title: seed, weight: 1 }],
    recsBySeed: new Map([[titleKey(seed), [tvT]]]),
    moodByType: { movie: { boost: [], block: [27], keywords: [] }, tv: noMood },
  });
  expect(out).toHaveLength(1);
});

test("tv vote floor is 100, movie floor is 200", () => {
  expect(passesThresholds(mk({ mediaType: "tv", voteCount: 150 }))).toBe(true);
  expect(passesThresholds(mk({ mediaType: "movie", voteCount: 150 }))).toBe(false);
  expect(passesThresholds(mk({ voteAverage: 6.3, voteCount: 200 }))).toBe(true);
});

test("mood boost capped at 2 genres", () => {
  const t = mk({ genreIds: [1, 2, 3], voteAverage: 8 });
  const out = run({
    discovered: [t],
    moodByType: { movie: { boost: [1, 2, 3], block: [], keywords: [] }, tv: noMood },
  });
  expect(out[0].score).toBe(3 + 8 / 2);
});

test("discovered titles get mood reason", () => {
  const t = mk({ genreIds: [1] });
  const out = run({
    discovered: [t, t],
    moodByType: { movie: { boost: [1], block: [], keywords: [] }, tv: noMood },
  });
  expect(out).toHaveLength(1);
  expect(out[0].reason).toEqual({ kind: "mood" });
  expect(out[0].score).toBe(1.5 + 3.5);
});

test("ties sort by voteAverage then encounter order", () => {
  const a = mk({ voteAverage: 7 });
  const b = mk({ voteAverage: 7 });
  const out = run({ discovered: [a, b] });
  expect(out.map((t) => t.id)).toEqual([a.id, b.id]);
});

test("sessionBlockedGenres needs 3 rejections sharing a genre", () => {
  const h = () => mk({ genreIds: [27, 53] });
  expect(sessionBlockedGenres([h(), h()])).toEqual([]);
  expect(sessionBlockedGenres([h(), h(), mk({ genreIds: [27] })])).toEqual([27]);
});
