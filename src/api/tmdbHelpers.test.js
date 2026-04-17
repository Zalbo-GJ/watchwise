import {
  pickTrailer,
  pickProviders,
  pickRuntimeMinutes,
  defaultRegion,
} from "./tmdbHelpers";

test("pickTrailer prefers official trailer", () => {
  const videos = {
    results: [
      { site: "YouTube", type: "Teaser", key: "t" },
      { site: "YouTube", type: "Trailer", official: true, key: "o" },
    ],
  };
  expect(pickTrailer(videos)).toBe("o");
  expect(pickTrailer({ results: [] })).toBeNull();
  expect(pickTrailer(undefined)).toBeNull();
});
