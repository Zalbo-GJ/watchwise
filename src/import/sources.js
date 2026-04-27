import { parseCsvObjects } from "./csv";

// Turns Letterboxd and IMDb export files into "candidates": what you watched
// or want to watch, before it's matched to a TMDB title.

const IMDB_MOVIE = ["movie", "tv movie", "tvmovie", "short", "tvshort", "tv short", "video"];
const IMDB_TV = ["tv series", "tvseries", "tv mini series", "tvminiseries", "tv mini-series"];

const date = (s) => {
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T12:00:00` : s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const validDate = (s) => {
  const d = s ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
const num = (s) => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};
const stars = (n) => (n == null || n <= 0 ? null : Math.min(5, Math.max(1, Math.round(n))));

export function detectSource(headers) {
  if (headers.includes("Const")) return "imdb";
  if (headers.includes("Letterboxd URI") && headers.includes("Name")) return "letterboxd";
  if (headers.length === 2 && headers[0] === "Title" && headers[1] === "Date") return "netflix";
  return null;
}

const SEASON_PART = /^(Season|Series|Part|Volume|Chapter) (\d+)$/i;
const ONE_SEASON = /^(Limited Series|Miniseries|Collection)$/i;

// Netflix viewing history is one row per episode ("Show: Season 2: Episode")
// with no episode numbers. Rows collapse into one candidate per show; the
// episode is the count of distinct episode names in the highest season.
// Netflix writes dates in the account's locale (dd/mm/yy or mm/dd/yy). The
// order is worked out once per file: a part above 12 settles it, and an
// ambiguous file is read month-first.
const slashParts = (v) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec((v || "").trim());
  return m ? [parseInt(m[1], 10), parseInt(m[2], 10), m[3]] : null;
};
const dateOrder = (rows) => {
  let dayFirst = false;
  rows.forEach((r) => {
    const p = slashParts(r.Date);
    if (p && p[0] > 12) dayFirst = true;
  });
  return dayFirst;
};
const netflixDate = (v, dayFirst) => {
  const p = slashParts(v);
  if (!p) return null;
  const [a, b, y] = p;
  const [day, month] = dayFirst ? [a, b] : [b, a];
  const year = y.length === 2 ? 2000 + parseInt(y, 10) : parseInt(y, 10);
  const d = new Date(year, month - 1, day, 12);
  return d.getMonth() === month - 1 && d.getDate() === day ? d : null;
};

function fromNetflix(rows) {
  const dayFirst = dateOrder(rows);
  const shows = new Map();
  const movies = [];
  let skipped = 0;
  rows.forEach((r) => {
    const title = (r.Title || "").trim();
    if (!title) {
      skipped += 1;
      return;
    }
    const parts = title.split(": ");
    let at = -1;
    let season = 0;
    for (let i = 1; i < parts.length; i += 1) {
      const m = SEASON_PART.exec(parts[i]);
      if (m || ONE_SEASON.test(parts[i])) {
        at = i;
        season = m ? parseInt(m[2], 10) : 1;
        break;
      }
    }
    if (at < 0) {
      movies.push({
        source: "netflix", id: `movie:${title}`, name: title, year: "", mediaType: "movie",
        status: "watched", rating: null, watchedAt: netflixDate(r.Date, dayFirst),
      });
      return;
    }
    const name = parts.slice(0, at).join(": ");
    const cur = shows.get(name) || { seasons: new Map(), watchedAt: null };
    const eps = cur.seasons.get(season) || new Set();
    eps.add(parts.slice(at + 1).join(": "));
    cur.seasons.set(season, eps);
    cur.watchedAt = later(cur.watchedAt, netflixDate(r.Date, dayFirst));
    shows.set(name, cur);
  });
  const tv = [...shows].map(([name, v]) => {
    const season = Math.max(...v.seasons.keys());
    return {
      source: "netflix", id: `tv:${name}`, name, year: "", mediaType: "tv", status: "watched",
      rating: null, watchedAt: v.watchedAt, progress: { season, episode: v.seasons.get(season).size },
    };
  });
  return { candidates: [...tv, ...movies], skipped };
}
