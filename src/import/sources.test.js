import { readExport, mergeCandidates, detectSource } from "./sources";

const IMDB =
  "Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n" +
  "tt0133093,9,2024-05-01,The Matrix,The Matrix,,Movie,8.7,136,1999,Action,1,1999-03-31,Wachowski\n" +
  "tt0903747,10,2023-01-02,Breaking Bad,Breaking Bad,,TV Series,9.5,49,2008,Drama,1,2008-01-20,\n" +
  "tt0959621,8,2023-01-02,Pilot,Pilot,,TV Episode,9,58,2008,Drama,1,2008-01-20,\n";

const IMDB_WATCHLIST =
  "Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year\n" +
  "1,tt1375666,2024-01-01,2024-01-01,,Inception,Inception,,Movie,8.8,148,2010\n";

const LB_RATINGS = "Date,Name,Year,Letterboxd URI,Rating\n2024-02-03,Parasite,2019,https://boxd.it/a,4.5\n";
const LB_DIARY =
  "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-02-03,Parasite,2019,https://boxd.it/a,4.5,,,2024-02-01\n";
const LB_WATCHLIST = "Date,Name,Year,Letterboxd URI\n2024-03-01,Past Lives,2023,https://boxd.it/b\n";

test("detects the export by its columns", () => {
  expect(detectSource(["Const", "Title"])).toBe("imdb");
  expect(detectSource(["Date", "Name", "Year", "Letterboxd URI"])).toBe("letterboxd");
  expect(detectSource(["Username", "Email"])).toBeNull();
});

test("IMDb ratings: halves the 10-point scale and skips episodes", () => {
  const r = readExport("ratings.csv", IMDB);
  expect(r.source).toBe("imdb");
  expect(r.skipped).toBe(1);
  expect(r.candidates.map((c) => [c.imdbId, c.mediaType, c.status, c.rating])).toEqual([
    ["tt0133093", "movie", "watched", 5],
    ["tt0903747", "tv", "watched", 5],
  ]);
  expect(r.candidates[0].watchedAt.getFullYear()).toBe(2024);
});

test("IMDb watchlist rows become Want", () => {
  const [c] = readExport("watchlist.csv", IMDB_WATCHLIST).candidates;
  expect(c).toMatchObject({ status: "want", rating: null, name: "Inception" });
});

test("Letterboxd: watchlist by file name, ratings rounded to whole stars", () => {
  expect(readExport("watchlist.csv", LB_WATCHLIST).candidates[0]).toMatchObject({ status: "want", name: "Past Lives" });
  expect(readExport("ratings.csv", LB_RATINGS).candidates[0]).toMatchObject({ status: "watched", rating: 5 });
});

test("unknown files are reported, not read", () => {
  expect(readExport("profile.csv", "Username,Email\nzz,z@z\n")).toMatchObject({ source: null, candidates: [] });
});

test("mergeCandidates combines the same film from several files", () => {
  const all = [
    ...readExport("ratings.csv", LB_RATINGS).candidates,
    ...readExport("diary.csv", LB_DIARY).candidates,
    ...readExport("watchlist.csv", LB_WATCHLIST).candidates,
  ];
  const merged = mergeCandidates(all);
  expect(merged).toHaveLength(2);
  const parasite = merged.find((c) => c.name === "Parasite");
  expect(parasite).toMatchObject({ status: "watched", rating: 5 });
  expect(parasite.watchedAt.toISOString().slice(0, 10)).toBe("2024-02-03");
});

const NETFLIX =
  "Title,Date\n" +
  '"Dark: Season 1: Secrets","01/02/20"\n' +
  '"Dark: Season 1: Lies","01/03/20"\n' +
  '"Dark: Season 1: Past and Present","01/04/20"\n' +
  '"Dark: Season 2: Secrets","06/05/20"\n' +
  '"Star Wars: Andor","03/04/22"\n' +
  '"The Queen\'s Gambit: Limited Series: Openings","10/25/20"\n' +
  '"Inception","11/30/21"\n';

