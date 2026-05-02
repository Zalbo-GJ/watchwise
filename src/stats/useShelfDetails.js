import { useEffect, useState } from "react";
import { getDetails } from "../api/tmdb";

const LIMIT = 5;

// Loads TMDB details for the given shelf entries, a few at a time, and
// reports how many are done. Results are keyed `${mediaType}_${tmdbId}`.
export function useShelfDetails(list) {
  const [details, setDetails] = useState(() => new Map());
  const keys = list.map((e) => `${e.mediaType}_${e.tmdbId}`).join(",");

  useEffect(() => {
    let cancelled = false;
    const queue = list.filter((e) => !details.has(`${e.mediaType}_${e.tmdbId}`));
    const worker = async () => {
      while (queue.length && !cancelled) {
        const e = queue.shift();
        try {
          const d = await getDetails(e.mediaType, e.tmdbId);
          if (!cancelled) setDetails((m) => new Map(m).set(`${e.mediaType}_${e.tmdbId}`, d));
        } catch (err) {
          if (!cancelled) setDetails((m) => new Map(m).set(`${e.mediaType}_${e.tmdbId}`, null));
        }
      }
    };
    Array.from({ length: LIMIT }, worker);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  const loaded = list.filter((e) => details.has(`${e.mediaType}_${e.tmdbId}`)).length;
  return { details, loaded, total: list.length };
}
