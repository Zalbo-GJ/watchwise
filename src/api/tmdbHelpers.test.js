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

test("pickTrailer falls back to any trailer, then teaser", () => {
  expect(
    pickTrailer({
      results: [
        { site: "YouTube", type: "Teaser", key: "t" },
        { site: "YouTube", type: "Trailer", official: false, key: "a" },
      ],
    })
  ).toBe("a");
  expect(
    pickTrailer({ results: [{ site: "YouTube", type: "Teaser", key: "t" }] })
  ).toBe("t");
});

test("pickProviders merges and dedupes for region", () => {
  const wp = {
    results: {
      US: {
        flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg", display_priority: 2 }],
        ads: [
          { provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg", display_priority: 2 },
          { provider_id: 73, provider_name: "Tubi", logo_path: "/t.jpg", display_priority: 1 },
        ],
      },
    },
  };
  const out = pickProviders(wp, "US");
  expect(out).toHaveLength(2);
  expect(out[0]).toEqual({ id: 73, name: "Tubi", logoPath: "/t.jpg" });
  expect(pickProviders(wp, "FR")).toEqual([]);
  expect(pickProviders(undefined, "US")).toEqual([]);
});

test("defaultRegion", () => {
  expect(defaultRegion("en-GB")).toBe("GB");
  expect(defaultRegion("fr")).toBe("US");
  expect(defaultRegion(undefined)).toBe("US");
});

test("pickRuntimeMinutes movie and tv", () => {
  expect(pickRuntimeMinutes({ runtime: 120 }, "movie")).toBe(120);
  expect(pickRuntimeMinutes({}, "movie")).toBeNull();
  expect(
    pickRuntimeMinutes(
      { number_of_episodes: 10, episode_run_time: [], last_episode_to_air: { runtime: 50 } },
      "tv"
    )
  ).toBe(500);
  expect(
    pickRuntimeMinutes({ number_of_episodes: 4, episode_run_time: [30] }, "tv")
  ).toBe(120);
  expect(pickRuntimeMinutes({}, "tv")).toBeNull();
});
