import { render, act } from "@testing-library/react";
import { useUpcomingPush, upcomingFrom } from "./useUpcomingPush";
import { markSeen, _reset } from "./inboxStore";
import { useShelf } from "../shelf/ShelfContext";
import { useEpisodeAlerts } from "../shelf/useEpisodeAlerts";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../shelf/useEpisodeAlerts", () => ({ useEpisodeAlerts: jest.fn() }));

const entry = (tmdbId, extra = {}) => ({ tmdbId, mediaType: "tv", status: "watching", title: `Show ${tmdbId}`, progress: { season: 2, episode: 5 }, ...extra });
const ep = (season, episode, air, name = "Ep") => ({ season_number: season, episode_number: episode, air_date: air, name });
const entries = (...list) => new Map(list.map((e) => [e.tmdbId, e]));

test("upcomingFrom includes the next episode", () => {
  const out = upcomingFrom(entries(entry(1)), new Map([[1, { next_episode_to_air: ep(2, 7, "2026-12-01", "Seven") }]]));
  expect(out).toEqual([{ tmdbId: 1, show: "Show 1", season: 2, episode: 7, name: "Seven", airDate: "2026-12-01" }]);
});

test("upcomingFrom includes a last episode newer than progress, not one at or before it", () => {
  const newer = upcomingFrom(entries(entry(1)), new Map([[1, { last_episode_to_air: ep(2, 6, "2026-11-20") }]]));
  expect(newer.map((i) => [i.season, i.episode])).toEqual([[2, 6]]);
  const same = upcomingFrom(entries(entry(1)), new Map([[1, { last_episode_to_air: ep(2, 5, "2026-11-20") }]]));
  expect(same).toEqual([]);
  const older = upcomingFrom(entries(entry(1)), new Map([[1, { last_episode_to_air: ep(1, 9, "2026-01-01") }]]));
  expect(older).toEqual([]);
});

test("upcomingFrom skips non-watching, movies and rows without dates", () => {
  const e = entries(entry(1, { status: "watched" }), entry(2, { mediaType: "movie" }), entry(3), entry(4));
  const d = new Map([
    [1, { next_episode_to_air: ep(2, 7, "2026-12-01") }],
    [2, { next_episode_to_air: ep(1, 1, "2026-12-01") }],
    [3, { next_episode_to_air: ep(2, 7, null), last_episode_to_air: ep(2, 6, "") }],
    [4, { next_episode_to_air: ep(2, 7, "2026-12-01") }],
  ]);
  expect(upcomingFrom(e, d).map((i) => i.tmdbId)).toEqual([4]);
});

describe("useUpcomingPush", () => {
  let posted;
  let spy;
  function Probe() {
    useUpcomingPush();
    return null;
  }
  const mock = (det) => {
    useShelf.mockReturnValue({ entries: entries(entry(1)) });
    useEpisodeAlerts.mockReturnValue({ details: det });
  };
  const D1 = new Map([[1, { next_episode_to_air: ep(2, 7, "2026-12-01") }]]);
  const upcoming = () => posted.filter((m) => m.type === "upcoming");

  beforeEach(() => {
    window.localStorage.clear();
    _reset();
    posted = [];
    spy = jest.spyOn(window, "postMessage").mockImplementation((m) => posted.push(m));
  });
  afterEach(() => spy.mockRestore());

  test("does not post before the extension has been seen", () => {
    mock(D1);
    render(<Probe />);
    expect(upcoming()).toEqual([]);
  });

  test("posts once seen, and only when the list changes", () => {
    mock(D1);
    const { rerender } = render(<Probe />);
    act(() => markSeen());
    expect(upcoming()).toHaveLength(1);
    expect(upcoming()[0]).toMatchObject({ source: "watchwise-app", type: "upcoming", items: [{ tmdbId: 1, season: 2, episode: 7 }] });
    mock(new Map(D1));
    rerender(<Probe />);
    expect(upcoming()).toHaveLength(1);
    mock(new Map([[1, { next_episode_to_air: ep(2, 8, "2026-12-08") }]]));
    rerender(<Probe />);
    expect(upcoming()).toHaveLength(2);
  });
});
