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
