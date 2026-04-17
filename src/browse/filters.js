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
