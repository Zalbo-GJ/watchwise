import { Link } from "react-router-dom";
import { img } from "../api/tmdb";

// A compact poster grid for shelf-shaped items ({ mediaType, tmdbId, title, posterPath, rating }).
function PosterGrid({ items, onRemove }) {
  return (
    <ul className="poster-grid">
      {items.map((t) => {
        const poster = img(t.posterPath, "w342");
        return (
          <li key={`${t.mediaType}_${t.tmdbId}`}>
            <Link to={`/title/${t.mediaType}/${t.tmdbId}`} className="poster-grid-link">
              <span className="poster-grid-img">
                {poster ? <img src={poster} alt="" loading="lazy" /> : <span className="poster-placeholder" />}
                {t.rating > 0 && (
                  <span className="poster-grid-stars" aria-label={`${t.rating} of 5 stars`}>{"★".repeat(t.rating)}</span>
                )}
              </span>
              <span className="poster-grid-title">{t.title}</span>
              {t.year && <small>{t.year}</small>}
            </Link>
            {onRemove && (
              <button type="button" className="poster-grid-remove" onClick={() => onRemove(t)} aria-label={`Remove ${t.title}`}>
                Remove
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default PosterGrid;
