import { applyDetection, confirmMatch, fixEpisode, undoItem } from "./apply";
import { matchDetection, mappingKey } from "./match";
import { readInbox, addItem, _reset } from "./inboxStore";
import { getDetails, findByImdb } from "../api/tmdb";

jest.mock("./match", () => ({
  matchDetection: jest.fn(),
  mappingKey: jest.fn((d) => `${d.site}|${d.kind}|${d.show}`),
}));
jest.mock("../api/tmdb", () => ({
  titleKey: (t) => `${t.mediaType}_${t.id}`,
  getDetails: jest.fn(),
  findByImdb: jest.fn(),
  normalizeTitle: (raw, type) => ({ mediaType: type, id: raw.id, title: raw.title ?? raw.name, posterPath: raw.poster_path ?? null }),
}));

const show = { mediaType: "tv", id: 7, title: "Show", posterPath: "/p.jpg" };
const film = { mediaType: "movie", id: 9, title: "Film", posterPath: null };
const details = { status: "Returning Series", last_episode_to_air: { season_number: 3, episode_number: 10 } };
const ep = (over = {}) => ({
  id: "d1", site: "netflix", kind: "episode", show: "Show", year: null,
  season: 1, episode: 2, confirmed: true, watchedAt: "2026-11-20T10:00:00Z", ...over,
});
const mv = (over = {}) => ({ id: "m1", site: "netflix", kind: "movie", show: "Film", year: 2020, confirmed: true, watchedAt: "2026-11-20T10:00:00Z", ...over });
const entry = (over = {}) => ({
  mediaType: "tv", tmdbId: 7, title: "Show", posterPath: "/p.jpg", status: "watching",
  rating: 4, watchedAt: null, progress: { season: 3, episode: 5 }, ...over,
});
let shelf;
beforeEach(() => {
  window.localStorage.clear();
  _reset();
  shelf = { entries: new Map(), restoreEntry: jest.fn(() => Promise.resolve()), removeTitle: jest.fn(() => Promise.resolve()) };
  mappingKey.mockImplementation((d) => `${d.site}|${d.kind}|${d.show}`);
  getDetails.mockResolvedValue(details);
});
const sureEp = () => matchDetection.mockResolvedValue({ confidence: "sure", title: show, details });
const item = (id) => readInbox().items.find((i) => i.id === id);

test("unconfirmed detection is skipped", async () => {
  expect(await applyDetection(ep({ confirmed: false }), shelf)).toEqual({ result: "skipped" });
  expect(matchDetection).not.toHaveBeenCalled();
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
});

test("sure episode with no entry saves a watching entry and records before:null", async () => {
  sureEp();
  expect(await applyDetection(ep(), shelf)).toEqual({ result: "saved" });
  const expected = {
    mediaType: "tv", tmdbId: 7, title: "Show", posterPath: "/p.jpg", status: "watching",
    rating: null, watchedAt: null, progress: { season: 1, episode: 2 },
  };
  expect(shelf.restoreEntry).toHaveBeenCalledWith(expected);
  const it = item("d1");
  expect(it).toMatchObject({ state: "saved", titleKey: "tv_7", before: null, saved: expected });
  expect(it.title).toEqual(show);
});

test("episode keeps rating and before snapshot of an existing entry", async () => {
  sureEp();
  const e = entry({ progress: { season: 1, episode: 1 } });
  shelf.entries.set("tv_7", e);
  await applyDetection(ep(), shelf);
  expect(shelf.restoreEntry).toHaveBeenCalledWith({ ...e, progress: { season: 1, episode: 2 }, status: "watching" });
  expect(item("d1").before).toEqual(e);
});

test("final episode of an ended show becomes watched with watchedAt", async () => {
  const ended = { status: "Ended", last_episode_to_air: { season_number: 1, episode_number: 2 } };
  matchDetection.mockResolvedValue({ confidence: "sure", title: show, details: ended });
  await applyDetection(ep(), shelf);
  const saved = shelf.restoreEntry.mock.calls[0][0];
  expect(saved.status).toBe("watched");
  expect(saved.watchedAt).toEqual(new Date("2026-11-20T10:00:00Z"));
});

