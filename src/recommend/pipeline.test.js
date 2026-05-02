import { titleKey, TmdbError } from "../api/tmdb";
import * as api from "../api/tmdb";
import { buildPool, takePicks } from "./pipeline";

jest.mock("../api/tmdb", () => ({
  ...jest.requireActual("../api/tmdb"),
  getRecommendations: jest.fn(),
  getSimilar: jest.fn(),
  discover: jest.fn(),
  getDetails: jest.fn(),
  searchKeywordId: jest.fn(),
}));

let n = 0;
const mk = (o = {}) => ({
  mediaType: "movie",
  id: ++n + 1000,
  title: `T${n}`,
  year: "2020",
  posterPath: null,
  backdropPath: null,
  voteAverage: 7,
  voteCount: 1000,
  genreIds: [],
  overview: "",
  ...o,
});
const many = (k, o) => Array.from({ length: k }, () => mk(o));
const seedA = mk({ title: "SeedA" });
const seedB = mk({ title: "SeedB" });
const base = { moodIds: [], type: "movie", exclude: new Set() };

beforeEach(() => {
  jest.resetAllMocks();
  api.getRecommendations.mockResolvedValue([]);
  api.getSimilar.mockResolvedValue([]);
  api.discover.mockResolvedValue([]);
  api.searchKeywordId.mockResolvedValue(null);
});

describe("buildPool", () => {
  it("merges recs from two seeds and labels reason", async () => {
    const shared = mk();
    const onlyA = mk();
    api.getRecommendations.mockImplementation(async (t, id, page) => {
      if (page === 2) return [];
      return id === seedA.id ? [shared, onlyA, ...many(4)] : [shared, ...many(4)];
    });
    const pool = await buildPool({
      ...base,
      seeds: [
        { title: seedA, weight: 1 },
        { title: seedB, weight: 2 },
      ],
    });
    expect(pool[0].id).toBe(shared.id);
    expect(pool[0].reason).toEqual({ kind: "seed", seed: seedB });
    const a = pool.find((p) => p.id === onlyA.id);
    expect(a.reason).toEqual({ kind: "seed", seed: seedA });
  });

  it("falls back to similar when recs are thin", async () => {
    const thinSeed = seedA;
    const richSeed = seedB;
    api.getRecommendations.mockImplementation(async (t, id, page) =>
      page === 1 ? (id === thinSeed.id ? many(2) : many(6)) : []
    );
    api.getSimilar.mockResolvedValue(many(3));
    await buildPool({
      ...base,
      seeds: [
        { title: thinSeed, weight: 1 },
        { title: richSeed, weight: 1 },
      ],
    });
    expect(api.getSimilar).toHaveBeenCalledTimes(1);
    expect(api.getSimilar).toHaveBeenCalledWith("movie", thinSeed.id, 1);
  });

  it("tops up with discover when pool < 15", async () => {
    api.getRecommendations.mockImplementation(async (t, id, page) =>
      page === 1 ? many(6) : []
    );
    const extra = mk();
    api.discover.mockResolvedValue([extra]);
    const pool = await buildPool({
      ...base,
      moodIds: ["feelgood"],
      seeds: [{ title: seedA, weight: 1 }],
    });
    expect(api.discover).toHaveBeenCalledTimes(1);
    expect(api.discover).toHaveBeenCalledWith("movie", {
      with_genres: "35|10751|10749|16",
      without_genres: "27,10752,53",
      "vote_count.gte": 200,
      "vote_average.gte": 6.3,
      sort_by: "popularity.desc",
    });
    expect(pool.some((p) => p.id === extra.id)).toBe(true);
    expect(pool.find((p) => p.id === extra.id).reason).toEqual({ kind: "mood" });
  });

  it("does not top up when the pool is large enough", async () => {
    api.getRecommendations.mockImplementation(async (t, id, page) =>
      page === 1 ? many(20) : []
    );
    await buildPool({ ...base, seeds: [{ title: seedA, weight: 1 }] });
    expect(api.discover).not.toHaveBeenCalled();
  });

  it("resolves mood keywords into with_keywords for tv", async () => {
    api.searchKeywordId.mockResolvedValue(42);
    await buildPool({ ...base, type: "tv", moodIds: ["scary"], seeds: [] });
    expect(api.searchKeywordId).toHaveBeenCalledWith("horror");
    expect(api.discover.mock.calls[0][1].with_keywords).toBe("42");
  });

  it("skips seeds of an excluded type and dedupes seeds", async () => {
    const tvSeed = mk({ mediaType: "tv" });
    api.getRecommendations.mockResolvedValue(many(6));
    await buildPool({
      ...base,
      seeds: [
        { title: seedA, weight: 1 },
        { title: seedA, weight: 1 },
        { title: tvSeed, weight: 1 },
      ],
    });
    expect(api.getRecommendations).toHaveBeenCalledTimes(2); // pages 1+2, one seed
  });

  it("one seed failing still returns a pool", async () => {
    api.getRecommendations.mockImplementation(async (t, id, page) => {
      if (id === seedA.id) throw new TmdbError("boom", 500);
      return page === 1 ? many(6) : [];
    });
    const pool = await buildPool({
      ...base,
      seeds: [
        { title: seedA, weight: 1 },
        { title: seedB, weight: 1 },
      ],
    });
    expect(pool.length).toBe(6);
  });

  it("rejects only when every seed and discover fail", async () => {
    const err = new TmdbError("down", 500);
    api.getRecommendations.mockRejectedValue(err);
    api.discover.mockRejectedValue(err);
    await expect(
      buildPool({ ...base, seeds: [{ title: seedA, weight: 1 }] })
    ).rejects.toBe(err);
    api.discover.mockResolvedValue(many(3));
    await expect(
      buildPool({ ...base, seeds: [{ title: seedA, weight: 1 }] })
    ).resolves.toHaveLength(3);
  });
});

