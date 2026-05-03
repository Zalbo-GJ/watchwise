import { useEffect, useState } from "react";
import { searchMulti, img, titleKey } from "../../api/tmdb";

const MAX_SUGGESTIONS = 8;

function TitlePicker({ seeds, max = 5, onAdd, onRemove, children }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const full = seeds.length >= max;

  useEffect(() => {
    if (query.trim().length < 2 || full) {
      setResults([]);
      return undefined;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      searchMulti(query.trim())
        .then((r) => {
          if (!cancelled) setResults(r.slice(0, MAX_SUGGESTIONS));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, full]);

  const choose = (title) => {
    onAdd(title);
    setQuery("");
    setResults([]);
  };

  return (
    <div className="rec-section">
      <h2 className="rec-h">What have you liked?</h2>
      <p className="rec-sub">Add 1 to {max} movies or series.</p>
      <div className="rec-chips">
        {seeds.map((s) => (
          <span className="rec-seed" data-testid="seed-chip" key={titleKey(s)}>
            {s.posterPath ? (
              <img src={img(s.posterPath, "w92")} alt="" />
            ) : (
              <span className="rec-seed-ph" />
            )}
            <span className="rec-seed-name">{s.title}</span>
            <button
              type="button"
              aria-label={`Remove ${s.title}`}
              onClick={() => onRemove(titleKey(s))}
            >
              ×
            </button>
          </span>
        ))}
        {children}
      </div>
      <div className="rec-search">
        <input
          type="search"
          value={query}
          disabled={full}
          placeholder={full ? "Seed limit reached" : "Search a movie or series"}
          onChange={(e) => setQuery(e.target.value)}
        />
        {results.length > 0 && (
          <ul className="rec-suggest">
            {results.map((r) => (
              <li key={titleKey(r)}>
                <button type="button" onClick={() => choose(r)}>
                  {r.posterPath ? (
                    <img src={img(r.posterPath, "w92")} alt="" />
                  ) : (
                    <span className="rec-seed-ph" />
                  )}
                  <span>
                    {r.title} {r.year && <small>({r.year})</small>}
                  </span>
                  <small className="rec-type">
                    {r.mediaType === "tv" ? "Series" : "Movie"}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default TitlePicker;
