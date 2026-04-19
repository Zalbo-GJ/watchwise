import { act, render } from "@testing-library/react";
import { ShelfProvider, useShelf } from "./ShelfContext";
import { useAuth } from "../auth/AuthContext";
import * as store from "./shelfStore";
import * as guest from "./localStore";
import * as social from "../social/socialStore";

jest.mock("../firebase", () => ({ firebaseConfigured: true }));
jest.mock("../auth/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../social/socialStore", () => ({
  subscribeLists: jest.fn(() => () => {}),
  createList: jest.fn(() => Promise.resolve("L1")),
  updateList: jest.fn(() => Promise.resolve()),
  deleteList: jest.fn(() => Promise.resolve()),
  writeProfile: jest.fn(() => Promise.resolve()),
  removeProfile: jest.fn(() => Promise.resolve()),
  shareableEntries: jest.requireActual("../social/socialStore").shareableEntries,
}));
jest.mock("./shelfStore", () => ({
  subscribeShelf: jest.fn(),
  subscribeDismissed: jest.fn(),
  subscribeProfile: jest.fn(),
  ensureProfile: jest.fn(),
  saveEntry: jest.fn(),
  saveEntries: jest.fn(() => Promise.resolve()),
  saveProfile: jest.fn(),
  dismiss: jest.fn(),
  removeEntry: jest.fn(),
  validateEntry: jest.fn((e) => e),
}));

let shelf;
function Probe() {
  shelf = useShelf();
  return null;
}
const ui = () => (
  <ShelfProvider>
    <Probe />
  </ShelfProvider>
);

let unsubs;
let shelfCbs;
let dismissedCbs;
let profileCbs;
beforeEach(() => {
  window.localStorage.clear();
  guest._reset();
  unsubs = [];
  shelfCbs = [];
  dismissedCbs = [];
  profileCbs = [];
  const sub = (uid, cb, onError) => {
    const u = jest.fn();
    unsubs.push(u);
    return u;
  };
  store.subscribeShelf.mockImplementation((uid, cb, onError) => {
    shelfCbs.push({ uid, cb, onError });
    return sub();
  });
  store.subscribeDismissed.mockImplementation((uid, cb, onError) => {
    dismissedCbs.push({ uid, cb, onError });
    return sub();
  });
  store.subscribeProfile.mockImplementation((uid, cb, onError) => {
    profileCbs.push({ uid, cb, onError });
    return sub();
  });
  store.ensureProfile.mockResolvedValue();
  store.saveEntry.mockResolvedValue();
  store.dismiss.mockResolvedValue();
  store.removeEntry.mockResolvedValue();
  store.saveProfile.mockResolvedValue();
  store.saveEntries.mockResolvedValue();
  social.subscribeLists.mockImplementation(() => jest.fn());
  social.createList.mockResolvedValue("L1");
  social.updateList.mockResolvedValue();
  social.deleteList.mockResolvedValue();
  social.writeProfile.mockResolvedValue();
  social.removeProfile.mockResolvedValue();
  useAuth.mockReturnValue({ user: { uid: "A" } });
});

const movie = { mediaType: "movie", id: 5, title: "T", posterPath: "/p.jpg" };
const tv = { mediaType: "tv", id: 9, title: "S", posterPath: null };
const saved = () => store.saveEntry.mock.calls[0][1];

test("unsubscribes on user change and on unmount", () => {
  const { rerender, unmount } = render(ui());
  const first = [...unsubs];
  expect(first).toHaveLength(3);
  useAuth.mockReturnValue({ user: { uid: "B" } });
  rerender(ui());
  first.forEach((u) => expect(u).toHaveBeenCalledTimes(1));
  const second = unsubs.slice(3);
  unmount();
  second.forEach((u) => expect(u).toHaveBeenCalledTimes(1));
});

test("switching A to B clears A's entries before B's snapshot", () => {
  const { rerender } = render(ui());
  act(() => {
    shelfCbs[0].cb(new Map([["movie_5", { status: "want" }]]));
  });
  expect(shelf.entries.size).toBe(1);
  useAuth.mockReturnValue({ user: { uid: "B" } });
  rerender(ui());
  expect(shelf.entries.size).toBe(0);
  expect(shelf.ready).toBe(false);
});

test("signed-out mutators save to the guest shelf in localStorage", async () => {
  useAuth.mockReturnValue({ user: null });
  render(ui());
  expect(shelf.ready).toBe(true);
  expect(shelf.guest).toBe(true);
  await act(() => shelf.setStatus(movie, "want"));
  expect(shelf.entries.get("movie_5").status).toBe("want");
  await act(() => shelf.rate(tv, 4));
  expect(shelf.entries.get("tv_9")).toMatchObject({ status: "watched", rating: 4 });
  expect(shelf.entries.get("tv_9").watchedAt).toBeInstanceOf(Date);
  const stored = JSON.parse(window.localStorage.getItem(guest.STORAGE_KEY));
  expect(Object.keys(stored.titles).sort()).toEqual(["movie_5", "tv_9"]);
  expect(store.saveEntry).not.toHaveBeenCalled();
});

