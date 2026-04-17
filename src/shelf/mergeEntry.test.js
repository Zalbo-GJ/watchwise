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
});
