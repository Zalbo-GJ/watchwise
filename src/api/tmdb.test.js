import {
  normalizeTitle,
  titleKey,
  tmdbGet,
  TmdbError,
  searchMulti,
  getTrending,
} from "./tmdb";

const okResponse = (body) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  sessionStorage.clear();
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.useRealTimers();
});

test("normalizeTitle handles tv names and missing dates", () => {
  const t = normalizeTitle(
    { id: 1, name: "Dark", first_air_date: undefined, poster_path: null, genre_ids: [18] },
    "tv"
  );
  expect(t).toMatchObject({
    id: 1,
    title: "Dark",
    year: "",
    posterPath: null,
    mediaType: "tv",
    genreIds: [18],
  });
  expect(titleKey(t)).toBe("tv_1");
});
