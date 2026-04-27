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

function fromImdb(row) {
  const type = (row["Title Type"] || "").toLowerCase();
  const mediaType = IMDB_MOVIE.includes(type) ? "movie" : IMDB_TV.includes(type) ? "tv" : null;
  if (!mediaType || !/^tt\d+$/.test(row.Const)) return null;
  const rating = num(row["Your Rating"]);
  const rated = rating != null && rating > 0;
  return {
    source: "imdb",
    id: row.Const,
    imdbId: row.Const,
    name: row.Title || row["Original Title"] || row.Const,
    year: row.Year || "",
    mediaType,
    status: rated ? "watched" : "want",
    rating: rated ? stars(rating / 2) : null,
    watchedAt: rated ? date(row["Date Rated"]) : null,
  };
}

function fromLetterboxd(row, fileName) {
  if (!row.Name) return null;
  const watchlist = /watchlist/i.test(fileName);
  const watched = row["Watched Date"] || (!watchlist && row.Date);
  return {
    source: "letterboxd",
    id: row["Letterboxd URI"] || `${row.Name} (${row.Year})`,
    name: row.Name,
    year: row.Year || "",
    mediaType: "movie",
    status: watchlist ? "want" : "watched",
    rating: watchlist ? null : stars(num(row.Rating)),
    watchedAt: watchlist ? null : date(watched),
  };
}

const TRAKT_FILE = /^(watched-(movies|shows)|ratings-(movies|shows)|watchlist.*)\.json$/i;

function fromTrakt(fileName, text) {
  let items;
  try {
    items = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!Array.isArray(items)) return null;
  const watchlist = /^watchlist/i.test(fileName);
  const candidates = [];
  let skipped = 0;
  items.forEach((it) => {
    const mediaType = it.movie ? "movie" : it.show ? "tv" : null;
    const t = mediaType && (it.movie || it.show);
    const tmdbId = t && t.ids && t.ids.tmdb;
    if (!tmdbId) {
      skipped += 1;
      return;
    }
    const c = {
      source: "trakt",
      id: `${mediaType}:${tmdbId}`,
      tmdbId,
      name: t.title || String(tmdbId),
      year: t.year ? String(t.year) : "",
      mediaType,
      status: watchlist ? "want" : "watched",
      rating: watchlist ? null : stars(num(it.rating) != null ? num(it.rating) / 2 : null),
      watchedAt: watchlist ? null : validDate(it.last_watched_at || it.rated_at),
    };
    if (mediaType === "tv" && !watchlist && Array.isArray(it.seasons)) {
      let best = null;
      it.seasons.forEach((s) =>
        (s.episodes || []).forEach((e) => {
          if (!best || s.number > best.season || (s.number === best.season && e.number > best.episode)) {
            best = { season: s.number, episode: e.number };
          }
        }),
      );
      if (best) c.progress = best;
    }
    candidates.push(c);
  });
  return { fileName, source: "trakt", candidates, skipped };
}

// Reads one file. Returns what it found, or why it was skipped.
export function readExport(fileName, text) {
  if (TRAKT_FILE.test(fileName)) {
    const t = fromTrakt(fileName, text);
    return t || { fileName, source: null, candidates: [], skipped: 0 };
  }
  const { headers, rows } = parseCsvObjects(text);
  const source = detectSource(headers);
  if (!source) return { fileName, source: null, candidates: [], skipped: 0 };
  if (source === "netflix") return { fileName, source, ...fromNetflix(rows) };
  const make = source === "imdb" ? fromImdb : (r) => fromLetterboxd(r, fileName);
  const candidates = [];
  let skipped = 0;
  rows.forEach((r) => {
    const c = make(r);
    if (c) candidates.push(c);
    else skipped += 1;
  });
  return { fileName, source, candidates, skipped };
}

const RANK = { want: 0, watching: 1, watched: 2 };
const later = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

// Merges the same title seen in several files (e.g. Letterboxd watched.csv,
// ratings.csv and diary.csv): watched beats want, a rating is kept, and the
// latest watch date wins.
export function mergeCandidates(list) {
  const byId = new Map();
  list.forEach((c) => {
    const key = `${c.source}:${c.id}`;
    const cur = byId.get(key);
    if (!cur) {
      byId.set(key, { ...c });
      return;
    }
    if (RANK[c.status] > RANK[cur.status]) cur.status = c.status;
    if (c.rating != null) cur.rating = c.rating;
    cur.watchedAt = later(cur.watchedAt, c.watchedAt);
    const p = c.progress;
    const q = cur.progress;
    if (p && (!q || p.season > q.season || (p.season === q.season && p.episode > q.episode))) cur.progress = p;
  });
  return [...byId.values()].map((c) =>
    c.status === "want" ? { ...c, rating: null, watchedAt: null } : c,
  );
}
