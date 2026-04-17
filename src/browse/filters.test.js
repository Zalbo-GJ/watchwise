import { parseFilters, toParams, toDiscover, activeCount, isPlainPopular, DEFAULTS } from "./filters";

const parse = (s) => parseFilters(new URLSearchParams(s));

test("parses the URL and ignores junk", () => {
  expect(parse("")).toEqual(DEFAULTS);
  expect(parse("sort=top&genres=28,x,12&rating=7&from=1990&to=19999&runtime=long&lang=ko&services=1&hide=watched&page=3")).toEqual({
    sort: "top", genres: [28, 12], rating: 7, from: "1990", to: "", runtime: "long", lang: "ko",
    services: true, hideWatched: true, page: 3,
  });
  expect(parse("sort=nope&rating=9&lang=xx&page=-2")).toMatchObject({ sort: "popular", rating: 0, lang: "", page: 1 });
});

test("toParams round-trips and leaves defaults out", () => {
  const s = "sort=new&genres=18&rating=6&from=2000&to=2010&runtime=short&lang=fr&services=1&hide=watched&page=2";
  expect(toParams(parse(s)).toString()).toBe(s);
  expect(toParams(DEFAULTS).toString()).toBe("");
});

test("counts active filters", () => {
  expect(activeCount(parse("sort=top&page=4"))).toBe(0);
  expect(activeCount(parse("genres=1,2&from=2000&to=2010&services=1"))).toBe(3);
  expect(isPlainPopular(parse("page=2&hide=watched"))).toBe(true);
  expect(isPlainPopular(parse("genres=18"))).toBe(false);
});

test("builds a movie discover query", () => {
  const q = toDiscover("movie", parse("sort=top&genres=28,12&rating=7&from=1990&to=1999&runtime=mid&lang=en&services=1&page=2"), {
    providers: [8, 9], region: "GB", today: new Date("2026-11-20"),
  });
  expect(q).toEqual({
    page: 2, include_adult: false, sort_by: "vote_average.desc", "vote_count.gte": 500,
    with_genres: "28,12", "vote_average.gte": 7,
    "primary_release_date.gte": "1990-01-01", "primary_release_date.lte": "1999-12-31",
    "with_runtime.gte": 90, "with_runtime.lte": 120, with_original_language: "en",
    with_watch_providers: "8|9", watch_region: "GB", with_watch_monetization_types: "flatrate",
  });
});

test("newest series stop at today and skip services when none are chosen", () => {
  const q = toDiscover("tv", parse("sort=new&runtime=short&services=1"), { providers: [], today: new Date("2026-11-20") });
  expect(q).toMatchObject({ sort_by: "first_air_date.desc", "first_air_date.lte": "2026-11-20", "with_runtime.lte": 29 });
  expect(q.with_watch_providers).toBeUndefined();
  expect(q["with_runtime.gte"]).toBeUndefined();
});