describe("takePicks", () => {
  const details = (runtime, providerIds = [], extra = {}) => ({
    runtime,
    "watch/providers": {
      results: {
        US: {
          flatrate: providerIds.map((id) => ({
            provider_id: id,
            provider_name: `P${id}`,
            logo_path: null,
          })),
        },
      },
    },
    videos: { results: [{ site: "YouTube", key: "abc", type: "Trailer", official: true }] },
    ...extra,
  });
  const opts = { time: "any", providers: [], region: "US", skip: new Set() };

  it("time 'short' drops long and unknown runtimes", async () => {
    const [short, long, unknown] = many(3);
    const byId = { [short.id]: 100, [long.id]: 150, [unknown.id]: 0 };
    api.getDetails.mockImplementation(async (t, id) => details(byId[id]));
    const { picks, used } = await takePicks([short, long, unknown], { ...opts, time: "short" });
    expect(picks.map((p) => p.id)).toEqual([short.id]);
    expect(picks[0]).toMatchObject({ runtime: 100, trailerKey: "abc" });
    expect(used.size).toBe(3);
  });

  it("applies the tv short limit to total minutes", async () => {
    const tv = mk({ mediaType: "tv" });
    api.getDetails.mockResolvedValue({
      episode_run_time: [30],
      number_of_episodes: 20,
      videos: { results: [] },
    });
    const { picks } = await takePicks([tv], { ...opts, time: "short" });
    expect(picks).toHaveLength(1);
    expect(picks[0].runtime).toBe(600);
  });

  it("providers filter keeps only matching region providers", async () => {
    const [yes, no, none] = many(3);
    const byId = { [yes.id]: [8], [no.id]: [9], [none.id]: [] };
    api.getDetails.mockImplementation(async (t, id) => details(90, byId[id]));
    const { picks } = await takePicks([yes, no, none], { ...opts, providers: [8] });
    expect(picks.map((p) => p.id)).toEqual([yes.id]);
    expect(picks[0].providers).toEqual([{ id: 8, name: "P8", logoPath: null }]);
  });

  it("returns [] without looping when every candidate fails filters", async () => {
    const pool = many(12);
    api.getDetails.mockResolvedValue(details(200));
    const { picks, used } = await takePicks(pool, { ...opts, time: "short" });
    expect(picks).toEqual([]);
    expect(api.getDetails.mock.calls.length).toBeLessThanOrEqual(pool.length);
    expect(used.size).toBe(12);
  });

  it("skip excludes already-shown picks", async () => {
    const pool = many(4);
    api.getDetails.mockResolvedValue(details(90));
    const skip = new Set([titleKey(pool[0]), titleKey(pool[1])]);
    const { picks } = await takePicks(pool, { ...opts, skip });
    expect(picks.map((p) => p.id)).toEqual([pool[2].id, pool[3].id]);
    expect(api.getDetails).toHaveBeenCalledTimes(2);
  });

  it("skips a candidate whose details fail and keeps pool order", async () => {
    const pool = many(3);
    api.getDetails.mockImplementation(async (t, id) => {
      if (id === pool[1].id) throw new TmdbError("x", 500);
      return details(90);
    });
    const { picks, used } = await takePicks(pool, opts);
    expect(picks.map((p) => p.id)).toEqual([pool[0].id, pool[2].id]);
    expect(used.size).toBe(3);
  });

  it("stops at count and leaves surplus enriched titles unused", async () => {
    const pool = many(8);
    api.getDetails.mockResolvedValue(details(90));
    const { picks, used } = await takePicks(pool, { ...opts, count: 3 });
    expect(picks).toHaveLength(3);
    expect(used.size).toBe(3);
    expect(api.getDetails).toHaveBeenCalledTimes(5);
  });
});
