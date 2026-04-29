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
