import { render, act } from "@testing-library/react";
import { useExtensionBridge } from "./useExtensionBridge";
import { applyDetection } from "./apply";
import { readInbox, markProcessed, _reset } from "./inboxStore";
import { useAuth } from "../auth/AuthContext";
import { searchMulti, getDetails, tmdbGet } from "../api/tmdb";
import { airedSeasons, airedInSeason } from "../shelf/progress";
import { useShelf } from "../shelf/ShelfContext";

jest.mock("./apply", () => ({ applyDetection: jest.fn() }));
jest.mock("../auth/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));

jest.mock("../api/tmdb", () => ({ searchMulti: jest.fn(), getDetails: jest.fn(), tmdbGet: jest.fn() }));
jest.mock("../shelf/progress", () => ({ airedSeasons: jest.fn(), airedInSeason: jest.fn() }));

function Probe() {
  useExtensionBridge();
  return null;
}

let posted;
let postSpy;

const send = (data, overrides = {}) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent("message", { data, origin: window.location.origin, source: window, ...overrides })
    );
  });
const queue = (...ids) =>
  send({ source: "watchwise-ext", type: "queue", items: ids.map((id) => ({ id, kind: "episode", show: "S" })) });
const acks = () => posted.filter((m) => m.type === "ack");
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  window.localStorage.clear();
  _reset();
  posted = [];
  useAuth.mockReturnValue({ user: null, loading: false });
  useShelf.mockReturnValue({ ready: true, entries: {}, restoreEntry: jest.fn() });
  applyDetection.mockResolvedValue({ result: "saved" });
  postSpy = jest.spyOn(window, "postMessage").mockImplementation((msg) => {
    posted.push(msg);
  });
});

afterEach(() => postSpy.mockRestore());

test("holds items while auth is loading, then applies and acks", async () => {
  useAuth.mockReturnValue({ user: null, loading: true });
  const { rerender } = render(<Probe />);
  await queue("a");
  expect(applyDetection).not.toHaveBeenCalled();
  expect(acks()).toHaveLength(0);
  expect(posted.filter((m) => m.type === "ready")).toHaveLength(0);

  useAuth.mockReturnValue({ user: null, loading: false });
  rerender(<Probe />);
  await flush();
  expect(applyDetection).toHaveBeenCalledTimes(1);
  expect(acks()).toEqual([{ source: "watchwise-app", type: "ack", id: "a", result: "saved" }]);
  expect(postSpy).toHaveBeenCalledWith(expect.anything(), window.location.origin);
  expect(posted.filter((m) => m.type === "ready")).toHaveLength(1);
});

test("holds items while the shelf is not ready", async () => {
  useShelf.mockReturnValue({ ready: false, entries: {}, restoreEntry: jest.fn() });
  const { rerender } = render(<Probe />);
  await queue("a");
  expect(applyDetection).not.toHaveBeenCalled();
  useShelf.mockReturnValue({ ready: true, entries: {}, restoreEntry: jest.fn() });
  rerender(<Probe />);
  await flush();
  expect(applyDetection).toHaveBeenCalledTimes(1);
});

test("ignores other source tags and other origins", async () => {
  render(<Probe />);
  const items = [{ id: "x" }];
  await send({ source: "someone-else", type: "queue", items });
  await send({ source: "watchwise-ext", type: "queue", items }, { origin: "https://evil.example" });
  await send({ source: "watchwise-ext", type: "queue", items }, { source: null });
  await flush();
  expect(applyDetection).not.toHaveBeenCalled();
  expect(acks()).toHaveLength(0);
});

test("same id delivered twice in one tab is applied once; later redelivery acks duplicate", async () => {
  let release;
  applyDetection.mockImplementationOnce(() => new Promise((r) => (release = r)));
  render(<Probe />);
  await queue("a");
  await queue("a");
  await act(async () => release({ result: "saved" }));
  await flush();
  expect(applyDetection).toHaveBeenCalledTimes(1);
  expect(acks()).toHaveLength(1);

  await queue("a");
  await flush();
  expect(applyDetection).toHaveBeenCalledTimes(1);
  expect(acks()[1]).toEqual({ source: "watchwise-app", type: "ack", id: "a", result: "duplicate" });
});

