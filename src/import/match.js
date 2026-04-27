import { findByImdb, searchMovie, searchTv, getDetails, titleKey } from "../api/tmdb";
import { jumpTo } from "../shelf/progress";

const LIMIT = 4;

const clean = (s) =>
  (s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Letterboxd only gives a name and year. Accept a search result when the year
// is within one of the export's (release dates differ by country) and prefer
// an exact name match.
export function pickLetterboxdMatch(candidate, results) {
  const year = parseInt(candidate.year, 10);
  const near = results.filter((t) => {
    const y = parseInt(t.year, 10);
    return !year || (y && Math.abs(y - year) <= 1);
  });
  const name = clean(candidate.name);
  return near.find((t) => clean(t.title) === name) || (year ? near[0] : null) || null;
}

async function matchOne(c) {
  if (c.tmdbId) return { mediaType: c.mediaType, id: c.tmdbId, title: c.name, posterPath: null };
  if (c.mediaType === "tv") {
    const results = await searchTv(c.name, c.year);
    const name = clean(c.name);
    return results.find((t) => clean(t.title) === name) || results[0] || null;
  }
  if (c.source === "imdb") return findByImdb(c.imdbId, c.mediaType);
  const results = await searchMovie(c.name, c.year);
  return pickLetterboxdMatch(c, results);
}

// Matches every candidate, a few at a time, calling onProgress(done, total).
// Returns matched entries (one per TMDB title) and the ones it couldn't place.
export async function matchAll(candidates, onProgress = () => {}, isCancelled = () => false) {
  const queue = candidates.map((c, i) => [c, i]);
  const found = new Array(candidates.length).fill(undefined);
  let done = 0;
  const worker = async () => {
    while (queue.length && !isCancelled()) {
      const [c, i] = queue.shift();
      try {
        found[i] = await matchOne(c);
      } catch (e) {
        found[i] = null;
      }
      done += 1;
      onProgress(done, candidates.length);
    }
  };
  await Promise.all(Array.from({ length: LIMIT }, worker));

  const byKey = new Map();
  const unmatched = [];
  candidates.forEach((c, i) => {
    const t = found[i];
    if (!t) {
      unmatched.push(c);
      return;
    }
    const key = titleKey(t);
    const cur = byKey.get(key);
    if (!cur || (c.status === "watched" && cur.candidate.status !== "watched") || (c.rating && !cur.candidate.rating)) {
      byKey.set(key, { title: t, candidate: c });
    }
  });
  return { matched: [...byKey.values()], unmatched };
}

// The shelf entry an import adds for a matched title. TMDB details are fetched
// for TV titles with progress (the last episode of an ended show is "watched",
// anything earlier "watching") and for titles with no poster yet (Trakt gives
// only ids and names).
export async function toEntry({ title, candidate }) {
  const progress = title.mediaType === "tv" && candidate.progress ? candidate.progress : null;
  let status = candidate.status;
  let posterPath = title.posterPath ?? null;
  let year = title.year || candidate.year || "";
  if (progress || !posterPath) {
    try {
      const details = await getDetails(title.mediaType, title.id);
      if (!posterPath) posterPath = (details && details.poster_path) || null;
      const d = details && (details.release_date || details.first_air_date);
      if (!year && d) year = String(d).slice(0, 4);
      if (progress) status = jumpTo(progress, details).finished ? "watched" : "watching";
    } catch (e) {
      if (progress) status = "watching";
    }
  }
  return {
    mediaType: title.mediaType,
    tmdbId: title.id,
    title: title.title,
    year,
    posterPath,
    status,
    rating: candidate.rating ?? null,
    watchedAt: status === "watched" ? candidate.watchedAt || null : null,
    progress: progress ? { season: progress.season, episode: progress.episode } : null,
  };
}

// toEntry for many matches, a few at a time.
export async function toEntries(matches) {
  const out = new Array(matches.length);
  const queue = matches.map((m, i) => [m, i]);
  const worker = async () => {
    while (queue.length) {
      const [m, i] = queue.shift();
      out[i] = await toEntry(m);
    }
  };
  await Promise.all(Array.from({ length: LIMIT }, worker));
  return out;
}