test("episode at or before current progress is skipped without inbox item", async () => {
  sureEp();
  shelf.entries.set("tv_7", entry());
  expect(await applyDetection(ep(), shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
  expect(item("d1")).toBeUndefined();
});

test("watched entry is skipped", async () => {
  sureEp();
  shelf.entries.set("tv_7", entry({ status: "watched", progress: { season: 1, episode: 1 } }));
  expect(await applyDetection(ep(), shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
});

test("sure movie is saved as watched", async () => {
  matchDetection.mockResolvedValue({ confidence: "sure", title: film });
  expect(await applyDetection(mv(), shelf)).toEqual({ result: "saved" });
  expect(shelf.restoreEntry).toHaveBeenCalledWith({
    mediaType: "movie", tmdbId: 9, title: "Film", posterPath: null, status: "watched",
    rating: null, watchedAt: new Date("2026-11-20T10:00:00Z"), progress: null,
  });
});

test("already watched movie is a rewatch and keeps its date", async () => {
  matchDetection.mockResolvedValue({ confidence: "sure", title: film });
  shelf.entries.set("movie_9", { ...entry({ mediaType: "movie", tmdbId: 9, status: "watched", progress: null }) });
  expect(await applyDetection(mv(), shelf)).toEqual({ result: "saved" });
});

test("ambiguous records candidates and saves nothing", async () => {
  matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [show, film] });
  expect(await applyDetection(ep(), shelf)).toEqual({ result: "ambiguous" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
  expect(item("d1")).toMatchObject({ state: "ambiguous", candidates: [show, film] });
});

test("no match records an unmatched item", async () => {
  matchDetection.mockResolvedValue({ confidence: "none" });
  expect(await applyDetection(ep(), shelf)).toEqual({ result: "unmatched" });
  expect(item("d1").state).toBe("unmatched");
});

test("a match error propagates and records nothing", async () => {
  matchDetection.mockRejectedValue(new Error("net"));
  await expect(applyDetection(ep(), shelf)).rejects.toThrow("net");
  expect(readInbox().items).toEqual([]);
});

test("confirmMatch stores the mapping and saves the item", async () => {
  matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [show] });
  await applyDetection(ep(), shelf);
  expect(await confirmMatch("d1", show, shelf)).toEqual({ result: "saved" });
  expect(readInbox().mappings["netflix|episode|Show"]).toBe(7);
  expect(getDetails).toHaveBeenCalledWith("tv", 7);
  expect(shelf.restoreEntry).toHaveBeenCalledTimes(1);
  expect(item("d1")).toMatchObject({ state: "saved", titleKey: "tv_7", before: null });
});

test("confirmMatch for a movie skips details", async () => {
  matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [film] });
  await applyDetection(mv(), shelf);
  await confirmMatch("m1", film, shelf);
  expect(getDetails).not.toHaveBeenCalled();
  expect(shelf.restoreEntry.mock.calls[0][0].status).toBe("watched");
});

test("confirmMatch dismisses the item when there is nothing to save", async () => {
  matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [show] });
  await applyDetection(ep(), shelf);
  shelf.entries.set("tv_7", entry());
  expect(await confirmMatch("d1", show, shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
  expect(item("d1").state).toBe("dismissed");
});

test("fixEpisode writes even when behind progress and updates saved", async () => {
  sureEp();
  await applyDetection(ep({ season: 3, episode: 6 }), shelf);
  shelf.entries.set("tv_7", shelf.restoreEntry.mock.calls[0][0]);
  shelf.restoreEntry.mockClear();
  expect(await fixEpisode("d1", { season: 1, episode: 9 }, shelf)).toEqual({ result: "saved" });
  const fixed = shelf.restoreEntry.mock.calls[0][0];
  expect(fixed.progress).toEqual({ season: 1, episode: 9 });
  expect(fixed.status).toBe("watching");
  expect(item("d1").saved).toEqual(fixed);
});