test("signing in moves the guest shelf into the account, then clears it", async () => {
  useAuth.mockReturnValue({ user: null });
  const { rerender } = render(ui());
  await act(() => shelf.setStatus(movie, "want"));
  await act(() => shelf.dismissTitle(tv));
  useAuth.mockReturnValue({ user: { uid: "A" } });
  rerender(ui());
  await act(async () => {
    shelfCbs[0].cb(new Map());
    dismissedCbs[0].cb(new Set());
    profileCbs[0].cb({ region: "US", providers: [] });
  });
  expect(store.saveEntry).toHaveBeenCalledWith("A", expect.objectContaining({ tmdbId: 5, status: "want" }));
  expect(store.dismiss).toHaveBeenCalledWith("A", "tv", 9);
  expect(guest.hasGuestData()).toBe(false);
});

test("rate on an off-shelf title saves it as watched", async () => {
  render(ui());
  await act(async () => {
    await shelf.rate(movie, 4);
  });
  expect(store.saveEntry).toHaveBeenCalledWith(
    "A",
    expect.objectContaining({ tmdbId: 5, rating: 4, status: "watched" }),
  );
  expect(saved().watchedAt).toBeInstanceOf(Date);
});

test("setStatus watched sets watchedAt when null", async () => {
  render(ui());
  await act(async () => {
    await shelf.setStatus(movie, "watched");
  });
  expect(saved().status).toBe("watched");
  expect(saved().watchedAt).toBeInstanceOf(Date);
});

test("advanceEpisode saves progress and watching/watched status", async () => {
  const details = (status) => ({
    seasons: [{ season_number: 1, episode_count: 2 }],
    status,
    last_episode_to_air: { season_number: 1, episode_number: 2 },
  });
  render(ui());
  await act(async () => {
    await shelf.advanceEpisode(tv, details("Returning Series"));
  });
  expect(saved().progress).toEqual({ season: 1, episode: 1 });
  expect(saved().status).toBe("watching");

  act(() => {
    shelfCbs[0].cb(
      new Map([["tv_9", { ...saved(), progress: { season: 1, episode: 1 } }]]),
    );
  });
  store.saveEntry.mockClear();
  await act(async () => {
    await shelf.advanceEpisode(tv, details("Ended"));
  });
  expect(saved().progress).toEqual({ season: 1, episode: 2 });
  expect(saved().status).toBe("watched");
});

test("a missing title defaults to empty string", async () => {
  render(ui());
  await act(async () => {
    await shelf.setStatus({ mediaType: "movie", id: 7 }, "want");
  });
  expect(saved().title).toBe("");
  expect(saved().posterPath).toBeNull();
});

test("a snapshot error sets ready true", () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  render(ui());
  expect(shelf.ready).toBe(false);
  act(() => {
    shelfCbs[0].onError(new Error("permission-denied"));
    dismissedCbs[0].cb(new Set());
    profileCbs[0].cb(null);
  });
  expect(shelf.ready).toBe(true);
  warn.mockRestore();
});

test("ready waits for titles, dismissed and profile", () => {
  render(ui());
  expect(shelf.ready).toBe(false);
  act(() => shelfCbs[0].cb(new Map()));
  expect(shelf.ready).toBe(false);
  act(() => dismissedCbs[0].cb(new Set()));
  expect(shelf.ready).toBe(false);
  act(() => profileCbs[0].cb({ region: "DE" }));
  expect(shelf.ready).toBe(true);
});

test("an error on any one listener counts as delivered for it", () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  render(ui());
  act(() => shelfCbs[0].cb(new Map()));
  act(() => dismissedCbs[0].cb(new Set()));
  act(() => profileCbs[0].onError(new Error("denied")));
  expect(shelf.ready).toBe(true);
  warn.mockRestore();
});

test("ready is false on the first render after a user appears", () => {
  useAuth.mockReturnValue({ user: null });
  const seen = [];
  function Spy() {
    seen.push(useShelf().ready);
    return null;
  }
  const spyUi = () => (
    <ShelfProvider>
      <Spy />
    </ShelfProvider>
  );
  const { rerender } = render(spyUi());
  // signed out: the guest shelf is always ready (it may render twice as it loads)
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((r) => r === true)).toBe(true);
  const before = seen.length;
  useAuth.mockReturnValue({ user: { uid: "A" } });
  rerender(spyUi());
  expect(seen.slice(before).every((r) => r === false)).toBe(true);
});

const imported = [
  { mediaType: "movie", tmdbId: 1, title: "A", posterPath: null, status: "watched", rating: 4, watchedAt: new Date("2024-01-01"), progress: null },
  { mediaType: "tv", tmdbId: 2, title: "B", posterPath: null, status: "want", rating: null, watchedAt: null, progress: null },
];

