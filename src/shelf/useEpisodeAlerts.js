import { useEffect, useMemo, useState } from "react";
import { getDetails } from "../api/tmdb";
import { useShelf } from "./ShelfContext";
import { episodeAlert } from "./progress";

// Loads details for the series you're watching (TMDB responses are cached for
// the session) and works out new-episode alerts for each one.
export function useEpisodeAlerts() {
  const { entries } = useShelf();
  const [details, setDetails] = useState(() => new Map());

  const watching = [...entries.values()].filter(
    (e) => e.status === "watching" && e.mediaType === "tv",
  );
  const ids = watching.map((e) => e.tmdbId).join(",");

  useEffect(() => {
    let cancelled = false;
    watching.forEach((e) => {
      getDetails("tv", e.tmdbId)
        .then((d) => {
          if (!cancelled) setDetails((m) => new Map(m).set(e.tmdbId, d));
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  return useMemo(() => {
    const alerts = new Map();
    watching.forEach((e) => {
      const d = details.get(e.tmdbId);
      if (d) alerts.set(e.tmdbId, episodeAlert(e, d));
    });
    const newCount = [...alerts.values()].filter((a) => a.isNew).length;
    return { details, alerts, newCount };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [details, entries]);
}
