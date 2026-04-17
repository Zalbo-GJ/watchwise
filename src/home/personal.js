import { discover, getRecommendations, titleKey } from "../api/tmdb";

const time = (d) => (d ? new Date(d).getTime() : 0);

// Your most recent 4-5 star titles, newest first, used as seeds for rows.
export function topRatedSeeds(entries, limit = 2) {
  return [...entries.values()]
    .filter((e) => e.rating >= 4)
    .sort((a, b) => b.rating - a.rating || time(b.watchedAt || b.updatedAt) - time(a.watchedAt || a.updatedAt))
    .slice(0, limit);
}

// Drops titles already on your shelf or ones you said "Not this" to.
export function freshOnly(titles, entries, dismissed) {
  return titles.filter((t) => {
    const key = titleKey(t);
    return !entries.has(key) && !dismissed.has(key);
  });
}

export async function becauseYouRated(seed) {
  return getRecommendations(seed.mediaType, seed.tmdbId);
}

const today = () => new Date().toISOString().slice(0, 10);

// Recent releases that stream on your services in your region, newest first.
export async function newOnServices({ providers, region }) {
  if (!providers || !providers.length) return [];
  const shared = {
    with_watch_providers: providers.join("|"),
    watch_region: region,
    with_watch_monetization_types: "flatrate",
    "vote_count.gte": 10,
  };
  const [movies, shows] = await Promise.all([
    discover("movie", { ...shared, sort_by: "primary_release_date.desc", "primary_release_date.lte": today() }),
    discover("tv", { ...shared, sort_by: "first_air_date.desc", "first_air_date.lte": today() }),
  ]);
  const out = [];
  for (let i = 0; i < Math.max(movies.length, shows.length); i += 1) {
    if (movies[i]) out.push(movies[i]);
    if (shows[i]) out.push(shows[i]);
  }
  return out;
}