test("importEntries saves everything to the guest shelf at once", async () => {
  useAuth.mockReturnValue({ user: null });
  render(ui());
  await act(() => shelf.importEntries(imported));
  expect(guest.readEntries().get("movie_1")).toMatchObject({ rating: 4, status: "watched" });
  expect(guest.readEntries().get("tv_2")).toMatchObject({ status: "want" });
});

test("importEntries uses one batched save when signed in", async () => {
  useAuth.mockReturnValue({ user: { uid: "A" } });
  render(ui());
  await act(() => shelf.importEntries(imported));
  expect(store.saveEntries).toHaveBeenCalledWith("A", imported);
});

test("guest lists: create, add and remove a title", async () => {
  useAuth.mockReturnValue({ user: null });
  render(ui());
  let id;
  await act(async () => {
    id = await shelf.createList("  Halloween ");
  });
  expect(shelf.lists[0]).toMatchObject({ id, name: "Halloween", public: false, items: [] });
  await act(() => shelf.toggleInList(id, { mediaType: "movie", id: 5, title: "Alien", posterPath: null, year: "1979" }));
  expect(shelf.lists[0].items).toEqual([{ mediaType: "movie", tmdbId: 5, title: "Alien", posterPath: null, year: "1979" }]);
  await act(() => shelf.toggleInList(id, { mediaType: "movie", id: 5 }));
  expect(shelf.lists[0].items).toEqual([]);
});

test("setSharing needs an account", async () => {
  useAuth.mockReturnValue({ user: null });
  render(ui());
  await expect(shelf.setSharing(true)).rejects.toThrow("signin-required");
});

test("setSharing on publishes watched titles only; off removes the copy", async () => {
  useAuth.mockReturnValue({ user: { uid: "A", displayName: "Zee" } });
  render(ui());
  act(() => {
    shelfCbs[0].cb(new Map([
      ["movie_1", { mediaType: "movie", tmdbId: 1, title: "A", status: "watched", rating: 5, watchedAt: null }],
      ["movie_2", { mediaType: "movie", tmdbId: 2, title: "B", status: "want", rating: null, watchedAt: null }],
    ]));
  });
  await act(() => shelf.setSharing(true));
  expect(store.saveProfile).toHaveBeenCalledWith("A", { sharing: true });
  const [uid, payload] = social.writeProfile.mock.calls[0];
  expect(uid).toBe("A");
  expect(payload.name).toBe("Zee");
  expect(payload.titles.map((t) => t.tmdbId)).toEqual([1]);
  await act(() => shelf.setSharing(false));
  expect(social.removeProfile).toHaveBeenCalledWith("A");
});

test("removeTitle deletes from the account shelf when signed in", async () => {
  render(ui());
  await act(() => shelf.removeTitle({ mediaType: "tv", id: 7 }));
  expect(store.removeEntry).toHaveBeenCalledWith("A", "tv", 7);
});

test("removeTitle deletes from the guest shelf when signed out", async () => {
  useAuth.mockReturnValue({ user: null });
  render(ui());
  await act(() => shelf.setStatus(tv, "want"));
  expect(guest.readEntries().has("tv_9")).toBe(true);
  await act(() => shelf.removeTitle({ mediaType: "tv", id: 9 }));
  expect(guest.readEntries().has("tv_9")).toBe(false);
  expect(store.removeEntry).not.toHaveBeenCalled();
});

test("restoreEntry validates and writes the entry verbatim", async () => {
  render(ui());
  const entry = { mediaType: "tv", tmdbId: 7, title: "S", posterPath: null, status: "watching", rating: null, watchedAt: null, progress: { season: 1, episode: 2 } };
  await act(() => shelf.restoreEntry(entry));
  expect(store.validateEntry).toHaveBeenCalledWith(entry);
  expect(store.saveEntry).toHaveBeenCalledWith("A", entry);
});

test("restoreEntry rejects an invalid entry without saving", async () => {
  render(ui());
  store.validateEntry.mockImplementation(() => {
    throw new Error("bad");
  });
  await expect(shelf.restoreEntry({})).rejects.toThrow("bad");
  expect(store.saveEntry).not.toHaveBeenCalled();
});

test("restoreEntry turns a string watchedAt into a Date (guest store)", async () => {
  useAuth.mockReturnValue({ user: null });
  render(ui());
  const entry = { mediaType: "movie", tmdbId: 5, title: "F", posterPath: null, status: "watched", rating: null, watchedAt: "2026-11-20T10:00:00.000Z", progress: null };
  await act(() => shelf.restoreEntry(entry));
  const saved = guest.readEntries().get("movie_5");
  expect(new Date(saved.watchedAt).toISOString()).toBe("2026-11-20T10:00:00.000Z");
});
