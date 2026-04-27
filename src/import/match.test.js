import { matchAll, pickLetterboxdMatch, toEntry, toEntries } from "./match";
import * as tmdb from "../api/tmdb";

const t = (id, title, year, mediaType = "movie") => ({ id, title, year, mediaType, posterPath: null });

test("pickLetterboxdMatch prefers an exact name within a year", () => {
  const c = { name: "Amélie", year: "2001" };
  const results = [t(1, "Amelie from Montmartre", "2001"), t(2, "Amélie", "2001"), t(3, "Amélie", "1990")];
  expect(pickLetterboxdMatch(c, results).id).toBe(2);
});

test("pickLetterboxdMatch rejects results from the wrong year", () => {
  expect(pickLetterboxdMatch({ name: "Dune", year: "2021" }, [t(1, "Dune", "1984")])).toBeNull();
});

test("matchAll matches IMDb ids and Letterboxd names, merges duplicates", async () => {
  jest.spyOn(tmdb, "findByImdb").mockImplementation(async (id) => (id === "tt1" ? t(10, "Alien", "1979") : null));
  jest.spyOn(tmdb, "searchMovie").mockImplementation(async (q) => (q === "Alien" ? [t(10, "Alien", "1979")] : []));
  const progress = [];
  const out = await matchAll(
    [
      { source: "imdb", imdbId: "tt1", id: "tt1", mediaType: "movie", status: "want", rating: null },
      { source: "letterboxd", id: "a", name: "Alien", year: "1979", status: "watched", rating: 4, watchedAt: null },
      { source: "imdb", imdbId: "tt2", id: "tt2", mediaType: "movie", status: "want", name: "Gone" },
    ],
    (d, n) => progress.push(`${d}/${n}`),
  );
  expect(out.matched).toHaveLength(1);
  expect(out.matched[0].candidate.status).toBe("watched");
  expect(out.unmatched.map((c) => c.id)).toEqual(["tt2"]);
  expect(progress).toContain("3/3");
  jest.spyOn(tmdb, "getDetails").mockResolvedValue({ poster_path: "/a.jpg" });
  expect(await toEntry(out.matched[0])).toMatchObject({ mediaType: "movie", tmdbId: 10, status: "watched", rating: 4, posterPath: "/a.jpg" });
  jest.restoreAllMocks();
});
