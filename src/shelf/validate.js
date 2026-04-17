const STATUSES = ["want", "watching", "watched"];
const MEDIA_TYPES = ["movie", "tv"];

export function validateEntry(entry) {
  if (!STATUSES.includes(entry.status)) {
    throw new Error(`Invalid status: ${entry.status}`);
  }
  if (!MEDIA_TYPES.includes(entry.mediaType)) {
    throw new Error(`Invalid mediaType: ${entry.mediaType}`);
  }
  const r = entry.rating;
  if (r != null && !(Number.isInteger(r) && r >= 1 && r <= 5)) {
    throw new Error(`Invalid rating: ${r}`);
  }
  const rw = entry.rewatches;
  if (rw != null && !(Array.isArray(rw) && rw.every((x) => typeof x === "string"))) {
    throw new Error("Invalid rewatches");
  }
  return entry;
}
