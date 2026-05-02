import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FiArrowRight, FiUsers } from "react-icons/fi";
import { useAuth } from "../auth/AuthContext";
import { firebaseConfigured } from "../firebase";
import { useShelf } from "../shelf/ShelfContext";
import { getPublicProfile } from "../social/socialStore";
import { profilePath } from "../social/share";
import { getRecommendations, img, titleKey } from "../api/tmdb";
import { parseFriend, rankTogether, seedsFrom } from "../together/rank";
import CopyLink from "../components/CopyLink";

const TYPES = [["all", "Anything"], ["movie", "Films"], ["tv", "Series"]];
const firstName = (n) => (n || "").split(" ")[0] || "Your friend";

function Start() {
  const { user } = useAuth();
  const { sharing } = useShelf();
  const [value, setValue] = useState("");
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const go = (e) => {
    e.preventDefault();
    const uid = parseFriend(value);
    if (!uid) setError("That doesn't look like a Watchwise profile link.");
    else navigate(`/together?with=${uid}`);
  };
  return (
    <div className="together-start">
      <form onSubmit={go} className="import-panel">
        <h2>Paste your friend's profile link</h2>
        <p className="stat-note">They can find it in Settings → Sharing.</p>
        <div className="list-new">
          <label htmlFor="friend-link" className="sr-only">Friend's profile link</label>
          <input
            id="friend-link"
            placeholder="https://…/#/u/…"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
            Find picks <FiArrowRight aria-hidden="true" />
          </button>
        </div>
        {error && <p className="tracker-note" role="alert">{error}</p>}
      </form>
      <div className="import-panel">
        <h2>Send them yours</h2>
        {user && sharing ? (
          <CopyLink path={profilePath(user.uid)} />
        ) : (
          <p className="stat-note">
            {user ? "Turn on sharing in " : "Sign in and turn on sharing in "}
            <Link to="/settings">Settings</Link> to get a link they can use.
          </p>
        )}
      </div>
    </div>
  );
}

function TogetherCard({ pick, friend }) {
  const t = pick.title;
  const poster = img(t.posterPath, "w342");
  const reasons = [
    pick.youSeed && `You liked ${pick.youSeed.title}`,
    pick.themSeed && `${friend} liked ${pick.themSeed.title}`,
  ].filter(Boolean);
  return (
    <li className={`together-card${pick.both ? " is-both" : ""}`}>
      <Link to={`/title/${t.mediaType}/${t.id}`}>
        <span className="poster-grid-img">
          {poster ? <img src={poster} alt="" loading="lazy" /> : <span className="poster-placeholder" />}
          {pick.both && <span className="shelf-badge">You both</span>}
        </span>
        <span className="poster-grid-title">{t.title}</span>
        <small>{[t.mediaType === "tv" ? "Series" : "Film", t.year, `★ ${t.voteAverage.toFixed(1)}`].filter(Boolean).join(" · ")}</small>
        <span className="together-reason">{reasons.join(" · ")}</span>
      </Link>
    </li>
  );
}

export default Together;
