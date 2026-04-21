import { nextEpisode, hasNewSeason, unwatchedCount, episodeAlert, airedSeasons, airedInSeason, jumpTo } from "./progress";

const seasons = [
  { season_number: 0, episode_count: 3 },
  { season_number: 1, episode_count: 2 },
  { season_number: 2, episode_count: 8 },
];
const details = (status, last = { season_number: 2, episode_number: 3 }) => ({
  seasons,
  status,
  last_episode_to_air: last,
});

test("starts at S1E1", () => {
  expect(nextEpisode(null, details("Returning Series"))).toEqual({
    progress: { season: 1, episode: 1 },
    finished: false,
  });
});
