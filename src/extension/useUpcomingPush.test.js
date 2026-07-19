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
