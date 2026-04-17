import { Link } from "react-router-dom";
import { FiArrowRight } from "react-icons/fi";
import Rail from "../components/Rail";
import { useAsync } from "../hooks/useAsync";
import { useShelf } from "../shelf/ShelfContext";
import { defaultRegion } from "../api/tmdbHelpers";
import { becauseYouRated, freshOnly, newOnServices, topRatedSeeds } from "./personal";

const MIN_ITEMS = 4;

function BecauseRail({ seed }) {
  const { entries, dismissed } = useShelf();
  const recs = useAsync(() => becauseYouRated(seed), [seed.mediaType, seed.tmdbId]);
  const items = recs.data && freshOnly(recs.data, entries, dismissed);
  if (items && items.length < MIN_ITEMS) return null;
  return (
    <Rail
      eyebrow={`For you · you gave it ${"★".repeat(seed.rating)}`}
      title={`Because you rated ${seed.title}`}
      items={items}
      showType
    />
  );
}

function ServicesRail({ providers, region }) {
  const { entries, dismissed } = useShelf();
  const recent = useAsync(() => newOnServices({ providers, region }), [providers.join(","), region]);
  const items = recent.data && freshOnly(recent.data, entries, dismissed);
  if (items && items.length < MIN_ITEMS) return null;
  return <Rail eyebrow={`For you · ${region}`} title="New on your services" items={items} showType />;
}

// Rows built from your shelf and settings. Nothing shows until there's
// something to personalise from, apart from a nudge to pick your services.
function PersonalRails() {
  const { entries, profile, ready } = useShelf();
  if (!ready) return null;
  const seeds = topRatedSeeds(entries);
  const providers = (profile && profile.providers) || [];
  const region = (profile && profile.region) || defaultRegion();

  return (
    <>
      {seeds.map((s) => (
        <BecauseRail key={`${s.mediaType}_${s.tmdbId}`} seed={s} />
      ))}
      {providers.length > 0 ? (
        <ServicesRail providers={providers} region={region} />
      ) : (
        <div className="nudge">
          <p>
            <strong>See what's new on your services.</strong> Choose the ones you subscribe to and
            Watchwise adds a row of fresh arrivals here.
          </p>
          <Link to="/settings" className="see-all">
            Choose services <FiArrowRight aria-hidden="true" />
          </Link>
        </div>
      )}
    </>
  );
}

export default PersonalRails;
