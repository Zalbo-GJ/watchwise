import { matchDetection, mappingKey, normalizeName } from "./match";
import { searchTv, searchMovie, getDetails, normalizeTitle } from "../api/tmdb";
import { airedInSeason } from "../shelf/progress";

jest.mock("../api/tmdb", () => ({
  searchTv: jest.fn(),
  searchMovie: jest.fn(),
  getDetails: jest.fn(),
  normalizeTitle: jest.fn(),
}));
jest.mock("../shelf/progress", () => ({ airedInSeason: jest.fn() }));

const tv = (id, title, year) => ({ mediaType: "tv", id, title, year });
const movie = (id, title, year) => ({ mediaType: "movie", id, title, year });
const ep = (over = {}) => ({
  id: "x", site: "netflix", kind: "episode", show: "The Office",
  year: null, season: 1, episode: 2, confirmed: true, watchedAt: 1, ...over,
});

beforeEach(() => {
  searchTv.mockResolvedValue([]);
  searchMovie.mockResolvedValue([]);
  getDetails.mockResolvedValue({ id: 1 });
  airedInSeason.mockReturnValue(10);
  normalizeTitle.mockImplementation((raw, hint) => ({
    mediaType: hint, id: raw.id, title: raw.name || raw.title, year: "2005",
  }));
});

test("normalizeName and mappingKey", () => {
  expect(normalizeName("The  Office!")).toBe("office");
  expect(normalizeName("Mr. Robot")).toBe("mr robot");
  expect(mappingKey(ep())).toBe("netflix|episode|office");
});

test("remembered mapping is sure without searching", async () => {
  getDetails.mockResolvedValue({ id: 77, name: "Mapped" });
  const m = await matchDetection(ep(), { "netflix|episode|office": 77 });
  expect(searchTv).not.toHaveBeenCalled();
  expect(getDetails).toHaveBeenCalledWith("tv", 77);
  expect(m.confidence).toBe("sure");
  expect(m.title.id).toBe(77);
  expect(m.details).toEqual({ id: 77, name: "Mapped" });
});

test("mapped show still checks aired episodes", async () => {
  airedInSeason.mockReturnValue(1);
  const m = await matchDetection(ep(), { "netflix|episode|office": 77 });
  expect(m.confidence).toBe("none");
});

test("getDetails failure gives none", async () => {
  searchTv.mockResolvedValue([tv(1, "The Office", "2005")]);
  getDetails.mockRejectedValue(new Error("boom"));
  expect((await matchDetection(ep(), {})).confidence).toBe("none");
  expect((await matchDetection(ep(), { "netflix|episode|office": 5 })).confidence).toBe("none");
});

test("one exact result is sure", async () => {
  searchTv.mockResolvedValue([tv(1, "The Office", "2005"), tv(2, "Office Space", "1999")]);
  const m = await matchDetection(ep(), {});
  expect(m.confidence).toBe("sure");
  expect(m.title.id).toBe(1);
  expect(m.details).toEqual({ id: 1 });
});

test("two exact results without year are ambiguous", async () => {
  const a = tv(1, "The Office", "2001");
  const b = tv(2, "The Office", "2005");
  searchTv.mockResolvedValue([a, b]);
  const m = await matchDetection(ep(), {});
  expect(m).toEqual({ confidence: "ambiguous", candidates: [a, b] });
});

test("year picks one of two exact results (+-1)", async () => {
  searchTv.mockResolvedValue([tv(1, "The Office", "2001"), tv(2, "The Office", "2005")]);
  const m = await matchDetection(ep({ year: 2006 }), {});
  expect(searchTv).toHaveBeenCalledWith("The Office", 2006);
  expect(m.confidence).toBe("sure");
  expect(m.title.id).toBe(2);
});

test("fuzzy-only results are ambiguous", async () => {
  const r = tv(1, "Breaking Bad: El Camino", "2019");
  searchTv.mockResolvedValue([r]);
  const m = await matchDetection(ep({ show: "Breaking Badd" }), {});
  expect(m).toEqual({ confidence: "ambiguous", candidates: [r] });
});

test("no results is none", async () => {
  expect(await matchDetection(ep(), {})).toEqual({ confidence: "none" });
});

test("sure match with no aired episodes in season is none", async () => {
  searchTv.mockResolvedValue([tv(1, "The Office", "2005")]);
  airedInSeason.mockReturnValue(0);
  expect((await matchDetection(ep({ season: 3, episode: 1 }), {})).confidence).toBe("none");
  expect(airedInSeason).toHaveBeenCalledWith({ id: 1 }, 3);
});

test("episode beyond aired count is none", async () => {
  searchTv.mockResolvedValue([tv(1, "The Office", "2005")]);
  airedInSeason.mockReturnValue(5);
  expect((await matchDetection(ep({ episode: 6 }), {})).confidence).toBe("none");
  expect((await matchDetection(ep({ episode: 5 }), {})).confidence).toBe("sure");
});

test("movies use searchMovie, same rules, no season check", async () => {
  searchMovie.mockResolvedValue([movie(9, "Heat", "1995")]);
  const m = await matchDetection(ep({ kind: "movie", show: "Heat", year: 1995, season: undefined, episode: undefined }), {});
  expect(searchMovie).toHaveBeenCalledWith("Heat", 1995);
  expect(searchTv).not.toHaveBeenCalled();
  expect(getDetails).not.toHaveBeenCalled();
  expect(airedInSeason).not.toHaveBeenCalled();
  expect(m).toEqual({ confidence: "sure", title: movie(9, "Heat", "1995") });
});

test("movie ambiguous with two exact results", async () => {
  searchMovie.mockResolvedValue([movie(1, "Heat", "1995"), movie(2, "Heat", "1986")]);
  const m = await matchDetection(ep({ kind: "movie", show: "Heat" }), {});
  expect(m.confidence).toBe("ambiguous");
  expect(m.candidates).toHaveLength(2);
});

test("matches by tmdbId without searching", async () => {
  const res = await matchDetection(ep({ tmdbId: 1396, mediaType: "tv", season: 2, episode: 3 }));
  expect(res.confidence).toBe("sure");
  expect(searchTv).not.toHaveBeenCalled();
  expect(getDetails).toHaveBeenCalledWith("tv", 1396);
});

test("tmdbId whose mediaType disagrees with kind is none", async () => {
  const res = await matchDetection(ep({ kind: "movie", tmdbId: 1396, mediaType: "tv" }));
  expect(res).toEqual({ confidence: "none" });
  expect(searchMovie).not.toHaveBeenCalled();
});
