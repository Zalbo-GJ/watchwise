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

test("only the newest saved item for a title can be undone", () => {
  const saved = entry();
  addItem({ id: "1", detection: {}, state: "saved", titleKey: "tv_7", saved, at: Date.now() - 1000 });
  addItem({ id: "2", detection: {}, state: "saved", titleKey: "tv_7", saved, at: Date.now() });
  const [older, newest] = readInbox().items.sort((a, b) => a.at - b.at);
  expect(canUndo(older, saved)).toEqual({ ok: false, reason: "older" });
  expect(canUndo(newest, entry())).toEqual({ ok: true });
  expect(canUndo(newest, entry({ progress: { season: 1, episode: 3 } }))).toEqual({ ok: false, reason: "changed" });
  expect(canUndo(newest, entry({ rating: 4 }))).toEqual({ ok: false, reason: "changed" });
  expect(canUndo(newest, entry({ status: "watched" }))).toEqual({ ok: false, reason: "changed" });
  expect(canUndo(newest, undefined)).toEqual({ ok: false, reason: "changed" });
});

test("after the newest is undone the previous one becomes undoable", () => {
  const saved = entry();
  addItem({ id: "1", detection: {}, state: "saved", titleKey: "tv_7", saved, at: Date.now() - 1000 });
  addItem({ id: "2", detection: {}, state: "saved", titleKey: "tv_7", saved, at: Date.now() });
  updateItem("2", { state: "undone" });
  const older = readInbox().items.find((i) => i.id === "1");
  expect(canUndo(older, entry())).toEqual({ ok: true });
});

test("non-saved items cannot be undone and carry no reason", () => {
  expect(canUndo({ id: "x", state: "undone", titleKey: "tv_7", saved: entry(), at: 1 }, entry())).toEqual({ ok: false });
});

test("watchedAt compares by time value across Date and string; null equals missing", () => {
  const d = new Date("2026-01-02T03:04:05.000Z");
  addItem({ id: "1", detection: {}, state: "saved", titleKey: "tv_7", saved: entry({ watchedAt: d }), at: Date.now() });
  const item = readInbox().items[0];
  expect(canUndo(item, entry({ watchedAt: new Date(d.getTime()) })).ok).toBe(true);
  expect(canUndo(item, entry({ watchedAt: d.toISOString() })).ok).toBe(true);
  expect(canUndo(item, entry({ watchedAt: new Date("2026-01-03") })).reason).toBe("changed");
  const plain = { id: "p", state: "saved", titleKey: "tv_8", saved: entry({ rating: undefined, watchedAt: undefined }), at: 1 };
  expect(canUndo(plain, entry({ rating: null, watchedAt: null })).ok).toBe(true);
});

test("items older than 30 days are dropped on read", () => {
  addItem({ id: "old", detection: {}, state: "saved", titleKey: "tv_7", at: Date.now() - 31 * DAY });
  addItem({ id: "new", detection: {}, state: "saved", titleKey: "tv_8", at: Date.now() });
  expect(readInbox().items.map((i) => i.id)).toEqual(["new"]);
});

test("at most 10 saved items per titleKey; oldest dropped", () => {
  for (let i = 0; i < 12; i++) {
    addItem({ id: `s${i}`, detection: {}, state: "saved", titleKey: "tv_7", at: Date.now() - (100 - i) });
  }
  const ids = readInbox().items.map((i) => i.id);
  expect(ids).toHaveLength(10);
  expect(ids).not.toContain("s0");
  expect(ids).toContain("s11");
});

test("mappings, seen flag, persistence and subscribers", () => {
  const cb = jest.fn();
  const off = subscribeInbox(cb);
  setMapping("show|x", 42);
  markSeen();
  expect(cb).toHaveBeenCalled();
  off();
  _reset();
  const inbox = readInbox();
  expect(inbox.mappings).toEqual({ "show|x": 42 });
  expect(inbox.seen).toBe(true);
});

test("works when localStorage throws", () => {
  const get = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const set = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(readInbox().items).toEqual([]);
  expect(markProcessed("z")).toBe(true);
  expect(markProcessed("z")).toBe(false);
  get.mockRestore();
  set.mockRestore();
});

test("a second tab's writes are seen and not clobbered by mutators", () => {
  markProcessed("seed"); // this tab caches state
  const stored = JSON.parse(window.localStorage.getItem("watchwise.extensionInbox.v1"));
  window.localStorage.setItem(
    "watchwise.extensionInbox.v1",
    JSON.stringify({
      ...stored,
      processed: [...stored.processed, "x"],
      items: [{ id: "other", detection: {}, state: "saved", titleKey: "tv_9", at: Date.now() }],
      mappings: { k: 1 },
    })
  );
  expect(markProcessed("x")).toBe(false);
  setMapping("m", 2);
  addItem({ id: "mine", detection: {}, state: "saved", titleKey: "tv_8", at: Date.now() });
  const inbox = readInbox();
  expect(inbox.items.map((i) => i.id).sort()).toEqual(["mine", "other"]);
  expect(inbox.mappings).toEqual({ k: 1, m: 2 });
  expect(inbox.processed).toEqual(["seed", "x"]);
});

test("corrupt stored shape falls back to defaults", () => {
  window.localStorage.setItem(
    "watchwise.extensionInbox.v1",
    JSON.stringify({ items: "nope", processed: 5, mappings: [1], seen: true })
  );
  expect(readInbox()).toEqual({ items: [], mappings: {}, processed: [], seen: true });
  _reset();
  window.localStorage.setItem("watchwise.extensionInbox.v1", "null");
  expect(readInbox().items).toEqual([]);
});

test("items without a titleKey do not make each other 'older'", () => {
  addItem({ id: "a", detection: {}, state: "saved", at: 1 });
  addItem({ id: "b", detection: {}, state: "saved", at: 2 });
  expect(canUndo({ id: "a", state: "saved", at: 1 }, undefined).reason).not.toBe("older");
});
