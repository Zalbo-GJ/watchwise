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

function Together() {
  const [params, setParams] = useSearchParams();
  const friendUid = params.get("with");
  const type = params.get("type") || "all";
  const { user } = useAuth();
  const { entries, dismissed, ready } = useShelf();
  const [friend, setFriend] = useState({ loading: !!friendUid, profile: null });
  const [recs, setRecs] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!friendUid || !firebaseConfigured) {
      setFriend({ loading: false, profile: null });
      return undefined;
    }
    setFriend({ loading: true, profile: null });
    getPublicProfile(friendUid).then((profile) => !cancelled && setFriend({ loading: false, profile }));
    return () => {
      cancelled = true;
    };
  }, [friendUid]);

  const mineAll = useMemo(() => [...entries.values()], [entries]);
  const mine = useMemo(() => seedsFrom(mineAll), [mineAll]);
  const theirs = useMemo(() => (friend.profile ? seedsFrom(friend.profile.titles) : []), [friend.profile]);
  const seedKeys = [...mine, ...theirs].map((s) => s.key).join(",");

  useEffect(() => {
    let cancelled = false;
    if (!friend.profile || !mine.length) return undefined;
    setRecs(null);
    const seeds = [...mine, ...theirs];
    Promise.all(
      seeds.map((s) => getRecommendations(s.mediaType, s.tmdbId).then((r) => [s.key, r]).catch(() => [s.key, []])),
    ).then((pairs) => !cancelled && setRecs(new Map(pairs)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKeys]);

  const exclude = useMemo(() => {
    const s = new Set(dismissed);
    mineAll.filter((e) => e.status === "watched").forEach((e) => s.add(`${e.mediaType}_${e.tmdbId}`));
    ((friend.profile && friend.profile.titles) || [])
      .filter((t) => t.status === "watched")
      .forEach((t) => s.add(`${t.mediaType}_${t.tmdbId}`));
    return s;
  }, [dismissed, mineAll, friend.profile]);

  const own = !!(user && friendUid && user.uid === friendUid);
  const picks = recs ? rankTogether({ mine, theirs, recsBySeed: recs, exclude, type }) : null;
  const name = friend.profile ? firstName(friend.profile.name) : "";
  return (
    <div className="shelf-page together-page">
      <p className="eyebrow"><FiUsers aria-hidden="true" /> Watch together</p>
      <h1 className="shelf-title">
        {friend.profile && !own ? <>You + <span className="highlight">{friend.profile.name}</span></> : "Find something you'll both like"}
      </h1>
      <p className="import-lede">
        Watchwise looks at what each of you loved, finds titles that come up for both, and leaves out anything either of
        you has already watched.
      </p>

      {!friendUid && <Start />}
      {friendUid && friend.loading && <p className="shelf-status">Loading their profile…</p>}
      {friendUid && !friend.loading && !friend.profile && (
        <div className="shelf-empty">
          <p>That profile is private or the link is wrong. Ask your friend to turn on sharing in Settings.</p>
          <Link to="/together" className="shelf-link">Try another link</Link>
        </div>
      )}
      {own && <p className="stat-note">That's your own profile — send the link to a friend instead.</p>}

      {friend.profile && !own && ready && !mine.length && (
        <div className="shelf-empty">
          <p>Rate a few titles you loved first, so there's something of yours to match.</p>
          <Link to="/import" className="shelf-link">Import from Letterboxd or IMDb</Link>
        </div>
      )}
      {friend.profile && !own && mine.length > 0 && !theirs.length && (
        <div className="shelf-empty"><p>{name} hasn't marked anything as watched yet.</p></div>
      )}

      {friend.profile && !own && mine.length > 0 && theirs.length > 0 && (
        <>
          <div className="together-seeds">
            <p><strong>You:</strong> {mine.map((s) => s.title).join(", ")}</p>
            <p><strong>{name}:</strong> {theirs.map((s) => s.title).join(", ")}</p>
          </div>
          <div className="shelf-tabs" role="tablist" aria-label="Type">
            {TYPES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={type === value}
                className={`shelf-tab${type === value ? " on" : ""}`}
                onClick={() => {
                  const next = new URLSearchParams(params);
                  if (value === "all") next.delete("type");
                  else next.set("type", value);
                  setParams(next, { replace: true });
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {!picks && <p className="shelf-status">Finding picks for you both…</p>}
          {picks && !picks.length && <div className="shelf-empty"><p>No picks for this type. Try “Anything”.</p></div>}
          {picks && picks.length > 0 && (
            <ul className="poster-grid together-grid">
              {picks.map((p) => <TogetherCard key={titleKey(p.title)} pick={p} friend={name} />)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default Together;
