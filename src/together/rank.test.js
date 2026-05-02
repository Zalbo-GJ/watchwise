import { seedsFrom, rankTogether, parseFriend } from "./rank";

const t = (id, extra = {}) => ({ mediaType: "movie", id, title: `T${id}`, voteAverage: 7.5, voteCount: 5000, genreIds: [], ...extra });
const w = (id, rating, watchedAt = "2026-01-01") => ({ mediaType: "movie", tmdbId: id, title: `S${id}`, status: "watched", rating, watchedAt });

test("seedsFrom prefers 4-5 star titles and tops up with recent watches", () => {
  const seeds = seedsFrom([w(1, 4), w(2, 5), w(3, 2), w(4, null, "2026-05-01"), { ...w(5, 5), status: "want" }], 3);
  expect(seeds.map((s) => [s.tmdbId, s.weight])).toEqual([[2, 1], [1, 0.6], [4, 0.4]]);
});

test("rankTogether puts titles from both shelves first and drops watched ones", () => {
  const mine = [{ key: "movie_1", weight: 1 }];
  const theirs = [{ key: "movie_2", weight: 1 }];
  const recsBySeed = new Map([
    ["movie_1", [t(10), t(11, { voteAverage: 9 }), t(12), t(2)]],
    ["movie_2", [t(10), t(12), t(13, { voteAverage: 4 })]],
  ]);
  const out = rankTogether({ mine, theirs, recsBySeed, exclude: new Set(["movie_12"]) });
  expect(out.map((r) => r.title.id)).toEqual([10, 11]);
  expect(out[0]).toMatchObject({ both: true, youSeed: mine[0], themSeed: theirs[0] });
  expect(out[1].both).toBe(false);
});

test("rankTogether filters by type", () => {
  const recsBySeed = new Map([["movie_1", [t(10), t(11, { mediaType: "tv" })]]]);
  const out = rankTogether({ mine: [{ key: "movie_1", weight: 1 }], theirs: [], recsBySeed, exclude: new Set(), type: "tv" });
  expect(out.map((r) => r.title.id)).toEqual([11]);
});

test("parseFriend reads links and ids", () => {
  expect(parseFriend("http://localhost:3010/#/u/AbC123xyz")).toBe("AbC123xyz");
  expect(parseFriend("  AbC123xyz ")).toBe("AbC123xyz");
  expect(parseFriend("not a link!")).toBeNull();
});
