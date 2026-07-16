import { useEffect, useMemo, useRef, useState } from "react";
import { useShelf } from "../shelf/ShelfContext";
import { useEpisodeAlerts } from "../shelf/useEpisodeAlerts";
import { readInbox, subscribeInbox } from "./inboxStore";

const isAfter = (a, b) => a.season > b.season || (a.season === b.season && a.episode > b.episode);

// Upcoming (and just-aired, unwatched) episodes of the series being watched,
// for the extension's new-episode notifications.
export function upcomingFrom(entries, details) {
  const out = [];
  const list = entries instanceof Map ? [...entries.values()] : Object.values(entries || {});
  list.forEach((e) => {
    if (!e || e.status !== "watching" || e.mediaType !== "tv") return;
    const d = details && details.get(e.tmdbId);
    if (!d) return;
    const row = (x) =>
      x && x.air_date && x.season_number != null && x.episode_number != null
        ? { tmdbId: e.tmdbId, show: e.title, season: x.season_number, episode: x.episode_number, name: x.name || "", airDate: x.air_date }
        : null;
    const last = row(d.last_episode_to_air);
    const next = row(d.next_episode_to_air);
    if (last && (!e.progress || isAfter(last, e.progress))) out.push(last);
    if (next) out.push(next);
  });
  return out;
}

export function useUpcomingPush() {
  const { entries } = useShelf();
  const { details } = useEpisodeAlerts();
  const [seen, setSeen] = useState(() => readInbox().seen);
  const last = useRef(null);

  useEffect(() => subscribeInbox((d) => setSeen(!!d.seen)), []);

  const items = useMemo(() => upcomingFrom(entries, details), [entries, details]);
  const json = JSON.stringify(items);

  useEffect(() => {
    if (!seen || json === last.current) return;
    last.current = json;
    window.postMessage({ source: "watchwise-app", type: "upcoming", items: JSON.parse(json) }, window.location.origin);
  }, [seen, json]);
}
