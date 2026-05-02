import { useMemo } from "react";
import PickForMe from "./PickForMe";
import { useShelf } from "../shelf/ShelfContext";
import { useAuth } from "../auth/AuthContext";
import { useGuard } from "../shelf/useGuard";
import { titleKey } from "../api/tmdb";

const toTitle = (e) => ({
  mediaType: e.mediaType,
  id: e.tmdbId,
  title: e.title,
  posterPath: e.posterPath,
});

const WEIGHT = { 5: 1.0, 4: 0.6 };

function PickForMeConnected() {
  const { user, loading } = useAuth();
  const { entries, dismissed, profile, ready, setStatus, dismissTitle, updateProfile } =
    useShelf();
  const { guard, note } = useGuard();

  const exclude = useMemo(() => {
    const keys = new Set(dismissed);
    entries.forEach((e, key) => {
      if (e.status === "watched") keys.add(key);
    });
    return keys;
  }, [entries, dismissed]);

  const shelfSeeds = useMemo(
    () =>
      [...entries.values()]
        .filter((e) => WEIGHT[e.rating])
        .sort(
          (a, b) =>
            b.rating - a.rating ||
            (b.updatedAt ? +b.updatedAt : 0) - (a.updatedAt ? +a.updatedAt : 0),
        )
        .map((e) => ({ title: toTitle(e), weight: WEIGHT[e.rating] })),
    [entries],
  );

  // The search reads exclude/profile once on mount, so wait for them.
  if (loading || (user && !ready)) {
    return (
      <div className="shelf-page">
        <p className="shelf-status">Loading...</p>
      </div>
    );
  }

  return (
    <>
      <PickForMe
        exclude={exclude}
        shelfSeeds={shelfSeeds}
        onReject={(t) => guard(() => dismissTitle(t))}
        profileProviders={profile?.providers}
        region={profile?.region}
        onProvidersChange={(providers) => guard(() => updateProfile({ providers }))}
        renderActions={(pick) => (
          <button
            type="button"
            className="rec-btn ghost"
            disabled={entries.has(titleKey(pick))}
            onClick={() => guard(() => setStatus(pick, "want"))}
          >
            ＋ Shelf
          </button>
        )}
      />
      {note && <p className="shelf-note">{note}</p>}
    </>
  );
}

export default PickForMeConnected;
