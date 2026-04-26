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

test("rolls over to next season skipping specials", () => {
  expect(
    nextEpisode({ season: 1, episode: 2 }, details("Returning Series")),
  ).toEqual({ progress: { season: 2, episode: 1 }, finished: false });
});

test("does not pass last aired episode on ongoing show", () => {
  expect(
    nextEpisode({ season: 2, episode: 3 }, details("Returning Series")),
  ).toEqual({ progress: { season: 2, episode: 3 }, finished: false });
});

test("finished only when ended", () => {
  expect(nextEpisode({ season: 2, episode: 3 }, details("Ended"))).toEqual({
    progress: { season: 2, episode: 3 },
    finished: true,
  });
});

test("missing seasons or last aired episode never throws", () => {
  expect(nextEpisode(null, {})).toEqual({
    progress: { season: 1, episode: 1 },
    finished: false,
  });
  expect(nextEpisode({ season: 1, episode: 4 }, { seasons: [] })).toEqual({
    progress: { season: 1, episode: 4 },
    finished: false,
  });
});

test("hasNewSeason", () => {
  expect(
    hasNewSeason(
      { season: 2, episode: 8 },
      { last_episode_to_air: { season_number: 3, episode_number: 1 } },
    ),
  ).toBe(true);
  expect(
    hasNewSeason(
      { season: 2, episode: 8 },
      {
        last_episode_to_air: { season_number: 2, episode_number: 8 },
        next_episode_to_air: { season_number: 3, episode_number: 1 },
      },
    ),
  ).toBe(true);
  expect(
    hasNewSeason(
      { season: 2, episode: 8 },
      { last_episode_to_air: { season_number: 2, episode_number: 8 } },
    ),
  ).toBe(false);
});

describe("unwatchedCount", () => {
  const details = {
    seasons: [
      { season_number: 0, episode_count: 3 },
      { season_number: 1, episode_count: 8 },
      { season_number: 2, episode_count: 10 },
    ],
    last_episode_to_air: { season_number: 2, episode_number: 4 },
  };
  test("counts across seasons up to the last aired episode", () => {
    expect(unwatchedCount({ season: 1, episode: 6 }, details)).toBe(6);
  });
  test("is zero when caught up", () => {
    expect(unwatchedCount({ season: 2, episode: 4 }, details)).toBe(0);
  });
  test("counts every aired episode with no progress", () => {
    expect(unwatchedCount(null, details)).toBe(12);
  });
  test("is zero without air data", () => {
    expect(unwatchedCount(null, { seasons: [] })).toBe(0);
  });
});

describe("episodeAlert", () => {
  const details = {
    seasons: [{ season_number: 1, episode_count: 10 }],
    last_episode_to_air: { season_number: 1, episode_number: 5, air_date: "2026-11-10" },
    next_episode_to_air: { season_number: 1, episode_number: 6, air_date: "2026-11-24" },
  };
  test("flags episodes that aired after your last update", () => {
    const a = episodeAlert(
      { progress: { season: 1, episode: 3 }, updatedAt: new Date("2026-11-01") },
      details,
    );
    expect(a).toMatchObject({ behind: 2, isNew: true });
    expect(a.nextAir).toMatchObject({ season: 1, episode: 6 });
  });
  test("is not new when you updated after the latest episode aired", () => {
    const a = episodeAlert(
      { progress: { season: 1, episode: 3 }, updatedAt: new Date("2026-11-12") },
      details,
    );
    expect(a).toMatchObject({ behind: 2, isNew: false });
  });
});

describe("season and episode picking", () => {
  const show = {
    status: "Returning Series",
    seasons: [
      { season_number: 0, episode_count: 3 },
      { season_number: 1, episode_count: 8 },
      { season_number: 2, episode_count: 10 },
      { season_number: 3, episode_count: 6 },
    ],
    last_episode_to_air: { season_number: 2, episode_number: 4 },
  };

  test("only aired seasons and episodes are offered", () => {
    expect(airedSeasons(show).map((s) => [s.season, s.episodes])).toEqual([[1, 8], [2, 4]]);
    expect(airedInSeason(show, 3)).toBe(0);
    expect(airedInSeason(show, 99)).toBe(0);
  });

  test("without air data the whole season counts", () => {
    const { last_episode_to_air, ...noAir } = show;
    expect(airedInSeason(noAir, 3)).toBe(6);
  });

  test("jumping to an episode finishes only an ended show's last episode", () => {
    expect(jumpTo({ season: 2, episode: 4 }, show)).toEqual({ progress: { season: 2, episode: 4 }, finished: false });
    const ended = { ...show, status: "Ended" };
    expect(jumpTo({ season: 2, episode: 4 }, ended).finished).toBe(true);
    expect(jumpTo({ season: 1, episode: 8 }, ended).finished).toBe(false);
  });
});
