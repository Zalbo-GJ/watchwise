import { pickFurther } from "./mergeEntry";

const mk = (o) => ({
  mediaType: "tv",
  tmdbId: 1,
  title: "T",
  posterPath: null,
  status: "want",
  rating: null,
  watchedAt: null,
  progress: null,
  ...o,
});

describe("pickFurther", () => {
  it("returns local when there is no remote", () => {
    const local = mk({ status: "watching" });
    expect(pickFurther(undefined, local)).toBe(local);
  });

  it("keeps local progress and remote rating when local is further", () => {
    const remote = mk({ status: "watching", progress: { season: 1, episode: 3 }, rating: 4 });
    const local = mk({ status: "watching", progress: { season: 2, episode: 1 } });
    expect(pickFurther(remote, local)).toEqual({ ...local, rating: 4 });
  });

  it("keeps remote watchedAt when local's is null", () => {
    const d = new Date(2020, 1, 1);
    const remote = mk({ status: "watching", progress: { season: 1, episode: 1 }, watchedAt: d });
    const local = mk({ status: "watched" });
    expect(pickFurther(remote, local).watchedAt).toBe(d);
  });

  it("returns null when remote status is higher", () => {
    const remote = mk({ status: "watched" });
    const local = mk({ status: "watching", progress: { season: 9, episode: 9 } });
    expect(pickFurther(remote, local)).toBeNull();
  });

  it("returns null when remote progress is further", () => {
    const remote = mk({ status: "watching", progress: { season: 2, episode: 5 } });
    const local = mk({ status: "watching", progress: { season: 2, episode: 4 } });
    expect(pickFurther(remote, local)).toBeNull();
  });

  it("returns null on a full tie", () => {
    const remote = mk({ status: "watching", progress: { season: 2, episode: 4 } });
    expect(pickFurther(remote, { ...remote })).toBeNull();
  });

  it("returns local when remote is want and local is watching", () => {
    const remote = mk({ status: "want" });
    const local = mk({ status: "watching" });
    expect(pickFurther(remote, local)).toEqual(local);
  });

  it("keeps remote progress when local has none at equal status", () => {
    const remote = mk({ status: "watching", progress: { season: 1, episode: 2 } });
    const local = mk({ status: "watching", rating: 5 });
    // equal status, local progress null => remote is further; account copy stays
    expect(pickFurther(remote, local)).toBeNull();
  });
});

test("pickFurther unions rewatches when the guest copy wins", () => {
  const r = pickFurther(mk({ status: "watching", rewatches: ["b", "a"] }), mk({ status: "watched", rewatches: ["c", "a"] }));
  expect(r.rewatches).toEqual(["a", "b", "c"]);
});

test("pickFurther keeps guest rewatches when the account copy stays", () => {
  const remote = mk({ status: "watched", rewatches: ["a"] });
  expect(pickFurther(remote, mk({ status: "watched", rewatches: ["a", "b"] }))).toEqual({ ...remote, rewatches: ["a", "b"] });
  expect(pickFurther(remote, mk({ status: "watched", rewatches: ["a"] }))).toBeNull();
});
