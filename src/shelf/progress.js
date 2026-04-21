const sortedSeasons = (details) =>
  ((details && details.seasons) || [])
    .filter((s) => s.season_number > 0)
    .sort((a, b) => a.season_number - b.season_number);

const lastAired = (details) => {
  const l = details && details.last_episode_to_air;
  return l && l.season_number != null && l.episode_number != null
    ? { season: l.season_number, episode: l.episode_number }
    : null;
};

const isAfter = (a, b) =>
  a.season > b.season || (a.season === b.season && a.episode > b.episode);

export function nextEpisode(progress, details) {
  const seasons = sortedSeasons(details);
  const last = lastAired(details);
  const start = { season: 1, episode: 1 };
  if (!seasons.length || !last) {
    return { progress: progress || start, finished: false };
  }

  let next = start;
  if (progress) {
    const cur = seasons.find((s) => s.season_number === progress.season);
    const nextSeason = seasons.find((s) => s.season_number > progress.season);
    if (cur && progress.episode < cur.episode_count) {
      next = { season: progress.season, episode: progress.episode + 1 };
    } else if (nextSeason) {
      next = { season: nextSeason.season_number, episode: 1 };
    } else {
      next = progress;
    }
    if (isAfter(next, last)) next = progress;
  }

  const ended = details.status === "Ended" || details.status === "Canceled";
  const finished =
    ended && next.season === last.season && next.episode === last.episode;
  return { progress: next, finished };
}

export function hasNewSeason(progress, details) {
  if (!progress || !details) return false;
  const last = details.last_episode_to_air;
  const next = details.next_episode_to_air;
  return Boolean(
    (last && last.season_number > progress.season) ||
    (next && next.season_number > progress.season),
  );
}

// Episodes aired after `progress` (the last episode you watched), up to the
// latest aired one. With no progress yet, every aired episode counts.
export function unwatchedCount(progress, details) {
  const last = lastAired(details);
  if (!last) return 0;
  const from = progress || { season: 1, episode: 0 };
  if (!isAfter(last, from)) return 0;
  let count = 0;
  sortedSeasons(details).forEach((s) => {
    const n = s.season_number;
    if (n < from.season || n > last.season) return;
    const start = n === from.season ? from.episode : 0;
    const end = n === last.season ? last.episode : s.episode_count;
    count += Math.max(0, end - start);
  });
  return count;
}

const toDate = (v) => (v ? new Date(v) : null);

// What to tell you about a show you're watching: how far behind you are,
// whether an episode aired since you last touched it, and the next air date.
export function episodeAlert(entry, details) {
  const behind = unwatchedCount(entry.progress || null, details);
  const lastAir = toDate(details && details.last_episode_to_air && details.last_episode_to_air.air_date);
  const seen = entry.updatedAt ? new Date(entry.updatedAt) : null;
  const isNew = behind > 0 && Boolean(lastAir && (!seen || lastAir > seen));
  const next = details && details.next_episode_to_air;
  return {
    behind,
    isNew,
    nextAir: next && next.air_date
      ? { date: toDate(next.air_date), season: next.season_number, episode: next.episode_number }
      : null,
  };
}

// Episodes of `season` that have aired so far. Without air data, the whole season.
export function airedInSeason(details, season) {
  const s = sortedSeasons(details).find((x) => x.season_number === season);
  if (!s) return 0;
  const last = lastAired(details);
  if (!last) return s.episode_count || 0;
  if (season < last.season) return s.episode_count || 0;
  if (season === last.season) return last.episode;
  return 0;
}

// Seasons with at least one aired episode, in order.
export const airedSeasons = (details) =>
  sortedSeasons(details)
    .map((s) => ({ season: s.season_number, name: s.name, episodes: airedInSeason(details, s.season_number) }))
    .filter((s) => s.episodes > 0);

// Jump straight to an episode you've watched up to. Finished when it's the
// final episode of a show that has ended.
export function jumpTo(target, details) {
  const last = lastAired(details);
  const ended = !!details && (details.status === "Ended" || details.status === "Canceled");
  const finished = ended && !!last && target.season === last.season && target.episode === last.episode;
  return { progress: { season: target.season, episode: target.episode }, finished };
}
