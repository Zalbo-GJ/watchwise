const BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p/";

export class TmdbError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "TmdbError";
    this.status = status;
  }
}

export const titleKey = (t) => `${t.mediaType}_${t.id}`;

export function normalizeTitle(raw, mediaTypeHint) {
  const date = raw.release_date ?? raw.first_air_date ?? "";
  return {
    mediaType: raw.media_type ?? mediaTypeHint,
    id: raw.id,
    title: raw.title ?? raw.name ?? "",
    year: date ? String(date).slice(0, 4) : "",
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    voteAverage: raw.vote_average ?? 0,
    voteCount: raw.vote_count ?? 0,
    genreIds: raw.genre_ids ?? [],
    overview: raw.overview ?? "",
  };
}

export function img(path, size) {
  return path ? `${IMG_BASE}${size}${path}` : null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cacheKey(path, params) {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return `tmdb:${path}?${sorted}`;
}

function readCache(key) {
  try {
    const hit = sessionStorage.getItem(key);
    return hit ? JSON.parse(hit) : null;
  } catch (e) {
    return null;
  }
}

function writeCache(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // storage unavailable or full: skip caching
  }
}

export async function tmdbGet(path, params = {}) {
  const key = cacheKey(path, params);
  const cached = readCache(key);
  if (cached) return cached;

  const query = new URLSearchParams({
    ...params,
    api_key: process.env.REACT_APP_API_KEY,
    language: "en-US",
  });
  const url = `${BASE}${path}?${query}`;

  let res = await fetch(url);
  if (res.status === 429) {
    await sleep(1000);
    res = await fetch(url);
  }
  if (!res.ok) {
    throw new TmdbError(`TMDB request failed (${res.status})`, res.status);
  }
  const data = await res.json();
  writeCache(key, data);
  return data;
}

const normalizeList = (data, hint) =>
  (data.results || []).map((r) => normalizeTitle(r, hint));

export async function searchMulti(query) {
  const data = await tmdbGet("/search/multi", { query, page: 1 });
  return (data.results || [])
    .filter((r) => r.media_type === "movie" || r.media_type === "tv")
    .map((r) => normalizeTitle(r));
}
