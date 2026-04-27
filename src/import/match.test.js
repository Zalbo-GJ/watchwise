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

test("trakt tmdb candidates skip search; tv progress decides watching/finished", async () => {
  const find = jest.spyOn(tmdb, "findByImdb");
  const sm = jest.spyOn(tmdb, "searchMovie");
  const st = jest.spyOn(tmdb, "searchTv");
  const gd = jest.spyOn(tmdb, "getDetails").mockResolvedValue({
    status: "Ended",
    last_episode_to_air: { season_number: 2, episode_number: 5 },
  });
  const cands = [
    { source: "trakt", id: "m1", tmdbId: 348, name: "Alien", mediaType: "movie", status: "watched", rating: 4 },
    { source: "trakt", id: "s1", tmdbId: 70, name: "Dark", mediaType: "tv", status: "watched", progress: { season: 2, episode: 5 } },
    { source: "trakt", id: "s2", tmdbId: 71, name: "Other", mediaType: "tv", status: "watched", progress: { season: 1, episode: 2 } },
  ];
  const out = await matchAll(cands);
  expect(find).not.toHaveBeenCalled();
  expect(sm).not.toHaveBeenCalled();
  expect(st).not.toHaveBeenCalled();
  expect(out.matched).toHaveLength(3);
  const entries = await Promise.all(out.matched.map(toEntry));
  expect(entries[0]).toMatchObject({ tmdbId: 348, title: "Alien", progress: null });
  expect(gd).toHaveBeenCalledWith("movie", 348);
  expect(entries[1]).toMatchObject({ status: "watched", progress: { season: 2, episode: 5 } });
  gd.mockResolvedValueOnce({ status: "Returning Series", last_episode_to_air: { season_number: 3, episode_number: 1 } });
  const [e2] = await Promise.all([toEntry(out.matched[2])]);
  expect(e2).toMatchObject({ status: "watching", progress: { season: 1, episode: 2 } });
  expect(gd).toHaveBeenCalledTimes(4);
  jest.restoreAllMocks();
});

test("netflix tv searches by name", async () => {
  jest.spyOn(tmdb, "searchTv").mockResolvedValue([t(70, "Dark", "2017", "tv")]);
  const out = await matchAll([{ source: "netflix", id: "tv:Dark", name: "Dark", year: "", mediaType: "tv", status: "watched" }]);
  expect(out.matched[0].title.id).toBe(70);
  jest.restoreAllMocks();
});

test("toEntry fills poster and year from details; failed TV details means watching", async () => {
  const gd = jest.spyOn(tmdb, "getDetails");
  gd.mockResolvedValueOnce({ poster_path: "/p.jpg", release_date: "1979-05-25" });
  const m = await toEntry({ title: { mediaType: "movie", id: 1, title: "Alien", posterPath: null }, candidate: { status: "watched" } });
  expect(m).toMatchObject({ posterPath: "/p.jpg", year: "1979" });
  gd.mockRejectedValueOnce(new Error("x"));
  const tv = await toEntry({
    title: { mediaType: "tv", id: 2, title: "Dark", posterPath: "/d.jpg" },
    candidate: { status: "watched", progress: { season: 1, episode: 1 } },
  });
  expect(tv.status).toBe("watching");
  jest.restoreAllMocks();
});

test("toEntries limits concurrent detail fetches", async () => {
  let live = 0;
  let peak = 0;
  jest.spyOn(tmdb, "getDetails").mockImplementation(async () => {
    live += 1;
    peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, 5));
    live -= 1;
    return { poster_path: "/x" };
  });
  const ms = Array.from({ length: 12 }, (_, i) => ({ title: { mediaType: "movie", id: i, title: "t", posterPath: null }, candidate: { status: "watched" } }));
  const out = await toEntries(ms);
  expect(out).toHaveLength(12);
  expect(peak).toBeLessThanOrEqual(4);
  jest.restoreAllMocks();
});
