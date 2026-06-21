// Applies one extension detection to the shelf: match it, decide whether to
// save, save a complete entry, and record it in the extension inbox.
import { getDetails, findByImdb, normalizeTitle, titleKey } from "../api/tmdb";
import { jumpTo } from "../shelf/progress";
import { matchDetection, mappingKey } from "./match";
import { addItem, readInbox, setMapping, updateItem, canUndo } from "./inboxStore";

const isAfter = (a, b) =>
  a.season > b.season || (a.season === b.season && a.episode > b.episode);

const baseEntry = (title) => ({
  mediaType: title.mediaType,
  tmdbId: title.id,
  title: title.title,
  posterPath: title.posterPath ?? null,
  status: "want",
  rating: null,
  watchedAt: null,
  progress: null,
});

const safeIso = (v) => {
  const t = new Date(v);
  return (Number.isNaN(t.getTime()) ? new Date() : t).toISOString();
};

// A watched title seen again: movies always count; a show only when this is
// its latest aired episode (otherwise it is an old episode, skipped as before).
function rewatchEntry(d, existing, details) {
  if (d.kind !== "movie") {
    const last = details?.last_episode_to_air;
    if (!last || last.season_number !== d.season || last.episode_number !== d.episode) return null;
  }
  const rewatches = [...(existing.rewatches || []), safeIso(d.watchedAt)];
  return { ...existing, rewatches };
}

// The entry to write for this detection, or null when nothing should change.
// `force` skips the "not ahead of progress / already watched" checks.
function buildEntry(d, title, details, existing, force = false) {
  // A want only adds a missing title; it never changes an existing entry.
  if (d.action === "want") return existing ? null : baseEntry(title);
  if (!force && existing && existing.status === "watched") return rewatchEntry(d, existing, details);
  const entry = { ...(existing || baseEntry(title)) };
  const watchedAt = existing?.watchedAt || new Date(d.watchedAt);
  if (d.kind === "movie") {
    return { ...entry, status: "watched", watchedAt };
  }
  const target = { season: d.season, episode: d.episode };
  if (!force && existing?.progress && !isAfter(target, existing.progress)) return null;
  const { progress, finished } = jumpTo(target, details);
  return {
    ...entry,
    progress,
    status: finished ? "watched" : "watching",
    ...(finished ? { watchedAt } : {}),
  };
}

async function save(d, title, details, shelf, existing, extra = {}, rating = null) {
  const built = buildEntry(d, title, details, existing);
  if (!built) return null;
  const entry = rating == null ? built : { ...built, rating };
  await shelf.restoreEntry(entry);
  return {
    ...extra,
    state: "saved",
    titleKey: titleKey(title),
    title,
    saved: entry,
    before: existing ?? null,
    at: Date.now(),
  };
}

const mediaTypeFor = (d) => {
  if (d.kind === "episode" || d.kind === "tv") return "tv";
  if (d.kind === "movie") return "movie";
  return d.mediaType === "tv" ? "tv" : "movie";
};

const findItem = (id) => readInbox().items.find((i) => i.id === id);

// A rating for something already saved is written to its entry; for something
// still waiting on a match it is kept on the inbox item until confirmMatch.
async function applyRate(d, shelf) {
  const item = findItem(d.ref);
  if (!item) return { result: "skipped" };
  if (item.state === "ambiguous" || item.state === "unmatched") {
    updateItem(item.id, { rating: d.rating });
    return { result: item.state };
  }
  if (item.state !== "saved") return { result: "skipped" };
  const current = shelf.entries.get(item.titleKey) || item.saved;
  const entry = { ...current, rating: d.rating };
  await shelf.restoreEntry(entry);
  updateItem(item.id, { saved: { ...item.saved, rating: d.rating } });
  return { result: "saved" };
}

async function resolveWant(d, type) {
  if (typeof d.tmdbId === "number" && d.mediaType) {
    if (d.mediaType !== type) return { skip: true };
    const details = await getDetails(d.mediaType, d.tmdbId);
    return { title: normalizeTitle(details, d.mediaType) };
  }
  if (d.imdbId) {
    const title = await findByImdb(d.imdbId, type);
    if (title) return { title };
  }
  return {};
}

