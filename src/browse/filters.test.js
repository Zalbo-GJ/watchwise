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
