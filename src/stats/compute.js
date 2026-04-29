const DEFAULT_EPISODE_MINUTES = 40;

const episodeMinutes = (d) =>
  (d.episode_run_time && d.episode_run_time[0]) ||
  (d.last_episode_to_air && d.last_episode_to_air.runtime) ||
  DEFAULT_EPISODE_MINUTES;

// Episodes watched up to and including `progress`, from the season list.
function episodesUpTo(progress, d) {
  if (!progress) return 0;
  return (d.seasons || [])
    .filter((s) => s.season_number > 0 && s.season_number < progress.season)
    .reduce((n, s) => n + (s.episode_count || 0), progress.episode);
}

export function minutesWatched(entry, d) {
  if (!d) return 0;
  if (entry.mediaType === "movie") {
    return entry.status === "watched" ? (d.runtime || 0) * (1 + (entry.rewatches || []).length) : 0;
  }
  const again = (entry.rewatches || []).length;
  const episodes =
    entry.status === "watched" ? d.number_of_episodes || 0 : episodesUpTo(entry.progress, d);
  return (episodes + again) * episodeMinutes(d);
}

const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

// Builds every number the stats page shows from your shelf and the TMDB
// details loaded so far (titles without details yet count as 0 minutes).
export function computeStats(entries, details, now = new Date()) {
  const all = [...entries.values()];
  const watched = all.filter((e) => e.status === "watched");
  const counted = all.filter((e) => e.status === "watched" || e.status === "watching");
  const get = (e) => details.get(`${e.mediaType}_${e.tmdbId}`);

  const minutes = counted.reduce((n, e) => n + minutesWatched(e, get(e)), 0);

  const months = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      key: monthKey(d),
      label: d.toLocaleDateString("en", { month: "short" }),
      count: 0,
    });
  }
  const byMonth = new Map(months.map((m) => [m.key, m]));
  watched.forEach((e) => {
    if (!e.watchedAt) return;
    const m = byMonth.get(monthKey(new Date(e.watchedAt)));
    if (m) m.count += 1;
  });

  const genreCounts = new Map();
  counted.forEach((e) => {
    const d = get(e);
    ((d && d.genres) || []).forEach((g) => genreCounts.set(g.name, (genreCounts.get(g.name) || 0) + 1));
  });
  const genres = [...genreCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 6);

  const rated = watched.filter((e) => e.rating);
  const ratings = [1, 2, 3, 4, 5].map((stars) => ({
    stars,
    count: rated.filter((e) => e.rating === stars).length,
  }));
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const yourAverage = avg(rated.map((e) => e.rating));
  const withTmdb = rated.filter((e) => get(e) && get(e).vote_average);
  const tmdbAverage = avg(withTmdb.map((e) => get(e).vote_average / 2));
  const yourOnSame = avg(withTmdb.map((e) => e.rating));

  const year = now.getFullYear();
  const thisYear = watched.filter((e) => e.watchedAt && new Date(e.watchedAt).getFullYear() === year);
  const favourite = [...thisYear]
    .filter((e) => e.rating)
    .sort((a, b) => b.rating - a.rating || new Date(b.watchedAt) - new Date(a.watchedAt))[0] || null;

  return {
    films: watched.filter((e) => e.mediaType === "movie").length,
    series: watched.filter((e) => e.mediaType === "tv").length,
    watching: all.filter((e) => e.status === "watching").length,
    hours: Math.round(minutes / 60),
    months,
    genres,
    ratings,
    yourAverage,
    tmdbAverage,
    ratingGap: tmdbAverage != null ? yourOnSame - tmdbAverage : null,
    year: {
      year,
      count: thisYear.length,
      hours: Math.round(thisYear.reduce((n, e) => n + minutesWatched(e, get(e)), 0) / 60),
      favourite,
    },
  };
}
