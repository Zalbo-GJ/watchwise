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