test("undoItem with before null removes the title", async () => {
  sureEp();
  await applyDetection(ep(), shelf);
  shelf.entries.set("tv_7", item("d1").saved);
  expect(await undoItem("d1", shelf)).toEqual({ ok: true });
  expect(shelf.removeTitle).toHaveBeenCalledWith(show);
  expect(item("d1").state).toBe("undone");
});

test("undoItem restores the previous entry", async () => {
  sureEp();
  const before = entry({ progress: { season: 1, episode: 1 } });
  shelf.entries.set("tv_7", before);
  await applyDetection(ep(), shelf);
  shelf.entries.set("tv_7", item("d1").saved);
  shelf.restoreEntry.mockClear();
  expect(await undoItem("d1", shelf)).toEqual({ ok: true });
  expect(shelf.restoreEntry).toHaveBeenCalledWith(before);
  expect(shelf.removeTitle).not.toHaveBeenCalled();
});

test("undoItem refuses when the entry changed since", async () => {
  sureEp();
  await applyDetection(ep(), shelf);
  shelf.entries.set("tv_7", { ...item("d1").saved, rating: 5 });
  expect(await undoItem("d1", shelf)).toEqual({ ok: false, reason: "changed" });
  expect(shelf.removeTitle).not.toHaveBeenCalled();
  expect(item("d1").state).toBe("saved");
});

test("undo works for a snapshot that went through JSON (string watchedAt)", async () => {
  sureEp();
  const before = entry({ progress: { season: 1, episode: 1 }, watchedAt: new Date("2026-01-01T00:00:00Z") });
  shelf.entries.set("tv_7", before);
  await applyDetection(ep(), shelf);
  const stored = JSON.parse(JSON.stringify(item("d1")));
  addItem(stored);
  shelf.entries.set("tv_7", stored.saved);
  expect(await undoItem("d1", shelf)).toEqual({ ok: true });
  expect(shelf.restoreEntry).toHaveBeenLastCalledWith(JSON.parse(JSON.stringify(before)));
});

test("fixEpisode back to watching clears watchedAt", async () => {
  const ended = { status: "Ended", last_episode_to_air: { season_number: 1, episode_number: 2 } };
  matchDetection.mockResolvedValue({ confidence: "sure", title: show, details: ended });
  await applyDetection(ep(), shelf);
  shelf.entries.set("tv_7", shelf.restoreEntry.mock.calls[0][0]);
  getDetails.mockResolvedValue(ended);
  await fixEpisode("d1", { season: 1, episode: 1 }, shelf);
  const fixed = shelf.restoreEntry.mock.calls[1][0];
  expect(fixed).toMatchObject({ status: "watching", watchedAt: null });
});