test("two tabs sharing storage: only one applies, the other acks duplicate", async () => {
  let release;
  applyDetection.mockImplementationOnce(() => new Promise((r) => (release = r)));
  render(<Probe />);
  render(<Probe />);
  await queue("a");
  // the second instance claimed nothing: the first holds the claim while applying
  expect(applyDetection).toHaveBeenCalledTimes(1);
  expect(acks()).toEqual([{ source: "watchwise-app", type: "ack", id: "a", result: "duplicate" }]);
  await act(async () => release({ result: "saved" }));
  await flush();
  expect(applyDetection).toHaveBeenCalledTimes(1);
  expect(acks().map((m) => m.result).sort()).toEqual(["duplicate", "saved"]);
});

test("malformed items are acked skipped without applying; items without an id are ignored", async () => {
  render(<Probe />);
  await send({
    source: "watchwise-ext",
    type: "queue",
    items: [
      { id: "m1", kind: "episode", show: "  " },
      { id: "m2", kind: "podcast", show: "S" },
      { id: "m3", kind: "movie" },
      { kind: "movie", show: "S" },
    ],
  });
  await flush();
  expect(applyDetection).not.toHaveBeenCalled();
  expect(acks().map((m) => [m.id, m.result])).toEqual([["m1", "skipped"], ["m2", "skipped"], ["m3", "skipped"]]);
});

test("items are applied one at a time, in order", async () => {
  let release;
  applyDetection.mockImplementationOnce(() => new Promise((r) => (release = r)));
  applyDetection.mockResolvedValue({ result: "skipped" });
  render(<Probe />);
  await queue("a", "b");
  expect(applyDetection).toHaveBeenCalledTimes(1);
  expect(applyDetection.mock.calls[0][0].id).toBe("a");
  await act(async () => release({ result: "saved" }));
  await flush();
  expect(applyDetection).toHaveBeenCalledTimes(2);
  expect(applyDetection.mock.calls[1][0].id).toBe("b");
  expect(acks().map((m) => [m.id, m.result])).toEqual([["a", "saved"], ["b", "skipped"]]);
});

test("a rejected apply is not acked or marked processed, and the next item still runs", async () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  applyDetection.mockRejectedValueOnce(new Error("tmdb down"));
  applyDetection.mockResolvedValueOnce({ result: "saved" });
  render(<Probe />);
  await queue("a", "b");
  await flush();
  expect(acks().map((m) => m.id)).toEqual(["b"]);
  expect(readInbox().processed).toEqual(["b"]);
  expect(warn).toHaveBeenCalled();
  expect(readInbox().processed).not.toContain("a");
  // the extension resends it next sync, so it must be retryable
  applyDetection.mockResolvedValueOnce({ result: "saved" });
  await queue("a");
  await flush();
  expect(acks().map((m) => m.id)).toEqual(["b", "a"]);
  warn.mockRestore();
});

test("an id already processed elsewhere is acked duplicate without applying", async () => {
  markProcessed("a");
  render(<Probe />);
  await queue("a");
  await flush();
  expect(applyDetection).not.toHaveBeenCalled();
  expect(acks()).toEqual([{ source: "watchwise-app", type: "ack", id: "a", result: "duplicate" }]);
});

test("hello marks the inbox seen and is answered with ready", async () => {
  render(<Probe />);
  await flush();
  posted.length = 0;
  await send({ source: "watchwise-ext", type: "hello", version: "1" });
  expect(readInbox().seen).toBe(true);
  expect(posted).toEqual([{ source: "watchwise-app", type: "ready" }]);
});

test("hello before the shelf can save is not answered until it can", async () => {
  useAuth.mockReturnValue({ user: null, loading: true });
  const { rerender } = render(<Probe />);
  await send({ source: "watchwise-ext", type: "hello", version: "1" });
  expect(readInbox().seen).toBe(true);
  expect(posted.filter((m) => m.type === "ready")).toHaveLength(0);
  useAuth.mockReturnValue({ user: null, loading: false });
  rerender(<Probe />);
  expect(posted.filter((m) => m.type === "ready")).toHaveLength(1);
});

test("a queue message alone marks the extension as seen (hello can arrive before React listens)", async () => {
  render(<Probe />);
  expect(readInbox().seen).toBe(false);
  await queue("a");
  expect(readInbox().seen).toBe(true);
});

test("an empty queue message also marks seen", async () => {
  render(<Probe />);
  await send({ source: "watchwise-ext", type: "queue", items: [] });
  expect(readInbox().seen).toBe(true);
});

