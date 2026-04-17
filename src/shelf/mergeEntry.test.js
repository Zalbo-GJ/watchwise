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
});
