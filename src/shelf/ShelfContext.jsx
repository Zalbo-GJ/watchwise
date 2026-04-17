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

const ShelfContext = createContext(emptyValue);

export function ShelfProvider({ children }) {
  const { user } = useAuth();
  const uid = firebaseConfigured && user ? user.uid : null;
  const [entries, setEntries] = useState(() => new Map());
  const [dismissed, setDismissed] = useState(() => new Set());
  const [profile, setProfile] = useState(null);
  const [lists, setLists] = useState([]);
  // Which listeners have delivered (or errored) for which user.
  const [loaded, setLoaded] = useState({ uid: null });
  const ready =
    !uid ||
    (loaded.uid === uid &&
      !!(loaded.titles && loaded.dismissed && loaded.profile));

  useEffect(() => {
    setEntries(new Map());
    setDismissed(new Set());
    setProfile(null);
    setLists([]);
    setLoaded({ uid });
    if (!uid) {
      return guest.subscribe(({ entries: e, dismissed: d, profile: p, lists: l }) => {
        setEntries(e);
        setDismissed(d);
        setProfile(p);
        setLists(l || []);
      });
    }
    const mark = (name) =>
      setLoaded((cur) => (cur.uid === uid ? { ...cur, [name]: true } : cur));
    const onError = (name) => (err) => {
      console.warn("Shelf listener failed", err);
      mark(name);
    };
    ensureProfile(user).catch((err) =>
      console.warn("Could not create profile", err),
    );
    const unsubs = [
      subscribeShelf(
        uid,
        (m) => {
          setEntries(m);
          mark("titles");
        },
        onError("titles"),
      ),
      subscribeDismissed(
        uid,
        (d) => {
          setDismissed(d);
          mark("dismissed");
        },
        onError("dismissed"),
      ),
      subscribeProfile(
        uid,
        (p) => {
          setProfile(p);
          mark("profile");
        },
        onError("profile"),
      ),
      social.subscribeLists(
        uid,
        (l) => setLists([...l].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))),
        (err) => console.warn("Lists listener failed", err),
      ),
    ];
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const moved = useRef(null);
  useEffect(() => {
    if (!uid || !ready || moved.current === uid) return;
    moved.current = uid;
    moveGuestShelf(uid, user && user.displayName, entries, profile).catch((err) =>
      console.warn("Could not move guest shelf", err),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, ready]);

  // While sharing is on, keep the public copy of your shelf up to date.
  const sharing = !!(uid && profile && profile.sharing);
  useEffect(() => {
    if (!sharing || !ready) return undefined;
    const t = setTimeout(() => {
      social
        .writeProfile(uid, {
          name: user && user.displayName,
          photoURL: user && user.photoURL,
          titles: social.shareableEntries(entries),
        })
        .catch((err) => console.warn("Could not update public profile", err));
    }, SHARE_DELAY);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing, ready, uid, entries]);

  const value = useMemo(() => {
    const store = uid
      ? {
          saveEntry: (e) => saveEntry(uid, e),
          saveEntries: (list) => saveEntries(uid, list),
          removeEntry: (m, id) => removeEntry(uid, m, id),
          dismiss: (m, id) => dismiss(uid, m, id),
          saveProfile: (p) => saveProfile(uid, p),
        }
      : guest;

    const listStore = uid
      ? {
          createList: (data) => social.createList(uid, user && user.displayName, data),
          updateList: social.updateList,
          deleteList: social.deleteList,
        }
      : guest;

    const save = (title, patch) => {
      const key = titleKey(title);
      const existing = entries.get(key);
      const entry = {
        mediaType: title.mediaType,
        tmdbId: title.id,
        title: title.title ?? "",
        posterPath: title.posterPath ?? null,
        status: "want",
        rating: null,
        watchedAt: null,
        progress: null,
        ...existing,
        ...patch(existing),
      };
      try {
        validateEntry(entry);
      } catch (err) {
        return Promise.reject(err);
      }
      return store.saveEntry(entry);
    };

    return {
      entries,
      dismissed,
      profile,
      ready,
      guest: !uid,
      setStatus: (title, status) =>
        save(title, (e) => ({
          status,
          ...(status === "watched" && !(e && e.watchedAt)
            ? { watchedAt: new Date() }
            : {}),
        })),
      rate: (title, rating) =>
        save(title, (e) => ({
          rating,
          ...(e ? {} : { status: "watched", watchedAt: new Date() }),
        })),
      setWatchedAt: (title, date) => save(title, () => ({ watchedAt: date })),
      advanceEpisode: (title, details) =>
        save(title, (e) => {
          const { progress, finished } = nextEpisode(
            (e && e.progress) || null,
            details,
          );
          return {
            progress,
            status: finished ? "watched" : "watching",
            ...(finished && !(e && e.watchedAt)
              ? { watchedAt: new Date() }
              : {}),
          };
        }),
      setEpisode: (title, details, target) =>
        save(title, (e) => {
          const { progress, finished } = jumpTo(target, details);
          return {
            progress,
            status: finished ? "watched" : "watching",
            ...(finished && !(e && e.watchedAt) ? { watchedAt: new Date() } : {}),
          };
        }),
      dismissTitle: (title) => store.dismiss(title.mediaType, title.id),
      removeTitle: (title) => store.removeEntry(title.mediaType, title.id),
      // Writes a complete entry back as-is (used by the extension's undo).
      restoreEntry: (raw) => {
        // Snapshots come back from JSON, so watchedAt may be a string.
        const entry = { ...raw, watchedAt: raw.watchedAt ? new Date(raw.watchedAt) : null };
        try {
          validateEntry(entry);
        } catch (err) {
          return Promise.reject(err);
        }
        return store.saveEntry(entry);
      },
      updateProfile: (partial) => store.saveProfile(partial),
      importEntries: (list) => {
        try {
          list.forEach(validateEntry);
        } catch (err) {
          return Promise.reject(err);
        }
        return store.saveEntries(list);
      },
      lists,
      createList: (name, items = []) => listStore.createList({ name: name.trim(), items }),
      updateList: (id, partial) => listStore.updateList(id, partial),
      deleteList: (id) => listStore.deleteList(id),
      toggleInList: (id, title) => {
        const list = lists.find((l) => l.id === id);
        if (!list) return Promise.reject(new Error("list-not-found"));
        const item = listItem(title);
        const has = list.items.some((i) => itemKey(i) === itemKey(item));
        const items = has
          ? list.items.filter((i) => itemKey(i) !== itemKey(item))
          : [item, ...list.items];
        return listStore.updateList(id, { items });
      },
      sharing,
      // Turning sharing off removes the public copy straight away.
      setSharing: async (on) => {
        if (!uid) {
          const err = new Error("signin-required");
          err.code = "signin-required";
          throw err;
        }
        await saveProfile(uid, { sharing: on });
        if (on) {
          await social.writeProfile(uid, {
            name: user && user.displayName,
            photoURL: user && user.photoURL,
            titles: social.shareableEntries(entries),
          });
        } else {
          await social.removeProfile(uid);
        }
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, entries, dismissed, profile, ready, lists]);

  return (
    <ShelfContext.Provider value={value}>{children}</ShelfContext.Provider>
  );
}

export function useShelf() {
  return useContext(ShelfContext);
}
