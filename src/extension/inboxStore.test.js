import {
  readInbox,
  addItem,
  updateItem,
  setMapping,
  markProcessed,
  unmarkProcessed,
  markSeen,
  canUndo,
  subscribeInbox,
  _reset,
} from "./inboxStore";

const entry = (over = {}) => ({
  mediaType: "tv",
  tmdbId: 7,
  title: "Show",
  posterPath: null,
  status: "watching",
  rating: null,
  watchedAt: null,
  progress: { season: 1, episode: 2 },
  ...over,
});
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  window.localStorage.clear();
  _reset();
});

test("markProcessed is true once, then false", () => {
  expect(markProcessed("a")).toBe(true);
  expect(markProcessed("a")).toBe(false);
  expect(readInbox().processed).toEqual(["a"]);
});

test("unmarkProcessed releases the id so it can be claimed again", () => {
  markProcessed("a");
  markProcessed("b");
  unmarkProcessed("a");
  expect(readInbox().processed).toEqual(["b"]);
  expect(markProcessed("a")).toBe(true);
  unmarkProcessed("missing");
  expect(readInbox().processed).toEqual(["b", "a"]);
});

test("processed keeps the last 200 ids", () => {
  for (let i = 0; i < 205; i++) markProcessed(`id${i}`);
  const { processed } = readInbox();
  expect(processed).toHaveLength(200);
  expect(processed[0]).toBe("id5");
});