test("fixEpisode refuses an undone item", async () => {
  sureEp();
  await applyDetection(ep(), shelf);
  shelf.entries.set("tv_7", item("d1").saved);
  await undoItem("d1", shelf);
  shelf.restoreEntry.mockClear();
  expect(await fixEpisode("d1", { season: 1, episode: 9 }, shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
});

test("confirmMatch ignores items that are already saved", async () => {
  sureEp();
  await applyDetection(ep(), shelf);
  shelf.restoreEntry.mockClear();
  expect(await confirmMatch("d1", show, shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
  expect(readInbox().mappings).toEqual({});
});

test("confirmMatch refuses a TV pick for a movie detection", async () => {
  matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [film] });
  await applyDetection(mv(), shelf);
  expect(await confirmMatch("m1", show, shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
  expect(readInbox().mappings["netflix|movie|Film"]).toBeUndefined();
  expect(item("m1").state).toBe("ambiguous");
});

test("confirmMatch refuses a film pick for an episode detection", async () => {
  matchDetection.mockResolvedValue({ confidence: "none" });
  await applyDetection(ep(), shelf);
  expect(await confirmMatch("d1", film, shelf)).toEqual({ result: "skipped" });
  expect(getDetails).not.toHaveBeenCalled();
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
  expect(readInbox().mappings["netflix|episode|Show"]).toBeUndefined();
  expect(item("d1").state).toBe("unmatched");
});

test("a tmdbId whose mediaType disagrees with kind is skipped with no side effects", async () => {
  expect(await applyDetection(mv({ tmdbId: 7, mediaType: "tv" }), shelf)).toEqual({ result: "skipped" });
  expect(matchDetection).not.toHaveBeenCalled();
  expect(readInbox().items).toHaveLength(0);
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
});

describe("want", () => {
  const want = (over = {}) => ({
    id: "w1", action: "want", site: "imdb", show: "Inception", tmdbId: 27205, mediaType: "movie",
    confirmed: true, watchedAt: "2026-11-20T10:00:00Z", ...over,
  });
  const inception = { mediaType: "movie", id: 27205, title: "Inception", posterPath: "/i.jpg" };

  test("want with tmdbId saves a want entry", async () => {
    getDetails.mockResolvedValue({ id: 27205, title: "Inception", poster_path: "/i.jpg" });
    expect(await applyDetection(want(), shelf)).toEqual({ result: "saved" });
    expect(matchDetection).not.toHaveBeenCalled();
    expect(shelf.restoreEntry).toHaveBeenCalledWith({
      mediaType: "movie", tmdbId: 27205, title: "Inception", posterPath: "/i.jpg",
      status: "want", rating: null, watchedAt: null, progress: null,
    });
    expect(item("w1")).toMatchObject({ state: "saved", titleKey: "movie_27205", before: null });
  });

  test("want for an existing entry is skipped", async () => {
    getDetails.mockResolvedValue({ id: 27205, title: "Inception" });
    shelf.entries.set("movie_27205", entry({ mediaType: "movie", tmdbId: 27205, status: "watched", progress: null }));
    expect(await applyDetection(want(), shelf)).toEqual({ result: "skipped" });
    expect(shelf.restoreEntry).not.toHaveBeenCalled();
  });

  test("want by imdbId uses find", async () => {
    findByImdb.mockResolvedValue(inception);
    const d = want({ tmdbId: undefined, mediaType: undefined, imdbId: "tt1375666" });
    expect(await applyDetection(d, shelf)).toEqual({ result: "saved" });
    expect(findByImdb).toHaveBeenCalledWith("tt1375666", "movie");
    expect(shelf.restoreEntry.mock.calls[0][0]).toMatchObject({ status: "want", tmdbId: 27205 });
  });

  test("want by name falls back to matchDetection", async () => {
    matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [inception, film] });
    const d = want({ tmdbId: undefined, mediaType: undefined });
    expect(await applyDetection(d, shelf)).toEqual({ result: "ambiguous" });
    expect(item("w1")).toMatchObject({ state: "ambiguous" });
    expect(shelf.restoreEntry).not.toHaveBeenCalled();
  });

  test("want by name for a tv kind matches as tv and saves a want entry", async () => {
    matchDetection.mockResolvedValue({ confidence: "sure", title: show, details });
    const d = want({ tmdbId: undefined, mediaType: undefined, kind: "episode", show: "Show" });
    expect(await applyDetection(d, shelf)).toEqual({ result: "saved" });
    expect(matchDetection.mock.calls[0][0]).toMatchObject({ kind: "episode" });
    expect(shelf.restoreEntry.mock.calls[0][0]).toMatchObject({ mediaType: "tv", status: "want", progress: null });
  });

  test("confirming an ambiguous want saves a want entry, not watched", async () => {
    matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [film] });
    await applyDetection(want({ tmdbId: undefined, mediaType: undefined, show: "Film" }), shelf);
    expect(await confirmMatch("w1", film, shelf)).toEqual({ result: "saved" });
    expect(shelf.restoreEntry.mock.calls[0][0]).toMatchObject({ status: "want", watchedAt: null });
  });
});

