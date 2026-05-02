import { computeStats, minutesWatched } from "./compute";

const now = new Date("2026-11-19T12:00:00");
const movie = { mediaType: "movie", tmdbId: 1, status: "watched", rating: 5, watchedAt: new Date("2026-11-02") };
const show = {
  mediaType: "tv", tmdbId: 2, status: "watching", rating: null, watchedAt: null,
  progress: { season: 2, episode: 3 },
};
const old = { mediaType: "movie", tmdbId: 3, status: "watched", rating: 3, watchedAt: new Date("2025-02-01") };
const entries = new Map([movie, show, old].map((e) => [`${e.mediaType}_${e.tmdbId}`, e]));
const details = new Map([
  ["movie_1", { runtime: 120, vote_average: 8, genres: [{ name: "Drama" }] }],
  ["tv_2", {
    episode_run_time: [30],
    seasons: [{ season_number: 0, episode_count: 2 }, { season_number: 1, episode_count: 10 }, { season_number: 2, episode_count: 8 }],
    genres: [{ name: "Drama" }, { name: "Comedy" }],
  }],
  ["movie_3", { runtime: 90, vote_average: 7, genres: [{ name: "Action" }] }],
]);

test("minutesWatched counts series episodes up to your progress", () => {
  expect(minutesWatched(show, details.get("tv_2"))).toBe(13 * 30);
  expect(minutesWatched({ ...movie, status: "want" }, details.get("movie_1"))).toBe(0);
});

test("computeStats totals, months, genres and ratings", () => {
  const s = computeStats(entries, details, now);
  expect(s).toMatchObject({ films: 2, series: 0, watching: 1 });
  expect(s.hours).toBe(Math.round((120 + 390 + 90) / 60));
  expect(s.months).toHaveLength(12);
  expect(s.months[11]).toMatchObject({ label: "Nov", count: 1 });
  expect(s.genres[0]).toEqual({ name: "Drama", count: 2 });
  expect(s.ratings.find((r) => r.stars === 5).count).toBe(1);
  expect(s.yourAverage).toBe(4);
  expect(s.tmdbAverage).toBeCloseTo(3.75);
  expect(s.ratingGap).toBeCloseTo(0.25);
  expect(s.year).toMatchObject({ year: 2026, count: 1, hours: 2 });
  expect(s.year.favourite.tmdbId).toBe(1);
});

test("computeStats handles an empty shelf", () => {
  const s = computeStats(new Map(), new Map(), now);
  expect(s).toMatchObject({ films: 0, hours: 0, yourAverage: null, ratingGap: null });
});

test("minutesWatched counts rewatches", () => {
  const e = { ...movie, rewatches: ["2026-11-03T00:00:00.000Z", "2026-11-04T00:00:00.000Z"] };
  expect(minutesWatched(e, details.get("movie_1"))).toBe(360);
});

test("minutesWatched counts tv rewatches as one episode each", () => {
  const e = { ...show, status: "watching", rewatches: ["2026-11-03T00:00:00.000Z"] };
  expect(minutesWatched(e, details.get("tv_2"))).toBe(14 * 30);
});
