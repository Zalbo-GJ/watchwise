import { searchTv, searchMovie, getDetails, normalizeTitle } from "../api/tmdb";
import { airedInSeason } from "../shelf/progress";

export function normalizeName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "");
}

export const mappingKey = (d) => `${d.site}|${d.kind}|${normalizeName(d.show)}`;

const NONE = { confidence: "none" };

// An episode must exist among the aired ones; films have nothing to check.
const episodeExists = (d, details) =>
  d.episode <= airedInSeason(details, d.season);

async function confirm(d, title) {
  if (d.kind === "movie") return { confidence: "sure", title };
  let details;
  try {
    details = await getDetails("tv", title.id);
  } catch (e) {
    return NONE;
  }
  if (!episodeExists(d, details)) return NONE;
  return { confidence: "sure", title, details };
}

async function fromMapping(d, id) {
  const type = d.kind === "movie" ? "movie" : "tv";
  let details;
  try {
    details = await getDetails(type, id);
  } catch (e) {
    return NONE;
  }
  if (d.kind === "episode" && !episodeExists(d, details)) return NONE;
  const title = normalizeTitle(details, type);
  return d.kind === "movie"
    ? { confidence: "sure", title }
    : { confidence: "sure", title, details };
}

export async function matchDetection(d, mappings = {}) {
  if (typeof d.tmdbId === "number" && d.mediaType) {
    const agrees = d.kind === "movie" ? d.mediaType === "movie" : d.mediaType === "tv";
    return agrees ? fromMapping(d, d.tmdbId) : NONE;
  }
  const mapped = mappings[mappingKey(d)];
  if (mapped) return fromMapping(d, mapped);

  const year = d.year || undefined;
  const results =
    d.kind === "movie" ? await searchMovie(d.show, year) : await searchTv(d.show, year);
  if (!results.length) return NONE;

  const name = normalizeName(d.show);
  let exact = results.filter((r) => normalizeName(r.title) === name);
  if (d.year) {
    exact = exact.filter((r) => Math.abs(Number(r.year) - d.year) <= 1);
  }

  if (exact.length === 1) return confirm(d, exact[0]);
  if (exact.length > 1) return { confidence: "ambiguous", candidates: exact };
  return { confidence: "ambiguous", candidates: results };
}
