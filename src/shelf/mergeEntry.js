const RANK = { want: 1, watching: 2, watched: 3 };

const rank = (e) => RANK[e.status] || 0;

// Compares two progress values; null counts as behind any real progress.
function compareProgress(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  if (a.season !== b.season) return a.season - b.season;
  return a.episode - b.episode;
}

// Decides which entry to write when a guest copy meets an account copy.
// Returns the entry to write, or null when the account copy should stay.
export function pickFurther(remote, local) {
  if (!remote) return local;
  const byStatus = rank(local) - rank(remote);
  const cmp = byStatus || compareProgress(local.progress, remote.progress);
  const merged = [...new Set([...(remote.rewatches || []), ...(local.rewatches || [])])].sort();
  if (cmp <= 0) {
    // The account copy stays, but guest rewatches it lacks are kept.
    return merged.length === (remote.rewatches || []).length ? null : { ...remote, rewatches: merged };
  }
  return {
    ...local,
    ...(merged.length ? { rewatches: merged } : {}),
    rating: local.rating ?? remote.rating ?? null,
    watchedAt: local.watchedAt ?? remote.watchedAt ?? null,
    progress:
      local.progress ?? (byStatus === 0 ? remote.progress ?? null : null),
  };
}
