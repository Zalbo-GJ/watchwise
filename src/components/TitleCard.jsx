import { useState } from "react";
import { Link } from "react-router-dom";
import { AiFillStar } from "react-icons/ai";
import { FiArrowUpRight } from "react-icons/fi";
import { img } from "../api/tmdb";

const typeLabel = (t) => (t === "tv" ? "Series" : "Movie");

export function TitleCardSkeleton() {
  return (
    <div className="tcard tcard-skeleton" aria-hidden="true">
      <div className="tcard-poster shimmer" />
      <div className="skel-line" />
      <div className="skel-line short" />
    </div>
  );
}

function TitleCard({ title, showType = false }) {
  const [loaded, setLoaded] = useState(false);
  const poster = img(title.posterPath, "w342");
  const meta = [showType && typeLabel(title.mediaType), title.year].filter(Boolean).join(" · ");
  return (
    <Link to={`/title/${title.mediaType}/${title.id}`} className="tcard">
      <div className="tcard-poster">
        {title.voteAverage > 0 && (
          <span className="tcard-badge" aria-label={`Rated ${title.voteAverage.toFixed(1)}`}>
            <AiFillStar aria-hidden="true" />
            {title.voteAverage.toFixed(1)}
          </span>
        )}
        {poster ? (
          <img
            src={poster}
            alt=""
            loading="lazy"
            className={loaded ? "is-loaded" : ""}
            onLoad={() => setLoaded(true)}
          />
        ) : (
          <div className="poster-placeholder" />
        )}
        {title.overview && (
          <div className="tcard-overlay" aria-hidden="true">
            <p>{title.overview}</p>
            <span className="tcard-cta">
              View details <FiArrowUpRight />
            </span>
          </div>
        )}
      </div>
      <h3 className="tcard-title">{title.title}</h3>
      {meta && <p className="tcard-meta">{meta}</p>}
    </Link>
  );
}

export default TitleCard;
