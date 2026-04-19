import { useShelf } from "./ShelfContext";
import { useGuard } from "./useGuard";
import { useEffect, useId, useState } from "react";
import { titleKey } from "../api/tmdb";
import { airedSeasons } from "./progress";

const STATUSES = [
  ["want", "Want"],
  ["watching", "Watching"],
  ["watched", "Watched"],
];

export const toDateInput = (d) => {
  if (!d) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const fromDateInput = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

// "Watched up to" season and episode. Picking a season shows its episodes;
// picking an episode saves it. Only aired episodes are offered.
export function EpisodePicker({ progress, details, onPick, onNext }) {
  const uid = useId();
  const seasonId = `${uid}-season`;
  const episodeId = `${uid}-episode`;
  const seasons = airedSeasons(details);
  const [season, setSeason] = useState(progress ? progress.season : seasons.length ? seasons[0].season : 1);
  const savedSeason = progress ? progress.season : null;
  useEffect(() => {
    if (savedSeason != null) setSeason(savedSeason);
  }, [savedSeason]);

  const current = seasons.find((s) => s.season === season);
  const episodes = current ? current.episodes : 0;
  const episode = progress && progress.season === season ? progress.episode : "";

  return (
    <div className="episode-picker">
      <span className="episode-picker-label">Watched up to</span>
      <div className="tracker-row">
        {seasons.length > 0 ? (
          <>
            <label className="sr-only" htmlFor={seasonId}>Season</label>
            <select
              id={seasonId}
              className="shelf-select"
              value={season}
              onChange={(e) => setSeason(Number(e.target.value))}
            >
              {seasons.map((s) => (
                <option key={s.season} value={s.season}>Season {s.season}</option>
              ))}
            </select>
            <label className="sr-only" htmlFor={episodeId}>Episode</label>
            <select
              id={episodeId}
              className="shelf-select"
              value={episode}
              onChange={(e) => e.target.value && onPick({ season, episode: Number(e.target.value) })}
            >
              <option value="">Episode…</option>
              {Array.from({ length: episodes }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  Episode {n}{n === episodes ? " (all aired)" : ""}
                </option>
              ))}
            </select>
          </>
        ) : (
          progress && (
            <span className="tracker-progress">
              S{progress.season} · E{progress.episode}
            </span>
          )
        )}
        {onNext && (
          <button type="button" className="tracker-btn" onClick={onNext}>
            Next episode
          </button>
        )}
      </div>
    </div>
  );
}

export default TrackerControls;