describe("rate", () => {
  const rate = (over = {}) => ({
    id: "r1", action: "rate", ref: "m1", rating: 4, site: "netflix", kind: "movie", show: "Film",
    confirmed: true, watchedAt: "2026-11-20T10:00:00Z", ...over,
  });

  test("rate sets rating on the saved entry", async () => {
    matchDetection.mockResolvedValue({ confidence: "sure", title: film });
    await applyDetection(mv(), shelf);
    shelf.entries.set("movie_9", item("m1").saved);
    shelf.restoreEntry.mockClear();
    expect(await applyDetection(rate(), shelf)).toEqual({ result: "saved" });
    expect(shelf.restoreEntry).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 9, rating: 4, status: "watched" }));
    expect(item("m1").saved.rating).toBe(4);
  });

  test("rate on an ambiguous item is kept for later and applied on confirm", async () => {
    matchDetection.mockResolvedValue({ confidence: "ambiguous", candidates: [film] });
    await applyDetection(mv(), shelf);
    expect(await applyDetection(rate(), shelf)).toEqual({ result: "ambiguous" });
    expect(shelf.restoreEntry).not.toHaveBeenCalled();
    expect(item("m1").rating).toBe(4);
    await confirmMatch("m1", film, shelf);
    expect(shelf.restoreEntry).toHaveBeenCalledWith(expect.objectContaining({ tmdbId: 9, rating: 4 }));
  });

  test("rate for an unknown ref is skipped", async () => {
    expect(await applyDetection(rate({ ref: "nope" }), shelf)).toEqual({ result: "skipped" });
    expect(shelf.restoreEntry).not.toHaveBeenCalled();
  });
});

test("movie rewatch appends date", async () => {
  matchDetection.mockResolvedValue({ confidence: "sure", title: film, details: null });
  const w = "2026-11-20T20:00:00.000Z";
  shelf.entries.set("movie_9", { mediaType: "movie", tmdbId: 9, title: "Film", posterPath: null, status: "watched", rating: 4, watchedAt: new Date("2026-01-01"), progress: null });
  expect(await applyDetection(mv({ watchedAt: w }), shelf)).toEqual({ result: "saved" });
  const saved = shelf.restoreEntry.mock.calls[0][0];
  expect(saved.rewatches).toEqual([w]);
  expect(saved.status).toBe("watched");
});

test("tv rewatch only on last aired episode", async () => {
  sureEp();
  const w = "2026-11-20T20:00:00.000Z";
  shelf.entries.set("tv_7", entry({ status: "watched", watchedAt: new Date("2026-01-01"), progress: { season: 3, episode: 10 } }));
  expect(await applyDetection(ep({ id: "r1", season: 3, episode: 10, watchedAt: w }), shelf)).toEqual({ result: "saved" });
  expect(shelf.restoreEntry.mock.calls[0][0].rewatches).toEqual([w]);
  shelf.restoreEntry.mockClear();
  expect(await applyDetection(ep({ id: "r2", season: 2, episode: 4 }), shelf)).toEqual({ result: "skipped" });
  expect(shelf.restoreEntry).not.toHaveBeenCalled();
});

test("undo of a rewatch restores before", async () => {
  matchDetection.mockResolvedValue({ confidence: "sure", title: film, details: null });
  const before = { mediaType: "movie", tmdbId: 9, title: "Film", posterPath: null, status: "watched", rating: 4, watchedAt: new Date("2026-01-01"), progress: null };
  shelf.entries.set("movie_9", before);
  await applyDetection(mv(), shelf);
  shelf.entries.set("movie_9", item("m1").saved);
  shelf.restoreEntry.mockClear();
  expect(await undoItem("m1", shelf)).toEqual({ ok: true });
  expect(shelf.restoreEntry).toHaveBeenCalledWith(before);
  expect(before.rewatches).toBeUndefined();
});

test("movie rewatch with an invalid date falls back to now", async () => {
  matchDetection.mockResolvedValue({ confidence: "sure", title: film, details: null });
  shelf.entries.set("movie_9", { mediaType: "movie", tmdbId: 9, title: "Film", posterPath: null, status: "watched", rating: null, watchedAt: new Date("2026-01-01"), progress: null });
  await applyDetection(mv({ watchedAt: "garbage" }), shelf);
  expect(Number.isNaN(Date.parse(shelf.restoreEntry.mock.calls[0][0].rewatches[0]))).toBe(false);
});
