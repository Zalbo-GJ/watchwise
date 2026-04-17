import { topRatedSeeds, freshOnly, newOnServices } from "./personal";
import * as tmdb from "../api/tmdb";

const entry = (id, rating, watchedAt) => [
  `movie_${id}`,
  { mediaType: "movie", tmdbId: id, title: `T${id}`, rating, watchedAt: new Date(watchedAt) },
];

test("topRatedSeeds keeps 4-5 star titles, best and newest first", () => {
  const entries = new Map([
    entry(1, 4, "2026-01-01"),
    entry(2, 5, "2025-01-01"),
    entry(3, 3, "2026-06-01"),
    entry(4, 5, "2026-03-01"),
  ]);
  expect(topRatedSeeds(entries).map((e) => e.tmdbId)).toEqual([4, 2]);
});
