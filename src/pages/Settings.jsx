import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { useShelf } from "../shelf/ShelfContext";
import { useGuard } from "../shelf/useGuard";
import { GuestBanner } from "./Shelf";
import { getProviderList } from "../api/tmdb";
import { defaultRegion } from "../api/tmdbHelpers";
import { firebaseConfigured } from "../firebase";
import { profilePath } from "../social/share";
import CopyLink from "../components/CopyLink";

const REGIONS = {
  AR: "Argentina", AT: "Austria", AU: "Australia", BE: "Belgium", BR: "Brazil",
  CA: "Canada", CH: "Switzerland", CL: "Chile", CO: "Colombia", CZ: "Czechia",
  DE: "Germany", DK: "Denmark", EG: "Egypt", ES: "Spain", FI: "Finland",
  FR: "France", GB: "United Kingdom", GR: "Greece", HK: "Hong Kong", HU: "Hungary",
  ID: "Indonesia", IE: "Ireland", IL: "Israel", IN: "India", IT: "Italy",
  JP: "Japan", KR: "South Korea", MX: "Mexico", MY: "Malaysia", NG: "Nigeria",
  NL: "Netherlands", NO: "Norway", NZ: "New Zealand", PH: "Philippines", PL: "Poland",
  PT: "Portugal", RO: "Romania", SE: "Sweden", SG: "Singapore", TH: "Thailand",
  TR: "Turkey", UA: "Ukraine", US: "United States", ZA: "South Africa",
};

async function loadProviders(region) {
  const lists = await Promise.all(
    ["movie", "tv"].map((t) => getProviderList(t, region).catch(() => [])),
  );
  const byId = new Map();
  for (const p of lists.flat()) if (!byId.has(p.id)) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => a.priority - b.priority);
}

const TOP = 24;

// The top services, plus any selected ones that fall outside them.
const visibleProviders = (list, selected) => [
  ...list.slice(0, TOP),
  ...list.slice(TOP).filter((p) => selected.includes(p.id)),
];

// Opt-in public profile: watched and watching titles, ratings and public lists.
function SharingSection() {
  const { user } = useAuth();
  const { sharing, setSharing, guest } = useShelf();
  const { guard, askSignIn } = useGuard();
  const [busy, setBusy] = useState(false);
  if (!firebaseConfigured) return null;

  const toggle = async () => {
    setBusy(true);
    await guard(() => setSharing(!sharing));
    setBusy(false);
  };

  return (
    <section className="shelf-section">
      <h2 className="shelf-h">Sharing</h2>
      {guest ? (
        <>
          <p className="stat-note">Sign in to get a profile link you can send to friends.</p>
          <button type="button" className="btn btn-primary" onClick={askSignIn}>Sign in</button>
        </>
      ) : (
        <>
          <label className="switch">
            <input type="checkbox" role="switch" checked={sharing} disabled={busy} onChange={toggle} />
            <span className="switch-track" aria-hidden="true" />
            <span>Share my profile</span>
          </label>
          <p className="stat-note">
            Anyone with the link can see what you've watched, your ratings and your public lists. Your Want list stays
            private. Turning this off removes the public copy.
          </p>
          {sharing && user && (
            <>
              <CopyLink path={profilePath(user.uid)} />
              <Link to={profilePath(user.uid)} className="see-all">View your public profile</Link>
            </>
          )}
        </>
      )}
    </section>
  );
}

function Settings() {
  const { loading } = useAuth();
  const { profile, ready, updateProfile } = useShelf();
  const { guard, note } = useGuard();
  const region = (profile && profile.region) || defaultRegion();
  const selected = (profile && profile.providers) || [];
  const [list, setList] = useState([]);

  useEffect(() => {
    let cancelled = false;
    loadProviders(region).then((l) => {
      if (!cancelled) setList(l);
    });
    return () => {
      cancelled = true;
    };
  }, [region]);

  if (loading) return <div className="shelf-page"><p className="shelf-status">Loading...</p></div>;
  if (!ready) return <div className="shelf-page"><p className="shelf-status">Loading...</p></div>;

  const regions = { ...REGIONS };
  if (!regions[region]) regions[region] = region;

  const toggle = (id) =>
    guard(() =>
      updateProfile({
        providers: selected.includes(id)
          ? selected.filter((p) => p !== id)
          : [...selected, id],
      }),
    );

  return (
    <div className="shelf-page">
      <h1 className="shelf-title">Settings</h1>
      <GuestBanner what="settings" />
      <section className="shelf-section">
        <label htmlFor="region" className="shelf-h">Region</label>
        <select
          id="region"
          className="shelf-select"
          value={region}
          onChange={(e) => guard(() => updateProfile({ region: e.target.value }))}
        >
          {Object.entries(regions)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
        </select>
      </section>
      <section className="shelf-section">
        <h2 className="shelf-h">My streaming services</h2>
        <div className="shelf-checks">
          {visibleProviders(list, selected).map((p) => (
            <label key={p.id} className="shelf-check">
              <input
                type="checkbox"
                checked={selected.includes(p.id)}
                onChange={() => toggle(p.id)}
              />
              {p.name}
            </label>
          ))}
        </div>
        <small className="shelf-attrib">Streaming data by JustWatch</small>
      </section>
      <SharingSection />
      <section className="shelf-section">
        <h2 className="shelf-h">Import</h2>
        <p className="stat-note">Bring your history over from Letterboxd or IMDb.</p>
        <Link to="/import" className="see-all">Import ratings and watchlist</Link>
      </section>
      {note && <p className="tracker-note">{note}</p>}
    </div>
  );
}

export default Settings;
