import { Link } from "react-router-dom";
import { FiGlobe, FiLock } from "react-icons/fi";
import { img } from "../api/tmdb";

// A list preview: a four-poster mosaic, name, count and whether it's public.
function ListCard({ list, showPrivacy = false }) {
  const posters = list.items.slice(0, 4);
  return (
    <Link to={`/list/${list.id}`} className="list-card">
      <span className="list-mosaic" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) =>
          posters[i] && img(posters[i].posterPath, "w185") ? (
            <img key={i} src={img(posters[i].posterPath, "w185")} alt="" loading="lazy" />
          ) : (
            <span key={i} />
          ),
        )}
      </span>
      <span className="list-card-name">{list.name}</span>
      <small>
        {list.items.length} title{list.items.length === 1 ? "" : "s"}
        {showPrivacy && (list.public ? <> · <FiGlobe aria-hidden="true" /> Public</> : <> · <FiLock aria-hidden="true" /> Private</>)}
      </small>
    </Link>
  );
}

export default ListCard;
