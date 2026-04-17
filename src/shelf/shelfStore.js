import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import { titleKey } from "../api/tmdb";
import { defaultRegion } from "../api/tmdbHelpers";
import { validateEntry } from "./validate";

export { validateEntry };

const entryDoc = (uid, mediaType, id) =>
  doc(db, "users", uid, "titles", titleKey({ mediaType, id }));
const dismissedDoc = (uid, mediaType, id) =>
  doc(db, "users", uid, "dismissed", titleKey({ mediaType, id }));

export function fromDoc(data) {
  const w = data.watchedAt;
  return {
    mediaType: data.mediaType,
    tmdbId: data.tmdbId,
    title: data.title,
    posterPath: data.posterPath ?? null,
    status: data.status,
    rating: data.rating ?? null,
    watchedAt: w ? (w.toDate ? w.toDate() : new Date(w)) : null,
    progress: data.progress ?? null,
    rewatches: data.rewatches ?? [],
    updatedAt: data.updatedAt && data.updatedAt.toDate ? data.updatedAt.toDate() : null,
  };
}

export function subscribeShelf(uid, cb, onError) {
  return onSnapshot(
    collection(db, "users", uid, "titles"),
    (snap) => {
      const map = new Map();
      snap.forEach((d) => {
        const e = fromDoc(d.data());
        map.set(titleKey({ mediaType: e.mediaType, id: e.tmdbId }), e);
      });
      cb(map);
    },
    onError,
  );
}

export const toDoc = (entry) => ({
  mediaType: entry.mediaType,
  tmdbId: entry.tmdbId,
  title: entry.title,
  posterPath: entry.posterPath ?? null,
  status: entry.status,
  rating: entry.rating ?? null,
  watchedAt: entry.watchedAt ? Timestamp.fromDate(entry.watchedAt) : null,
  progress: entry.progress ?? null,
  rewatches: entry.rewatches ?? [],
  updatedAt: serverTimestamp(),
});

export function saveEntry(uid, entry) {
  validateEntry(entry);
  return setDoc(entryDoc(uid, entry.mediaType, entry.tmdbId), toDoc(entry), { merge: true });
}

const BATCH = 400; // Firestore allows 500 writes per batch

// Saves many entries in a few batched writes (used by import).
export async function saveEntries(uid, entries) {
  entries.forEach(validateEntry);
  for (let i = 0; i < entries.length; i += BATCH) {
    const batch = writeBatch(db);
    entries.slice(i, i + BATCH).forEach((e) =>
      batch.set(entryDoc(uid, e.mediaType, e.tmdbId), toDoc(e), { merge: true }),
    );
    // eslint-disable-next-line no-await-in-loop
    await batch.commit();
  }
}

export function removeEntry(uid, mediaType, id) {
  return deleteDoc(entryDoc(uid, mediaType, id));
}

export function subscribeDismissed(uid, cb, onError) {
  return onSnapshot(
    collection(db, "users", uid, "dismissed"),
    (snap) => {
      const set = new Set();
      snap.forEach((d) => set.add(d.id));
      cb(set);
    },
    onError,
  );
}

export function dismiss(uid, mediaType, id) {
  return setDoc(dismissedDoc(uid, mediaType, id), {
    createdAt: serverTimestamp(),
  });
}

export async function ensureProfile(user) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;
  await setDoc(ref, {
    region: defaultRegion(),
    providers: [],
    createdAt: serverTimestamp(),
  });
}

export function subscribeProfile(uid, cb, onError) {
  return onSnapshot(
    doc(db, "users", uid),
    (snap) => {
      const d = snap.exists() ? snap.data() : null;
      cb(d ? { region: d.region, providers: d.providers || [], sharing: !!d.sharing } : null);
    },
    onError,
  );
}

export function saveProfile(uid, partial) {
  return setDoc(doc(db, "users", uid), partial, { merge: true });
}