async function applyWant(d, shelf) {
  const type = mediaTypeFor(d);
  const found = await resolveWant(d, type);
  if (found.skip) return { result: "skipped" };
  if (found.title) {
    const existing = shelf.entries.get(titleKey(found.title));
    const item = await save(d, found.title, null, shelf, existing);
    if (!item) return { result: "skipped" };
    addItem({ id: d.id, detection: d, ...item });
    return { result: "saved" };
  }
  if (typeof d.show !== "string" || d.show.trim() === "") {
    addItem({ id: d.id, detection: d, state: "unmatched", at: Date.now() });
    return { result: "unmatched" };
  }
  // Name lookup reuses the episode/movie matcher; a tv want probes S1E1.
  const probe = { ...d, kind: type === "tv" ? "episode" : "movie", season: 1, episode: 1 };
  return applyMatched(probe, shelf);
}

export async function applyDetection(d, shelf) {
  if (!d.confirmed) return { result: "skipped" };
  if (d.action === "rate") return applyRate(d, shelf);
  if (d.action === "want") return applyWant(d, shelf);
  return applyMatched(d, shelf);
}

async function applyMatched(d, shelf) {
  // A picked id whose type disagrees with the kind is never matched or inboxed.
  if (typeof d.tmdbId === "number" && d.mediaType && d.mediaType !== mediaTypeFor(d)) {
    return { result: "skipped" };
  }
  const m = await matchDetection(d, readInbox().mappings);
  if (m.confidence === "ambiguous") {
    addItem({ id: d.id, detection: d, state: "ambiguous", candidates: m.candidates, at: Date.now() });
    return { result: "ambiguous" };
  }
  if (m.confidence !== "sure") {
    addItem({ id: d.id, detection: d, state: "unmatched", at: Date.now() });
    return { result: "unmatched" };
  }
  const existing = shelf.entries.get(titleKey(m.title));
  const item = await save(d, m.title, m.details, shelf, existing);
  if (!item) return { result: "skipped" };
  addItem({ id: d.id, detection: d, ...item });
  return { result: "saved" };
}

export async function confirmMatch(itemId, title, shelf) {
  const item = findItem(itemId);
  if (!item || (item.state !== "ambiguous" && item.state !== "unmatched")) return { result: "skipped" };
  const d = item.detection;
  // A pick of the wrong type would store a wrong mapping and save the wrong thing.
  if (title.mediaType !== mediaTypeFor(d)) return { result: "skipped" };
  setMapping(mappingKey(d), title.id);
  const details = d.kind === "episode" ? await getDetails("tv", title.id) : null;
  const existing = shelf.entries.get(titleKey(title));
  const saved = await save(d, title, details, shelf, existing, {}, item.rating);
  if (!saved) {
    updateItem(itemId, { state: "dismissed" });
    return { result: "skipped" };
  }
  updateItem(itemId, saved);
  return { result: "saved" };
}

// A correction: always writes, even when behind the current progress.
export async function fixEpisode(itemId, { season, episode }, shelf) {
  const item = findItem(itemId);
  if (!item || item.state === "undone" || !item.title || item.detection.kind !== "episode") return { result: "skipped" };
  const details = await getDetails("tv", item.title.id);
  const d = { ...item.detection, season, episode };
  const existing = shelf.entries.get(item.titleKey);
  const built = buildEntry(d, item.title, details, existing, true);
  // A correction back to "watching" drops any finished date.
  const entry = built.status === "watched" ? built : { ...built, watchedAt: null };
  await shelf.restoreEntry(entry);
  updateItem(itemId, { detection: d, saved: entry });
  return { result: "saved" };
}

export async function undoItem(itemId, shelf) {
  const item = findItem(itemId);
  if (!item) return { ok: false, reason: "missing" };
  const can = canUndo(item, shelf.entries.get(item.titleKey));
  if (!can.ok) return { ok: false, reason: can.reason };
  if (item.before) await shelf.restoreEntry(item.before);
  else await shelf.removeTitle(item.title);
  updateItem(itemId, { state: "undone" });
  return { ok: true };
}
