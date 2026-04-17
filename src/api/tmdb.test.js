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

test("tmdbGet caches identical requests", async () => {
  global.fetch.mockResolvedValue(okResponse({ a: 1 }));
  const first = await tmdbGet("/movie/popular", { page: 1, b: 2 });
  const second = await tmdbGet("/movie/popular", { b: 2, page: 1 });
  expect(first).toEqual({ a: 1 });
  expect(second).toEqual({ a: 1 });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test("tmdbGet retries once on 429", async () => {
  jest.useFakeTimers();
  global.fetch
    .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
    .mockResolvedValueOnce(okResponse({ done: true }));
  const promise = tmdbGet("/trending/all/day");
  for (let i = 0; i < 10; i++) await Promise.resolve();
  jest.advanceTimersByTime(1000);
  await expect(promise).resolves.toEqual({ done: true });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test("tmdbGet throws TmdbError on 500", async () => {
  global.fetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
  const promise = tmdbGet("/movie/popular");
  await expect(promise).rejects.toMatchObject({ status: 500 });
  await expect(promise).rejects.toBeInstanceOf(TmdbError);
});

test("searchMulti drops people", async () => {
  global.fetch.mockResolvedValue(
    okResponse({ results: [{ media_type: "person" }, { media_type: "movie", id: 2, title: "X" }] })
  );
  const res = await searchMulti("x");
  expect(res).toHaveLength(1);
  expect(res[0]).toMatchObject({ id: 2, title: "X", mediaType: "movie" });
});

test("getTrending keeps only movie and tv results", async () => {
  global.fetch.mockResolvedValueOnce(
    okResponse({
      results: [
        { id: 1, media_type: "movie", title: "A" },
        { id: 2, media_type: "person", name: "P" },
        { id: 3, media_type: "tv", name: "B" },
      ],
    })
  );
  const out = await getTrending();
  expect(out.map((t) => t.id)).toEqual([1, 3]);
});
