import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FiUsers } from "react-icons/fi";
import { useAuth } from "../auth/AuthContext";
import { firebaseConfigured } from "../firebase";
import { getPublicLists, getPublicProfile } from "../social/socialStore";
import PosterGrid from "../components/PosterGrid";
import ListCard from "../components/ListCard";

const time = (d) => (d ? new Date(d).getTime() : 0);
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const firstName = (n) => (n || "").split(" ")[0] || "them";

function Section({ title, children }) {
  return (
    <section className="profile-section">
      <h2 className="section-title">{title}</h2>
      {children}
    </section>
  );
}

function Profile() {
  const { uid } = useParams();
  const { user } = useAuth();
  const [state, setState] = useState({ loading: true, profile: null, lists: [] });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, profile: null, lists: [] });
    if (!firebaseConfigured) {
      setState({ loading: false, profile: null, lists: [] });
      return undefined;
    }
    Promise.all([getPublicProfile(uid), getPublicLists(uid)]).then(([profile, lists]) => {
      if (!cancelled) setState({ loading: false, profile, lists });
    });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  if (state.loading) return <div className="shelf-page"><p className="shelf-status">Loading profile...</p></div>;
  const p = state.profile;
  if (!p) {
    return (
      <div className="shelf-page">
        <h1 className="shelf-title">Profile not found</h1>
        <p className="import-lede">This profile is private or the link is wrong. Ask your friend to turn on sharing in Settings.</p>
      </div>
    );
  }

  const own = user && user.uid === uid;
  const watched = p.titles.filter((t) => t.status === "watched");
  const rated = watched.filter((t) => t.rating);
  const avg = rated.length ? rated.reduce((n, t) => n + t.rating, 0) / rated.length : null;
  const favourites = [...rated]
    .filter((t) => t.rating >= 4)
    .sort((a, b) => b.rating - a.rating || time(b.watchedAt) - time(a.watchedAt))
    .slice(0, 12);
  const recent = [...watched].sort((a, b) => time(b.watchedAt) - time(a.watchedAt)).slice(0, 18);
  const watching = p.titles.filter((t) => t.status === "watching");

  return (
    <div className="shelf-page profile-page">
      <header className="profile-head">
        <span className="profile-avatar" aria-hidden="true">
          {p.photoURL ? <img src={p.photoURL} alt="" referrerPolicy="no-referrer" /> : (p.name || "?").charAt(0)}
        </span>
        <div>
          <p className="eyebrow">Watchwise profile</p>
          <h1 className="shelf-title">{p.name}</h1>
          <p className="stat-note">
            {count(watched.filter((t) => t.mediaType === "movie").length, "film")} ·{" "}
            {watched.filter((t) => t.mediaType === "tv").length} series
            {avg != null && ` · averages ${avg.toFixed(1)}★`}
          </p>
        </div>
        {own ? (
          <p className="profile-own">This is how others see your profile. <Link to="/settings">Sharing settings</Link></p>
        ) : (
          <Link to={`/together?with=${uid}`} className="btn btn-primary">
            <FiUsers aria-hidden="true" /> Watch together with {firstName(p.name)}
          </Link>
        )}
      </header>

      {favourites.length > 0 && <Section title="Favourites"><PosterGrid items={favourites} /></Section>}
      {watching.length > 0 && <Section title="Watching now"><PosterGrid items={watching} /></Section>}
      {state.lists.length > 0 && (
        <Section title="Lists">
          <div className="list-cards">{state.lists.map((l) => <ListCard key={l.id} list={l} />)}</div>
        </Section>
      )}
      <Section title="Recently watched">
        {recent.length ? <PosterGrid items={recent} /> : <p className="stat-note">Nothing watched yet.</p>}
      </Section>
    </div>
  );
}

export default Profile;
