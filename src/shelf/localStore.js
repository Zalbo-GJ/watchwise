// Guest shelf: the same shape as the Firestore store, kept in this browser's
// localStorage so tracking works without an account. Every read and write is
// wrapped so private mode or blocked storage degrades to an in-memory shelf.
import { titleKey } from "../api/tmdb";
import { defaultRegion } from "../api/tmdbHelpers";
import { validateEntry } from "./validate";

export const STORAGE_KEY = "watchwise.guestShelf.v1";

const blank = () => ({ titles: {}, dismissed: [], profile: null, lists: {} });
let memory = null;
const listeners = new Set();

function load() {
  if (memory) return memory;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    memory = raw ? { ...blank(), ...JSON.parse(raw) } : blank();
  } catch (e) {
    memory = blank();
  }
  return memory;
}

function persist(next) {
  memory = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (e) {
    // storage full or blocked: keep the in-memory copy for this session
  }
  listeners.forEach((fn) => fn());
}

const reviveEntry = (e) => ({
  ...e,
  rating: e.rating ?? null,
  progress: e.progress ?? null,
  rewatches: e.rewatches ?? [],
  watchedAt: e.watchedAt ? new Date(e.watchedAt) : null,
  updatedAt: e.updatedAt ? new Date(e.updatedAt) : null,
});

export function readEntries() {
  const map = new Map();
  Object.entries(load().titles).forEach(([k, e]) => map.set(k, reviveEntry(e)));
  return map;
}
export const readDismissed = () => new Set(load().dismissed);
export const readProfile = () => load().profile || { region: defaultRegion(), providers: [] };
export const readLists = () =>
  Object.values(load().lists || {})
    .map((l) => ({ ...l, updatedAt: l.updatedAt ? new Date(l.updatedAt) : null }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
export const hasGuestData = () => {
  const d = load();
  return Object.keys(d.titles).length > 0 || d.dismissed.length > 0 || !!d.profile || Object.keys(d.lists || {}).length > 0;
};

// One subscription delivers all three pieces; also follows other tabs.
export function subscribe(cb) {
  const fire = () =>
    cb({ entries: readEntries(), dismissed: readDismissed(), profile: readProfile(), lists: readLists() });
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

const toStored = (entry) => ({
    mediaType: entry.mediaType,
    tmdbId: entry.tmdbId,
    title: entry.title,
    posterPath: entry.posterPath ?? null,
    status: entry.status,
    rating: entry.rating ?? null,
    watchedAt: entry.watchedAt ? entry.watchedAt.toISOString() : null,
    progress: entry.progress ?? null,
    rewatches: entry.rewatches ?? [],
    updatedAt: new Date().toISOString(),
});
const keyOf = (e) => titleKey({ mediaType: e.mediaType, id: e.tmdbId });

export function saveEntry(entry) {
  validateEntry(entry);
  const d = load();
  persist({ ...d, titles: { ...d.titles, [keyOf(entry)]: toStored(entry) } });
  return Promise.resolve();
}

export function saveEntries(entries) {
  entries.forEach(validateEntry);
  const d = load();
  const titles = { ...d.titles };
  entries.forEach((e) => {
    titles[keyOf(e)] = toStored(e);
  });
  persist({ ...d, titles });
  return Promise.resolve();
}

export function removeEntry(mediaType, id) {
  const d = load();
  const titles = { ...d.titles };
  delete titles[titleKey({ mediaType, id })];
  persist({ ...d, titles });
  return Promise.resolve();
}

export function dismiss(mediaType, id) {
  const d = load();
  const key = titleKey({ mediaType, id });
  if (!d.dismissed.includes(key)) persist({ ...d, dismissed: [...d.dismissed, key] });
  return Promise.resolve();
}

export function saveProfile(partial) {
  const d = load();
  persist({ ...d, profile: { ...readProfile(), ...partial } });
  return Promise.resolve();
}

// Guest lists are private to this browser; sharing one needs an account.
export function createList({ name, description = "", items = [] }) {
  const d = load();
  const id = `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const list = { id, ownerUid: null, ownerName: "", name, description, public: false, items, updatedAt: new Date().toISOString() };
  persist({ ...d, lists: { ...(d.lists || {}), [id]: list } });
  return Promise.resolve(id);
}

export function updateList(id, partial) {
  const d = load();
  const cur = (d.lists || {})[id];
  if (!cur) return Promise.reject(new Error("list-not-found"));
  persist({ ...d, lists: { ...d.lists, [id]: { ...cur, ...partial, updatedAt: new Date().toISOString() } } });
  return Promise.resolve();
}

export function deleteList(id) {
  const d = load();
  const lists = { ...(d.lists || {}) };
  delete lists[id];
  persist({ ...d, lists });
  return Promise.resolve();
}

export function clear() {
  persist(blank());
}

// test helper
export function _reset() {
  memory = null;
  listeners.clear();
}
