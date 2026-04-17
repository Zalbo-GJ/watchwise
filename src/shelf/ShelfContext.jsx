import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { firebaseConfigured } from "../firebase";
import { titleKey } from "../api/tmdb";
import { jumpTo, nextEpisode } from "./progress";
import {
  dismiss,
  ensureProfile,
  removeEntry,
  saveEntry,
  saveEntries,
  saveProfile,
  subscribeDismissed,
  subscribeProfile,
  subscribeShelf,
  validateEntry,
} from "./shelfStore";
import { pickFurther } from "./mergeEntry";
import * as guest from "./localStore";
import * as social from "../social/socialStore";

const noop = () => Promise.resolve();
const emptyValue = {
  entries: new Map(),
  dismissed: new Set(),
  profile: null,
  ready: true,
  guest: true,
  setStatus: noop,
  rate: noop,
  setWatchedAt: noop,
  advanceEpisode: noop,
  setEpisode: noop,
  dismissTitle: noop,
  removeTitle: noop,
  restoreEntry: noop,
  updateProfile: noop,
  importEntries: noop,
  lists: [],
  createList: noop,
  updateList: noop,
  deleteList: noop,
  toggleInList: noop,
  setSharing: noop,
};

export const listItem = (title) => ({
  mediaType: title.mediaType,
  tmdbId: title.id ?? title.tmdbId,
  title: title.title ?? "",
  posterPath: title.posterPath ?? null,
  year: title.year ?? "",
});
const itemKey = (i) => `${i.mediaType}_${i.tmdbId}`;
const SHARE_DELAY = 1500;

const splitKey = (key) => {
  const i = key.indexOf("_");
  return [key.slice(0, i), Number(key.slice(i + 1))];
};

// Copies anything saved as a guest into the signed-in account, then clears
// the guest copy. For titles in both, the copy further ahead wins.
async function moveGuestShelf(uid, ownerName, remoteEntries, remoteProfile) {
  if (!guest.hasGuestData()) return;
  const local = guest.readEntries();
  const writes = [];
  local.forEach((e, key) => {
    const w = pickFurther(remoteEntries.get(key), e);
    if (w) writes.push(saveEntry(uid, w));
  });
  guest.readDismissed().forEach((key) => {
    const [mediaType, id] = splitKey(key);
    writes.push(dismiss(uid, mediaType, id));
  });
  const lp = guest.readProfile();
  if (lp.providers.length && !(remoteProfile && remoteProfile.providers.length)) {
    writes.push(saveProfile(uid, { providers: lp.providers, region: lp.region }));
  }
  guest.readLists().forEach((l) => {
    writes.push(social.createList(uid, ownerName, { name: l.name, description: l.description, items: l.items }));
  });
  await Promise.all(writes);
  guest.clear();
}