test("netflix episode rows collapse per show", () => {
  const r = readExport("NetflixViewingHistory.csv", NETFLIX);
  expect(r.source).toBe("netflix");
  const dark = r.candidates.find((c) => c.name === "Dark");
  expect(dark).toMatchObject({ mediaType: "tv", status: "watched", progress: { season: 2, episode: 1 } });
  expect(r.candidates.filter((c) => c.name === "Dark")).toHaveLength(1);
});

test("colon without season stays a title", () => {
  const c = readExport("n.csv", NETFLIX).candidates.find((x) => x.name === "Star Wars: Andor");
  expect(c).toMatchObject({ mediaType: "movie", status: "watched" });
});

test("limited series is season 1", () => {
  const c = readExport("n.csv", NETFLIX).candidates.find((x) => x.name === "The Queen's Gambit");
  expect(c).toMatchObject({ mediaType: "tv", progress: { season: 1, episode: 1 } });
});

test("netflix movie row", () => {
  const c = readExport("n.csv", NETFLIX).candidates.find((x) => x.name === "Inception");
  expect(c.mediaType).toBe("movie");
  expect(c.watchedAt.getFullYear()).toBe(2021);
  expect(c.watchedAt.getMonth()).toBe(10);
});

test("netflix dates: day-first when a part exceeds 12 in the first slot", () => {
  const r = readExport("n.csv", 'Title,Date\n"A","25/10/2020"\n"B","01/02/2020"\n');
  const b = r.candidates.find((c) => c.name === "B");
  expect([b.watchedAt.getMonth(), b.watchedAt.getDate()]).toEqual([1, 1]);
  expect(r.candidates.find((c) => c.name === "A").watchedAt.getMonth()).toBe(9);
});

test("netflix dates: month-first when the second part exceeds 12, and when ambiguous", () => {
  const r = readExport("n.csv", 'Title,Date\n"A","10/25/20"\n"B","01/02/20"\n');
  expect(r.candidates.find((c) => c.name === "A").watchedAt.getDate()).toBe(25);
  const b = r.candidates.find((c) => c.name === "B");
  expect([b.watchedAt.getMonth(), b.watchedAt.getDate()]).toEqual([0, 2]);
  const amb = readExport("n.csv", 'Title,Date\n"B","01/02/20"\n').candidates[0];
  expect([amb.watchedAt.getMonth(), amb.watchedAt.getDate()]).toEqual([0, 2]);
});

const j = (o) => JSON.stringify(o);

test("trakt watched-movies uses ids.tmdb", () => {
  const r = readExport("watched-movies.json", j([{ last_watched_at: "2024-01-05T10:00:00.000Z", movie: { title: "Alien", year: 1979, ids: { tmdb: 348, imdb: "tt0078748" } } }]));
  expect(r.source).toBe("trakt");
  expect(r.candidates[0]).toMatchObject({ tmdbId: 348, mediaType: "movie", status: "watched", name: "Alien" });
});

test("trakt shows progress from highest episode", () => {
  const r = readExport("watched-shows.json", j([{ show: { title: "Dark", year: 2017, ids: { tmdb: 70523 } }, seasons: [{ number: 1, episodes: [{ number: 1 }, { number: 10 }] }, { number: 2, episodes: [{ number: 3 }, { number: 5 }] }] }]));
  expect(r.candidates[0]).toMatchObject({ tmdbId: 70523, mediaType: "tv", progress: { season: 2, episode: 5 } });
});

test("trakt rating 7 → 4 stars", () => {
  const r = readExport("ratings-movies.json", j([{ rating: 7, rated_at: "2024-01-05T10:00:00.000Z", movie: { title: "Alien", year: 1979, ids: { tmdb: 348 } } }]));
  expect(r.candidates[0]).toMatchObject({ rating: 4, status: "watched" });
});

test("trakt watchlist → want", () => {
  const r = readExport("watchlist-shows.json", j([{ show: { title: "Dark", year: 2017, ids: { tmdb: 70523 } } }]));
  expect(r.candidates[0]).toMatchObject({ status: "want", mediaType: "tv", rating: null });
});

test("detects netflix by exact headers", () => {
  expect(detectSource(["Title", "Date"])).toBe("netflix");
  expect(detectSource(["Title", "Date", "X"])).toBeNull();
});
