import {
  titleKey,
  getRecommendations,
  getSimilar,
  discover,
  getDetails,
  searchKeywordId,
} from "../api/tmdb";
import { pickProviders, pickTrailer, pickRuntimeMinutes } from "../api/tmdbHelpers";
import { mergeMoods } from "./moods";
import { rankCandidates } from "./rank";

const MIN_POOL = 15;
const THIN_RECS = 5;
const BATCH = 5;
const SHORT_MOVIE = 120;
const SHORT_TV = 960;
const DISCOVER_MIN_VOTES = { movie: 200, tv: 100 };

async function fetchSeedRecs(seed) {
  const { mediaType, id } = seed.title;
  const [p1, p2] = await Promise.all([
    getRecommendations(mediaType, id, 1),
    getRecommendations(mediaType, id, 2),
  ]);
  const recs = [...p1, ...p2];
  if (p1.length < THIN_RECS) recs.push(...(await getSimilar(mediaType, id, 1)));
  return recs;
}

async function discoverFor(mediaType, mood) {
  const params = {
    "vote_count.gte": DISCOVER_MIN_VOTES[mediaType],
    "vote_average.gte": 6.3,
    sort_by: "popularity.desc",
  };
  if (mood.boost.length) params.with_genres = mood.boost.join("|");
  if (mood.block.length) params.without_genres = mood.block.join(",");
  if (mood.keywords.length) {
    const ids = await Promise.all(
      mood.keywords.map((k) => searchKeywordId(k).catch(() => null))
    );
    const found = ids.filter((x) => x != null);
    if (found.length) params.with_keywords = found.join("|");
  }
  return discover(mediaType, params);
}

export async function buildPool({
  seeds,
  moodIds,
  type,
  exclude,
  extraBlockedGenres = [],
}) {
  const unique = [];
  const seenSeeds = new Set();
  for (const s of seeds) {
    const k = titleKey(s.title);
    if (!seenSeeds.has(k)) {
      seenSeeds.add(k);
      unique.push(s);
    }
  }

  const allowed = type === "either" ? ["movie", "tv"] : [type];
  const moodByType = {
    movie: mergeMoods(moodIds, "movie"),
    tv: mergeMoods(moodIds, "tv"),
  };

  const eligible = unique.filter((s) => allowed.includes(s.title.mediaType));
  const settled = await Promise.allSettled(eligible.map(fetchSeedRecs));
  const recsBySeed = new Map();
  let lastError = null;
  let seedsOk = 0;
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") {
      seedsOk++;
      recsBySeed.set(titleKey(eligible[i].title), r.value);
    } else {
      lastError = r.reason;
    }
  });

  const rank = (discovered) =>
    rankCandidates({
      seeds: unique,
      recsBySeed,
      discovered,
      exclude,
      moodByType,
      extraBlockedGenres,
    });

  let ranked = rank([]);
  if (ranked.length >= MIN_POOL) return ranked;

  const found = await Promise.allSettled(allowed.map((t) => discoverFor(t, moodByType[t])));
  const discovered = [];
  let discoverOk = 0;
  for (const r of found) {
    if (r.status === "fulfilled") {
      discoverOk++;
      discovered.push(...r.value);
    } else {
      lastError = r.reason;
    }
  }
  if (seedsOk === 0 && discoverOk === 0 && lastError) throw lastError;
  ranked = rank(discovered);
  return ranked;
}

function passesTime(pick, time) {
  if (time !== "short") return true;
  if (pick.runtime == null) return false;
  return pick.runtime <= (pick.mediaType === "movie" ? SHORT_MOVIE : SHORT_TV);
}

function passesProviders(pick, selected) {
  if (!selected || selected.length === 0) return true;
  return pick.providers.some((p) => selected.includes(p.id));
}

export async function takePicks(pool, { time, providers, region, count = 10, skip }) {
  const picks = [];
  const used = new Set();
  const candidates = pool.filter((c) => !skip.has(titleKey(c)));

  for (let i = 0; i < candidates.length && picks.length < count; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    const results = await Promise.allSettled(
      batch.map((c) => getDetails(c.mediaType, c.id))
    );
    for (let j = 0; j < batch.length; j++) {
      const c = batch[j];
      if (picks.length >= count) break; // surplus stays unused for later shuffles
      used.add(titleKey(c));
      if (results[j].status !== "fulfilled") continue;
      const d = results[j].value;
      const pick = {
        ...c,
        providers: pickProviders(d["watch/providers"], region),
        trailerKey: pickTrailer(d.videos),
        runtime: pickRuntimeMinutes(d, c.mediaType),
      };
      if (passesTime(pick, time) && passesProviders(pick, providers)) picks.push(pick);
    }
  }
  return { picks, used };
}
