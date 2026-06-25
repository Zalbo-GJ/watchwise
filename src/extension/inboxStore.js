// What the browser extension saved, kept in this browser's localStorage so the
// "Added by the extension" panel can offer Undo. Every read and write is
// wrapped so blocked storage degrades to an in-memory copy.
export const STORAGE_KEY = "watchwise.extensionInbox.v1";

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SAVED_PER_TITLE = 10;
const MAX_PROCESSED = 200;

const blank = () => ({ items: [], mappings: {}, processed: [], seen: false });
let memory = null;
const listeners = new Set();

// Drop stale items and cap saved items per title (oldest dropped).
function prune(data) {
  const cutoff = Date.now() - MAX_AGE_MS;
  const fresh = data.items.filter((i) => (i.at || 0) >= cutoff);
  const savedByKey = {};
  fresh
    .filter((i) => i.state === "saved" && i.titleKey)
    .sort((a, b) => b.at - a.at)
    .forEach((i) => {
      (savedByKey[i.titleKey] = savedByKey[i.titleKey] || []).push(i.id);
    });
  const drop = new Set();
  Object.values(savedByKey).forEach((ids) => ids.slice(MAX_SAVED_PER_TITLE).forEach((id) => drop.add(id)));
  return { ...data, items: fresh.filter((i) => !drop.has(i.id)) };
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

// Corrupt stored data falls back to defaults field by field.
function coerce(parsed) {
  const b = blank();
  if (!isObj(parsed)) return b;
  return {
    items: Array.isArray(parsed.items) ? parsed.items.filter(isObj) : b.items,
    mappings: isObj(parsed.mappings) ? parsed.mappings : b.mappings,
    processed: Array.isArray(parsed.processed) ? parsed.processed : b.processed,
    seen: !!parsed.seen,
  };
}

function load() {
  if (memory) return memory;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    memory = raw ? coerce(JSON.parse(raw)) : blank();
  } catch (e) {
    memory = blank();
  }
  return memory;
}

// Mutators start from the latest stored state, so another tab's writes are
// never overwritten or missed. If storage is unreadable, keep the memory copy.
function loadFresh() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    memory = raw ? coerce(JSON.parse(raw)) : blank();
  } catch (e) {
    memory = memory || blank();
  }
  return memory;
}

function persist(next) {
  memory = prune(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch (e) {
    // storage full or blocked: keep the in-memory copy for this session
  }
  listeners.forEach((fn) => fn());
}

export function readInbox() {
  const d = prune(load());
  return { items: d.items, mappings: d.mappings, processed: d.processed, seen: !!d.seen };
}

export function addItem(item) {
  const d = loadFresh();
  persist({ ...d, items: [...d.items.filter((i) => i.id !== item.id), item] });
}

export function updateItem(id, partial) {
  const d = loadFresh();
  persist({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...partial } : i)) });
}

export function setMapping(key, tmdbId) {
  const d = loadFresh();
  persist({ ...d, mappings: { ...d.mappings, [key]: tmdbId } });
}

export function markProcessed(id) {
  const d = loadFresh();
  if (d.processed.includes(id)) return false;
  persist({ ...d, processed: [...d.processed, id].slice(-MAX_PROCESSED) });
  return true;
}

// Release a claim made by markProcessed (e.g. when applying failed and the
// extension should be able to retry the item).
export function unmarkProcessed(id) {
  const d = loadFresh();
  if (!d.processed.includes(id)) return;
  persist({ ...d, processed: d.processed.filter((p) => p !== id) });
}

export function markSeen() {
  const d = loadFresh();
  if (!d.seen) persist({ ...d, seen: true });
}

const time = (v) => (v ? new Date(v).getTime() : null);
const same = (a, b) => (a ?? null) === (b ?? null);

function differs(saved, cur) {
  if (!cur) return true;
  return (
    !same(saved.status, cur.status) ||
    !same(saved.progress?.season, cur.progress?.season) ||
    !same(saved.progress?.episode, cur.progress?.episode) ||
    !same(saved.rating, cur.rating) ||
    time(saved.watchedAt) !== time(cur.watchedAt)
  );
}

export function canUndo(item, currentEntry) {
  if (item.state !== "saved") return { ok: false };
  const newer = readInbox().items.some(
    (i) => item.titleKey && i.id !== item.id && i.state === "saved" && i.titleKey === item.titleKey && i.at > item.at
  );
  if (newer) return { ok: false, reason: "older" };
  if (item.saved && differs(item.saved, currentEntry)) return { ok: false, reason: "changed" };
  return { ok: true };
}

export function subscribeInbox(cb) {
  const fire = () => cb(readInbox());
  const onStorage = (ev) => {
    if (ev.key === STORAGE_KEY) {
      memory = null;
      fire();
    }
  };
  listeners.add(fire);
  window.addEventListener("storage", onStorage);
  fire();
  return () => {
    listeners.delete(fire);
    window.removeEventListener("storage", onStorage);
  };
}

// test helper
export function _reset() {
  memory = null;
  listeners.clear();
}
