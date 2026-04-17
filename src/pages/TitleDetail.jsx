import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AiFillStar } from "react-icons/ai";
import { FiArrowLeft } from "react-icons/fi";
import { getDetails, img, normalizeTitle } from "../api/tmdb";
import TrackerControls from "../shelf/TrackerControls";
import AddToList from "../components/AddToList";
import { useShelf } from "../shelf/ShelfContext";
import { defaultRegion, pickProviders, pickTrailer } from "../api/tmdbHelpers";
import TitleCard from "../components/TitleCard";

const fmtRuntime = (m) => (m ? `${Math.floor(m / 60)}h ${m % 60}m` : "");

function BackButton() {
  const navigate = useNavigate();
  return (
    <button className="back-btn" onClick={() => navigate(-1)}>
      <FiArrowLeft aria-hidden="true" /> Back
    </button>
  );
}

function TitleDetail({ region }) {
  const { mediaType, id } = useParams();
  const { profile } = useShelf();
  const activeRegion = region || profile?.region || defaultRegion();
  const [details, setDetails] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setError(false);
    getDetails(mediaType, id)
      .then((d) => {
        if (!cancelled) setDetails(d);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    window.scrollTo?.(0, 0);
    return () => {
      cancelled = true;
    };
  }, [mediaType, id]);

  if (error) {
    return (
      <div className="container status-msg">
        <BackButton />
        <p>Could not load this title.</p>
      </div>
    );
  }
  if (!details) {
    return <div className="status-msg">Loading...</div>;
  }

  const name = details.title || details.name;
  const backdrop = img(details.backdrop_path, "original");
  const poster = img(details.poster_path, "w500");
  const trailer = pickTrailer(details.videos);
  const providers = pickProviders(details["watch/providers"], activeRegion);
  const cast = ((details.credits && details.credits.cast) || [])
    .slice(0, 14)
    .filter((c) => c.profile_path);
  const similar = ((details.similar && details.similar.results) || []).map((r) =>
    normalizeTitle(r, mediaType)
  );
  const date = details.release_date || details.first_air_date || "";
  const runtime =
    mediaType === "tv"
      ? details.number_of_seasons
        ? `${details.number_of_seasons} season${details.number_of_seasons > 1 ? "s" : ""}`
        : ""
      : fmtRuntime(details.runtime);

  return (
    <div>
      <section className="detail-hero">
        {backdrop && <img className="detail-backdrop" src={backdrop} alt="" />}
        <div className="container detail-inner">
          <div className="detail-poster">
            {poster ? <img src={poster} alt={name} /> : <div className="poster-placeholder" />}
          </div>
          <div>
            <BackButton />
            <p className="eyebrow">{mediaType === "tv" ? "Series" : "Movie"}</p>
            <h2 className="detail-title">{name}</h2>
            {details.tagline && <p className="detail-tagline">{details.tagline}</p>}
            <div className="detail-meta">
              {details.vote_average > 0 && (
                <span className="rating">
                  <AiFillStar aria-hidden="true" /> {details.vote_average.toFixed(1)}
                </span>
              )}
              {date && <span>{date.slice(0, 4)}</span>}
              {runtime && <span>{runtime}</span>}
            </div>
            <ul className="genres">
              {(details.genres || []).slice(0, 5).map((genre) => (
                <li key={genre.id}>{genre.name}</li>
              ))}
            </ul>
            <p className="detail-overview">{details.overview}</p>

            <div className="panel">
              <p className="panel-label">Where to watch · {activeRegion}</p>
              {providers.length ? (
                <>
                  <div className="providers">
                    {providers.map((p) => (
                      <img key={p.id} src={img(p.logoPath, "w92")} alt={p.name} title={p.name} />
                    ))}
                  </div>
                  <small className="attrib">Streaming data by JustWatch</small>
                </>
              ) : (
                <p className="muted">Not streaming in {activeRegion}</p>
              )}
            </div>

            <div className="panel">
              <p className="panel-label">Your shelf</p>
              <TrackerControls title={normalizeTitle(details, mediaType)} details={details} />
              <AddToList title={normalizeTitle(details, mediaType)} />
            </div>
          </div>
        </div>
      </section>

      <div className="container">
        {trailer && (
          <section className="section">
            <h2 className="section-title" style={{ marginBottom: 20 }}>Trailer</h2>
            <div className="trailer-frame">
              <iframe
                title={`${name} trailer`}
                src={`https://www.youtube-nocookie.com/embed/${trailer}`}
                allow="encrypted-media; picture-in-picture"
                allowFullScreen
              />
            </div>
          </section>
        )}

        {cast.length > 0 && (
          <section className="section">
            <h2 className="section-title" style={{ marginBottom: 20 }}>Cast</h2>
            <ul className="rail cast">
              {cast.map((c, i) => (
                <li className="cast-card" key={i}>
                  <div className="cast-photo">
                    <img src={img(c.profile_path, "w185")} alt="" loading="lazy" />
                  </div>
                  <p className="cast-name">{c.name}</p>
                  <p className="cast-role">{c.character}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {similar.length > 0 && (
          <section className="section">
            <h2 className="section-title" style={{ marginBottom: 20 }}>
              Similar {mediaType === "tv" ? "Series" : "Movies"}
            </h2>
            <div className="rail">
              {similar.map((s) => (
                <TitleCard key={`${s.mediaType}_${s.id}`} title={s} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default TitleDetail;
