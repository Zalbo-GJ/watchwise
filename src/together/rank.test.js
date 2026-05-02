import { seedsFrom, rankTogether, parseFriend } from "./rank";

const t = (id, extra = {}) => ({ mediaType: "movie", id, title: `T${id}`, voteAverage: 7.5, voteCount: 5000, genreIds: [], ...extra });
const w = (id, rating, watchedAt = "2026-01-01") => ({ mediaType: "movie", tmdbId: id, title: `S${id}`, status: "watched", rating, watchedAt });

test("seedsFrom prefers 4-5 star titles and tops up with recent watches", () => {
  const seeds = seedsFrom([w(1, 4), w(2, 5), w(3, 2), w(4, null, "2026-05-01"), { ...w(5, 5), status: "want" }], 3);
  expect(seeds.map((s) => [s.tmdbId, s.weight])).toEqual([[2, 1], [1, 0.6], [4, 0.4]]);
});
