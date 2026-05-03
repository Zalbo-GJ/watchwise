import { Link } from "react-router-dom";
import { FiPlay, FiThumbsDown } from "react-icons/fi";
import { img } from "../../api/tmdb";

export function reasonText(reason) {
  return reason.kind === "seed"
    ? `Because you liked ${reason.seed.title}`
    : "Matches your mood";
}

function ResultCard({ pick, onReject, actionsSlot, moodLabels = [] }) {
  const poster = img(pick.posterPath, "w342");
  return (
    <article className="rec-card">
      <Link to={`/title/${pick.mediaType}/${pick.id}`} className="rec-poster">
        {poster ? (
          <img src={poster} alt={pick.title} />
        ) : (
          <div className="poster-placeholder" />
        )}
      </Link>
      <div className="rec-body">
        <h3>
          {pick.title} {pick.year && <small>({pick.year})</small>}
        </h3>
        <p className="rec-reason">{reasonText(pick.reason)}</p>
        {moodLabels.length > 0 && (
          <div className="rec-tags">
            {moodLabels.map((l) => (
              <span key={l}>{l}</span>
            ))}
          </div>
        )}
        {pick.providers.length > 0 && (
          <div className="rec-providers">
            {pick.providers.map((p) => (
              <img key={p.id} src={img(p.logoPath, "w92")} alt={p.name} title={p.name} />
            ))}
            <small className="rec-attrib">Streaming data by JustWatch</small>
          </div>
        )}
        <div className="rec-actions">
          <Link className="rec-btn" to={`/title/${pick.mediaType}/${pick.id}`}>
            <FiPlay aria-hidden="true" /> Trailer
          </Link>
          <button type="button" className="rec-btn ghost" onClick={onReject}>
            <FiThumbsDown aria-hidden="true" /> Not this
          </button>
          {actionsSlot}
        </div>
      </div>
    </article>
  );
}

export default ResultCard;
