export function pickTrailer(videos) {
  const yt = ((videos && videos.results) || []).filter(
    (v) => v.site === "YouTube" && v.key
  );
  const found =
    yt.find((v) => v.type === "Trailer" && v.official) ||
    yt.find((v) => v.type === "Trailer") ||
    yt.find((v) => v.type === "Teaser");
  return found ? found.key : null;
}

export function pickProviders(watchProviders, region) {
  const entry = watchProviders && watchProviders.results && watchProviders.results[region];
  if (!entry) return [];
  const seen = new Map();
  [...(entry.flatrate || []), ...(entry.free || []), ...(entry.ads || [])].forEach((p) => {
    if (!seen.has(p.provider_id)) seen.set(p.provider_id, p);
  });
  return [...seen.values()]
    .sort((a, b) => (a.display_priority ?? 0) - (b.display_priority ?? 0))
    .map((p) => ({ id: p.provider_id, name: p.provider_name, logoPath: p.logo_path ?? null }));
}

export function pickRuntimeMinutes(details, mediaType) {
  if (!details) return null;
  if (mediaType === "movie") return details.runtime || null;
  const perEpisode =
    (details.episode_run_time && details.episode_run_time[0]) ||
    (details.last_episode_to_air && details.last_episode_to_air.runtime);
  if (!details.number_of_episodes || !perEpisode) return null;
  return details.number_of_episodes * perEpisode;
}

export function defaultRegion(lang = navigator.language) {
  const m = /-([A-Za-z]{2})$/.exec(lang || "");
  return m ? m[1].toUpperCase() : "US";
}
