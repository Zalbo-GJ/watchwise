import { titleKey } from "../api/tmdb";
import { passesThresholds } from "../recommend/rank";

const WEIGHT = { 5: 1, 4: 0.6 };
const UNRATED = 0.4;
const time = (d) => (d ? new Date(d).getTime() : 0);

// Up to `limit` seeds from someone's shelf: 4-5★ first (best, then newest),
// topped up with recently watched titles when they haven't rated much.
export function seedsFrom(titles, limit = 5) {
  const watched = titles.filter((t) => t.status === "watched");
  const loved = watched
    .filter((t) => t.rating >= 4)
    .sort((a, b) => b.rating - a.rating || time(b.watchedAt) - time(a.watchedAt));
  const rest = watched
    .filter((t) => !t.rating || t.rating >= 3)
    .filter((t) => !loved.includes(t))
    .sort((a, b) => time(b.watchedAt) - time(a.watchedAt));
  return [...loved, ...rest].slice(0, limit).map((t) => ({
    key: `${t.mediaType}_${t.tmdbId}`,
    mediaType: t.mediaType,
    tmdbId: t.tmdbId,
    title: t.title,
    weight: WEIGHT[t.rating] || UNRATED,
  }));
}

function tally(seeds, recsBySeed, side, pool) {
  seeds.forEach((seed) => {
    const seen = new Set();
    (recsBySeed.get(seed.key) || []).forEach((t) => {
      const k = titleKey(t);
      if (seen.has(k)) return;
      seen.add(k);
      if (!pool.has(k)) pool.set(k, { title: t, you: 0, them: 0, youSeed: null, themSeed: null });
      const e = pool.get(k);
      e[side] += seed.weight;
      const best = `${side}Seed`;
      if (!e[best] || seed.weight > e[best].weight) e[best] = seed;
    });
  });
}

// Ranks titles both people would like. Titles reached from both shelves come
// first; single-sided ones fill in behind them. Anything either person has
// watched, or used as a seed, is left out.
export function rankTogether({ mine, theirs, recsBySeed, exclude, type = "all", count = 12 }) {
  const pool = new Map();
  tally(mine, recsBySeed, "you", pool);
  tally(theirs, recsBySeed, "them", pool);
  const seedKeys = new Set([...mine, ...theirs].map((s) => s.key));
  return [...pool.entries()]
    .filter(([k, e]) => !exclude.has(k) && !seedKeys.has(k) && passesThresholds(e.title))
    .filter(([, e]) => type === "all" || e.title.mediaType === type)
    .map(([, e]) => {
      const both = e.you > 0 && e.them > 0;
      const score = (both ? 10 + Math.min(e.you, e.them) * 3 : 0) + e.you + e.them + e.title.voteAverage / 2;
      return { ...e, both, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

// Accepts a pasted profile link or a bare user id.
export function parseFriend(input) {
  const s = (input || "").trim();
  const m = s.match(/\/u\/([A-Za-z0-9_-]{6,128})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{6,128}$/.test(s) ? s : null;
}
