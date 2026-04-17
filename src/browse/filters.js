// Browse filters live in the URL (?sort=top&genres=28,12&rating=7...), so a
// filtered page can be bookmarked or shared.

export const SORTS = [
  ["popular", "Most popular"],
  ["top", "Highest rated"],
  ["new", "Newest"],
  ["votes", "Most voted"],
];

export const RATINGS = [0, 6, 7, 8];

export const RUNTIMES = {
  movie: [["", "Any length"], ["short", "Under 90 min"], ["mid", "90–120 min"], ["long", "Over 2 hours"]],
  tv: [["", "Any length"], ["short", "Under 30 min"], ["mid", "30–60 min"], ["long", "Over an hour"]],
};
const RUNTIME_RANGES = {
  movie: { short: [0, 89], mid: [90, 120], long: [121, null] },
  tv: { short: [0, 29], mid: [30, 60], long: [61, null] },
};

export const LANGUAGES = [
  ["", "Any language"], ["en", "English"], ["ko", "Korean"], ["ja", "Japanese"], ["es", "Spanish"],
  ["fr", "French"], ["hi", "Hindi"], ["it", "Italian"], ["de", "German"], ["zh", "Chinese"],
  ["tr", "Turkish"], ["pt", "Portuguese"], ["sv", "Swedish"], ["da", "Danish"],
];

export const DEFAULTS = {
  sort: "popular",
  genres: [],
  rating: 0,
  from: "",
  to: "",
  runtime: "",
  lang: "",
  services: false,
  hideWatched: false,
  page: 1,
};

const year = (v) => (/^\d{4}$/.test(v || "") ? v : "");

export function parseFilters(params) {
  const sort = params.get("sort");
  const rating = Number(params.get("rating"));
  const runtime = params.get("runtime");
  const lang = params.get("lang");
  const page = parseInt(params.get("page"), 10);
  return {
    sort: SORTS.some(([v]) => v === sort) ? sort : DEFAULTS.sort,
    genres: (params.get("genres") || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0),
    rating: RATINGS.includes(rating) ? rating : 0,
    from: year(params.get("from")),
    to: year(params.get("to")),
    runtime: ["short", "mid", "long"].includes(runtime) ? runtime : "",
    lang: LANGUAGES.some(([v]) => v === lang) ? lang : "",
    services: params.get("services") === "1",
    hideWatched: params.get("hide") === "watched",
    page: Number.isInteger(page) && page > 1 ? Math.min(page, 500) : 1,
  };
}

export function toParams(f) {
  const p = new URLSearchParams();
  if (f.sort !== DEFAULTS.sort) p.set("sort", f.sort);
  if (f.genres.length) p.set("genres", f.genres.join(","));
  if (f.rating) p.set("rating", String(f.rating));
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (f.runtime) p.set("runtime", f.runtime);
  if (f.lang) p.set("lang", f.lang);
  if (f.services) p.set("services", "1");
  if (f.hideWatched) p.set("hide", "watched");
  if (f.page > 1) p.set("page", String(f.page));
  return p;
}

// Filters that change which titles TMDB returns (sort and paging aside).
export function activeCount(f) {
  return (
    (f.genres.length ? 1 : 0) + (f.rating ? 1 : 0) + (f.from || f.to ? 1 : 0) + (f.runtime ? 1 : 0) +
    (f.lang ? 1 : 0) + (f.services ? 1 : 0) + (f.hideWatched ? 1 : 0)
  );
}

export const isPlainPopular = (f) =>
  f.sort === "popular" && !f.genres.length && !f.rating && !f.from && !f.to && !f.runtime && !f.lang && !f.services;

// Builds the /discover query for these filters.
export function toDiscover(mediaType, f, { providers = [], region = "US", today = new Date() } = {}) {
  const tv = mediaType === "tv";
  const dateKey = tv ? "first_air_date" : "primary_release_date";
  const todayStr = today.toISOString().slice(0, 10);
  const q = { page: f.page, include_adult: false };

  q.sort_by = {
    popular: "popularity.desc",
    top: "vote_average.desc",
    new: `${dateKey}.desc`,
    votes: "vote_count.desc",
  }[f.sort];
  // Keep obscure titles with a handful of votes out of rating-based views.
  if (f.sort === "top") q["vote_count.gte"] = tv ? 200 : 500;
  else if (f.rating) q["vote_count.gte"] = 50;
  if (f.sort === "new") q[`${dateKey}.lte`] = todayStr;

  if (f.genres.length) q.with_genres = f.genres.join(",");
  if (f.rating) q["vote_average.gte"] = f.rating;
  if (f.from) q[`${dateKey}.gte`] = `${f.from}-01-01`;
  if (f.to) q[`${dateKey}.lte`] = `${f.to}-12-31` < todayStr || f.sort !== "new" ? `${f.to}-12-31` : todayStr;
  if (f.runtime) {
    const [min, max] = RUNTIME_RANGES[mediaType][f.runtime];
    if (min) q["with_runtime.gte"] = min;
    if (max != null) q["with_runtime.lte"] = max;
  }
  if (f.lang) q.with_original_language = f.lang;
  if (f.services && providers.length) {
    q.with_watch_providers = providers.join("|");
    q.watch_region = region;
    q.with_watch_monetization_types = "flatrate";
  }
  return q;
}