describe("requests", () => {
  const req = (o) => send({ source: "watchwise-ext", type: "request", reqId: 7, ...o });
  const responses = () => posted.filter((m) => m.type === "response");

  test("search answers before canSave with at most 6 trimmed items", async () => {
    useAuth.mockReturnValue({ user: null, loading: true });
    searchMulti.mockResolvedValue(
      Array.from({ length: 8 }, (_, i) => ({ id: i, mediaType: "tv", title: "T" + i, year: "2020", posterPath: "/p", overview: "x" }))
    );
    render(<Probe />);
    await req({ op: "search", query: "bre" });
    await flush();
    const [r] = responses();
    expect(r).toMatchObject({ source: "watchwise-app", reqId: 7, ok: true });
    expect(r.data).toHaveLength(6);
    expect(r.data[0]).toEqual({ id: 0, mediaType: "tv", title: "T0", year: "2020", posterPath: "/p" });
  });

  test("seasons returns aired seasons with episode names", async () => {
    getDetails.mockResolvedValue({ id: 5 });
    airedSeasons.mockReturnValue([{ season: 1, name: "Season 1", episodes: 2 }]);
    airedInSeason.mockReturnValue(2);
    tmdbGet.mockResolvedValue({
      episodes: [
        { episode_number: 1, name: "A" },
        { episode_number: 2, name: "B" },
        { episode_number: 3, name: "Unaired" },
      ],
    });
    render(<Probe />);
    await req({ op: "seasons", tvId: 5 });
    await flush();
    expect(getDetails).toHaveBeenCalledWith("tv", 5);
    expect(tmdbGet).toHaveBeenCalledWith("/tv/5/season/1");
    expect(responses()[0]).toMatchObject({
      ok: true,
      data: [{ season: 1, name: "Season 1", episodes: [{ episode: 1, name: "A" }, { episode: 2, name: "B" }] }],
    });
  });

  test("tmdb error and bad op", async () => {
    searchMulti.mockRejectedValue(new Error("boom"));
    render(<Probe />);
    await req({ op: "search", query: "x" });
    await req({ op: "nope", reqId: 8 });
    await flush();
    expect(responses()).toEqual([
      { source: "watchwise-app", type: "response", reqId: 7, ok: false, error: "tmdb" },
      { source: "watchwise-app", type: "response", reqId: 8, ok: false, error: "bad-request" },
    ]);
  });

  test("blank search answers [] without calling TMDB", async () => {
    render(<Probe />);
    await req({ op: "search", query: "   " });
    await flush();
    expect(searchMulti).not.toHaveBeenCalled();
    expect(responses()).toEqual([{ source: "watchwise-app", type: "response", reqId: 7, ok: true, data: [] }]);
  });

  test("seasons without tvId is bad-request", async () => {
    render(<Probe />);
    await req({ op: "seasons" });
    await flush();
    expect(getDetails).not.toHaveBeenCalled();
    expect(responses()).toEqual([{ source: "watchwise-app", type: "response", reqId: 7, ok: false, error: "bad-request" }]);
  });

  test("a failed season fetch answers tmdb", async () => {
    getDetails.mockResolvedValue({ id: 5 });
    airedSeasons.mockReturnValue([{ season: 1, name: "Season 1", episodes: 2 }]);
    airedInSeason.mockReturnValue(2);
    tmdbGet.mockRejectedValue(new Error("boom"));
    render(<Probe />);
    await req({ op: "seasons", tvId: 5 });
    await flush();
    expect(responses()).toEqual([{ source: "watchwise-app", type: "response", reqId: 7, ok: false, error: "tmdb" }]);
  });
});

test("want and rate items are validated by their own shape", async () => {
  render(<Probe />);
  await send({
    source: "watchwise-ext",
    type: "queue",
    items: [
      { id: "w1", action: "want", show: "Inception" },
      { id: "w2", action: "want", tmdbId: 27205, mediaType: "movie" },
      { id: "w3", action: "want", imdbId: "tt1375666" },
      { id: "w4", action: "want", tmdbId: 27205, mediaType: "person" },
      { id: "w5", action: "want", show: " " },
      { id: "r1", action: "rate", ref: "x", rating: 5, kind: "movie", show: "Film" },
      { id: "r2", action: "rate", ref: "x", rating: 6 },
      { id: "r3", action: "rate", ref: "x", rating: 2.5 },
      { id: "r4", action: "rate", rating: 3 },
      { id: "r5", action: "bogus", kind: "movie", show: "S" },
    ],
  });
  await flush();
  expect(applyDetection.mock.calls.map((c) => c[0].id)).toEqual(["w1", "w2", "w3", "r1"]);
  expect(acks().filter((m) => m.result === "skipped").map((m) => m.id)).toEqual(["w4", "w5", "r2", "r3", "r4", "r5"]);
});
