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

export async function getTrending() {
  const data = await tmdbGet("/trending/all/day");
  return normalizeList({
    results: (data.results || []).filter(
      (r) => r.media_type === "movie" || r.media_type === "tv"
    ),
  });
}

export async function getPopular(mediaType, page = 1) {
  return normalizeList(await tmdbGet(`/${mediaType}/popular`, { page }), mediaType);
}

export async function getUpcoming() {
  return normalizeList(await tmdbGet("/movie/upcoming", { page: 1 }), "movie");
}

export async function getRecommendations(mediaType, id, page = 1) {
  return normalizeList(
    await tmdbGet(`/${mediaType}/${id}/recommendations`, { page }),
    mediaType
  );
}

export async function getSimilar(mediaType, id, page = 1) {
  return normalizeList(await tmdbGet(`/${mediaType}/${id}/similar`, { page }), mediaType);
}

export async function discover(mediaType, params = {}) {
  return normalizeList(await tmdbGet(`/discover/${mediaType}`, params), mediaType);
}

export function getDetails(mediaType, id) {
  return tmdbGet(`/${mediaType}/${id}`, {
    append_to_response: "credits,similar,videos,watch/providers",
  });
}

export async function getProviderList(mediaType, region) {
  const data = await tmdbGet(`/watch/providers/${mediaType}`, { watch_region: region });
  return (data.results || []).map((p) => ({
    id: p.provider_id,
    name: p.provider_name,
    logoPath: p.logo_path ?? null,
    priority: p.display_priority ?? 0,
  }));
}

export async function searchKeywordId(query) {
  const data = await tmdbGet("/search/keyword", { query, page: 1 });
  return data.results && data.results.length ? data.results[0].id : null;
}

// Looks up an IMDb id ("tt0133093") and returns the TMDB title, if any.
export async function findByImdb(imdbId, preferType) {
  const data = await tmdbGet(`/find/${imdbId}`, { external_source: "imdb_id" });
  const movie = (data.movie_results || [])[0];
  const tv = (data.tv_results || [])[0];
  const pick = preferType === "tv" ? tv || movie : movie || tv;
  if (!pick) return null;
  return normalizeTitle(pick, pick === tv ? "tv" : "movie");
}

export async function searchMovie(query, year) {
  const params = { query, page: 1 };
  if (year) params.year = year;
  return normalizeList(await tmdbGet("/search/movie", params), "movie");
}

export async function searchTv(query, year) {
  const params = { query, page: 1 };
  if (year) params.first_air_date_year = year;
  return normalizeList(await tmdbGet("/search/tv", params), "tv");
}

export async function getGenres(mediaType) {
  const data = await tmdbGet(`/genre/${mediaType}/list`);
  return (data.genres || []).map((g) => ({ id: g.id, name: g.name }));
}

// Discover with paging info, for filtered browsing.
export async function discoverPage(mediaType, params = {}) {
  const data = await tmdbGet(`/discover/${mediaType}`, params);
  return {
    results: normalizeList(data, mediaType),
    totalPages: Math.min(data.total_pages || 1, 500),
    totalResults: data.total_results || 0,
  };
}
