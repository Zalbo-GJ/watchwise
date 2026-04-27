import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { firebaseConfigured } from "../firebase";
import { useShelf } from "../shelf/ShelfContext";
import { useGuard } from "../shelf/useGuard";
import { hasNewSeason } from "../shelf/progress";
import { useEpisodeAlerts } from "../shelf/useEpisodeAlerts";
import { img } from "../api/tmdb";
import ExtensionInbox from "../extension/ExtensionInbox";

const TABS = [
  ["watching", "Watching"],
  ["want", "Want to watch"],
  ["watched", "Watched"],
];

const toTitle = (e) => ({
  mediaType: e.mediaType,
  id: e.tmdbId,
  title: e.title,
  posterPath: e.posterPath,
});

const time = (d) => (d ? d.getTime() : 0);

// Shown while signed out: the shelf still works, saved in this browser.
export function GuestBanner({ what = "shelf" }) {
  const { guest } = useShelf();
  const { askSignIn, note } = useGuard();
  if (!guest) return null;
  return (
    <div className="guest-banner" role="note">
      <p>
        Your {what} is saved on this device.
        {firebaseConfigured && " Sign in with Google to keep it in sync everywhere."}
      </p>
      {firebaseConfigured && (
        <button type="button" className="btn btn-primary" onClick={askSignIn}>
          Sign in
        </button>
      )}
      {note && <p className="tracker-note">{note}</p>}
    </div>
  );
}

const airDate = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

function ShelfCard({ entry, details, alert }) {
  const { advanceEpisode } = useShelf();
  const { guard } = useGuard();
  const title = toTitle(entry);
  const poster = img(entry.posterPath, "w342");
  const watching = entry.status === "watching" && entry.mediaType === "tv";
  const fresh = watching && details && hasNewSeason(entry.progress, details);
  return (
    <article className="shelf-card">
      <Link to={`/title/${entry.mediaType}/${entry.tmdbId}`} className="shelf-poster">
        {poster ? <img src={poster} alt={entry.title} /> : <div className="poster-placeholder" />}
        {alert && alert.isNew ? (
          <span className="shelf-badge">
            {alert.behind} new episode{alert.behind === 1 ? "" : "s"}
          </span>
        ) : (
          fresh && <span className="shelf-badge">New season</span>
        )}
      </Link>
      <h3>{entry.title}</h3>
      {entry.status === "watched" && (
        <>
          {entry.rating > 0 && (
            <span className="shelf-stars" aria-label={`${entry.rating} of 5 stars`}>
              {"★".repeat(entry.rating)}
            </span>
          )}
          {entry.watchedAt && (
            <small className="shelf-date">{entry.watchedAt.toLocaleDateString()}</small>
          )}
        </>
      )}
      {watching && (
        <div className="shelf-progress">
          {entry.progress && (
            <span>
              S{entry.progress.season} · E{entry.progress.episode}
            </span>
          )}
          <button
            type="button"
            className="shelf-btn"
            disabled={!details}
            onClick={() => guard(() => advanceEpisode(title, details))}
          >
            Next episode
          </button>
          {alert && alert.behind > 0 && !alert.isNew && (
            <small className="shelf-date">{alert.behind} to catch up on</small>
          )}
          {alert && alert.behind === 0 && alert.nextAir && (
            <small className="shelf-date">
              S{alert.nextAir.season} · E{alert.nextAir.episode} airs {airDate(alert.nextAir.date)}
            </small>
          )}
        </div>
      )}
    </article>
  );
}

function Shelf() {
  const { loading } = useAuth();
  const { entries, ready } = useShelf();
  const [tab, setTab] = useState("watching");
  const { details, alerts } = useEpisodeAlerts();

  const all = [...entries.values()];

  if (loading) return <div className="shelf-page"><p className="shelf-status">Loading...</p></div>;
  if (!ready) return <div className="shelf-page"><p className="shelf-status">Loading your shelf...</p></div>;

  const list = all
    .filter((e) => e.status === tab)
    .sort(
      tab === "watched"
        ? (a, b) => time(b.watchedAt) - time(a.watchedAt)
        : (a, b) => time(b.updatedAt) - time(a.updatedAt),
    );

  return (
    <div className="shelf-page">
      <div className="stats-head">
        <h1 className="shelf-title">My shelf</h1>
        <div className="shelf-head-links">
          <Link to="/lists" className="see-all">Lists</Link>
          <Link to="/together" className="see-all">Watch together</Link>
          <Link to="/stats" className="see-all">Your stats</Link>
        </div>
      </div>
      <GuestBanner />
      <ExtensionInbox />
      <div className="shelf-tabs" role="tablist">
        {TABS.map(([value, label]) => (
          <button
            type="button"
            role="tab"
            key={value}
            aria-selected={tab === value}
            className={`shelf-tab${tab === value ? " on" : ""}`}
            onClick={() => setTab(value)}
          >
            {label} ({all.filter((e) => e.status === value).length})
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <div className="shelf-empty">
          <p>Nothing here yet.</p>
          <Link to="/recommend" className="shelf-link">
            Find something with Pick for me
          </Link>
          {all.length === 0 && (
            <p>
              or <Link to="/import" className="shelf-link">import from Letterboxd or IMDb</Link>
            </p>
          )}
        </div>
      ) : (
        <div className="shelf-grid">
          {list.map((e) => (
            <ShelfCard
              key={`${e.mediaType}_${e.tmdbId}`}
              entry={e}
              details={e.mediaType === "tv" ? details.get(e.tmdbId) : undefined}
              alert={e.mediaType === "tv" ? alerts.get(e.tmdbId) : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default Shelf;
