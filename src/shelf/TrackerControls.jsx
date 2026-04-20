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

function TrackerControls({ title, details }) {
  const { entries, setStatus, rate, setWatchedAt, advanceEpisode, setEpisode } = useShelf();
  const { guard, note } = useGuard();
  const entry = entries.get(titleKey(title));
  const status = entry && entry.status;
  const rating = (entry && entry.rating) || 0;
  const progress = entry && entry.progress;

  return (
    <div className="tracker">
      <div className="tracker-row" role="group" aria-label="Status">
        {STATUSES.map(([value, label]) => (
          <button
            type="button"
            key={value}
            className={`tracker-btn${status === value ? " on" : ""}`}
            aria-pressed={status === value}
            onClick={() => guard(() => setStatus(title, value))}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="tracker-row" role="group" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            key={n}
            className={`tracker-star${n <= rating ? " on" : ""}`}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            aria-pressed={n === rating}
            onClick={() => guard(() => rate(title, n))}
          >
            ★
          </button>
        ))}
      </div>
      {status === "watched" && entry.rewatches && entry.rewatches.length > 0 && (
        <p className="tracker-rewatch">
          Watched {entry.rewatches.length + 1}× · last on{" "}
          {new Date(entry.rewatches[entry.rewatches.length - 1]).toLocaleDateString()}
        </p>
      )}
      {status === "watched" && (
        <label className="tracker-date">
          Watched on
          <input
            type="date"
            value={toDateInput(entry.watchedAt)}
            onChange={(e) =>
              e.target.value &&
              guard(() => setWatchedAt(title, fromDateInput(e.target.value)))
            }
          />
        </label>
      )}
      {title.mediaType === "tv" && (
        <EpisodePicker
          progress={progress}
          details={details}
          onPick={(target) => guard(() => setEpisode(title, details, target))}
          onNext={() => guard(() => advanceEpisode(title, details))}
        />
      )}
      {note && <p className="tracker-note">{note}</p>}
    </div>
  );
}

export default TrackerControls;
