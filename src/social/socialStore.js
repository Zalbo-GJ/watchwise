import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "../firebase";

// ---- Public profile -------------------------------------------------------

// The compact shape stored in profiles/{uid}.titles.
export const toPublicTitle = (e) => ({
  mediaType: e.mediaType,
  tmdbId: e.tmdbId,
  title: e.title || "",
  posterPath: e.posterPath ?? null,
  status: e.status,
  rating: e.rating ?? null,
  watchedAt: e.watchedAt ? new Date(e.watchedAt).toISOString() : null,
});

// Only what you've watched or are watching is shared, never your Want list.
export const shareableEntries = (entries) =>
  [...entries.values()]
    .filter((e) => e.status === "watched" || e.status === "watching")
    .map(toPublicTitle);

export function writeProfile(uid, { name, photoURL, titles }) {
  return setDoc(doc(db, "profiles", uid), {
    public: true,
    name: name || "Watchwise user",
    photoURL: photoURL || null,
    titles,
    updatedAt: serverTimestamp(),
  });
}

export const removeProfile = (uid) => deleteDoc(doc(db, "profiles", uid));

// Resolves to null when the profile is private, missing or unreadable.
export async function getPublicProfile(uid) {
  try {
    const snap = await getDoc(doc(db, "profiles", uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return { uid, name: d.name, photoURL: d.photoURL || null, titles: d.titles || [] };
  } catch (e) {
    return null;
  }
}

// ---- Lists ----------------------------------------------------------------

const fromListDoc = (snap) => {
  const d = snap.data();
  return {
    id: snap.id,
    ownerUid: d.ownerUid,
    ownerName: d.ownerName || "",
    name: d.name,
    description: d.description || "",
    public: !!d.public,
    items: d.items || [],
    updatedAt: d.updatedAt && d.updatedAt.toDate ? d.updatedAt.toDate() : null,
  };
};

export function subscribeLists(uid, cb, onError) {
  return onSnapshot(
    query(collection(db, "lists"), where("ownerUid", "==", uid)),
    (snap) => cb(snap.docs.map(fromListDoc)),
    onError,
  );
}

export async function createList(uid, ownerName, { name, description = "", items = [], isPublic = false }) {
  const ref = await addDoc(collection(db, "lists"), {
    ownerUid: uid,
    ownerName: ownerName || "",
    name,
    description,
    public: isPublic,
    items,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export function updateList(id, partial) {
  return updateDoc(doc(db, "lists", id), { ...partial, updatedAt: serverTimestamp() });
}

export const deleteList = (id) => deleteDoc(doc(db, "lists", id));

// Resolves to null when the list is private, missing or unreadable.
export async function getList(id) {
  try {
    const snap = await getDoc(doc(db, "lists", id));
    return snap.exists() ? fromListDoc(snap) : null;
  } catch (e) {
    return null;
  }
}

export async function getPublicLists(uid) {
  try {
    const snap = await getDocs(
      query(collection(db, "lists"), where("ownerUid", "==", uid), where("public", "==", true)),
    );
    return snap.docs.map(fromListDoc);
  } catch (e) {
    return [];
  }
}
