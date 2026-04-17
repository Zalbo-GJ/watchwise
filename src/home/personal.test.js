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

test("freshOnly drops shelf and dismissed titles", () => {
  const entries = new Map([entry(1, 5, "2026-01-01")]);
  const dismissed = new Set(["movie_2"]);
  const titles = [1, 2, 3].map((id) => ({ mediaType: "movie", id }));
  expect(freshOnly(titles, entries, dismissed).map((t) => t.id)).toEqual([3]);
});

test("newOnServices returns nothing without services", async () => {
  expect(await newOnServices({ providers: [], region: "US" })).toEqual([]);
});

test("newOnServices interleaves films and series on your services", async () => {
  const spy = jest.spyOn(tmdb, "discover").mockImplementation(async (type) =>
    [1, 2].map((id) => ({ mediaType: type, id })),
  );
  const out = await newOnServices({ providers: [8, 337], region: "US" });
  expect(out.map((t) => `${t.mediaType}${t.id}`)).toEqual(["movie1", "tv1", "movie2", "tv2"]);
  expect(spy.mock.calls[0][1]).toMatchObject({ with_watch_providers: "8|337", watch_region: "US" });
  spy.mockRestore();
});
