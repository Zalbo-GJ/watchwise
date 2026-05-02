import { titleKey } from "../api/tmdb";

const MIN_RATING = 6.3;
const MIN_VOTES = { movie: 200, tv: 100 };
const SEED_FACTOR = 3;
const GENRE_FACTOR = 1.5;
const MAX_GENRE_MATCHES = 2;

export function passesThresholds(t) {
  return t.voteAverage >= MIN_RATING && t.voteCount >= MIN_VOTES[t.mediaType];
}

export function sessionBlockedGenres(rejected) {
  const counts = new Map();
  for (const t of rejected) {
    for (const g of new Set(t.genreIds)) counts.set(g, (counts.get(g) || 0) + 1);
  }
  return [...counts].filter(([, c]) => c >= 3).map(([g]) => g);
}

export function rankCandidates({
  seeds,
  recsBySeed,
  discovered,
  exclude,
  moodByType,
  extraBlockedGenres,
}) {
  const seedKeys = new Set(seeds.map((s) => titleKey(s.title)));
  const pool = new Map(); // key -> { title, seedSum, best, order }
  let order = 0;
  const entry = (t) => {
    const k = titleKey(t);
    if (!pool.has(k)) pool.set(k, { title: t, seedSum: 0, best: null, order: order++ });
    return pool.get(k);
  };

  for (const seed of seeds) {
    const recs = recsBySeed.get(titleKey(seed.title)) || [];
    const seen = new Set();
    for (const t of recs) {
      const k = titleKey(t);
      if (seen.has(k)) continue; // a seed counts once per candidate
      seen.add(k);
      const e = entry(t);
      e.seedSum += seed.weight;
      if (!e.best || seed.weight > e.best.weight) e.best = seed;
    }
  }
  for (const t of discovered) entry(t);

  const results = [];
  for (const [k, e] of pool) {
    const t = e.title;
    if (exclude.has(k) || seedKeys.has(k) || !passesThresholds(t)) continue;
    const mood = moodByType[t.mediaType] || { boost: [], block: [] };
    if (t.genreIds.some((g) => mood.block.includes(g) || extraBlockedGenres.includes(g))) continue;
    const matches = Math.min(
      t.genreIds.filter((g) => mood.boost.includes(g)).length,
      MAX_GENRE_MATCHES
    );
    const score = SEED_FACTOR * e.seedSum + GENRE_FACTOR * matches + t.voteAverage / 2;
    const reason = e.best ? { kind: "seed", seed: e.best.title } : { kind: "mood" };
    results.push({ ...t, score, reason, order: e.order });
  }
  results.sort((a, b) => b.score - a.score || b.voteAverage - a.voteAverage || a.order - b.order);
  return results.map(({ order: _o, ...r }) => r);
}
