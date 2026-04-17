import { useEffect, useState, useContext } from "react";
import { SearchContext } from "../searchContext";
import { searchMulti } from "../api/tmdb";
import TitleCard from "./TitleCard";

function Search() {
  const [result, setResult] = useState([]);
  const [loading, setLoading] = useState(false);
  const { search } = useContext(SearchContext);

  useEffect(() => {
    let cancelled = false;
    if (search.trim().length < 2) {
      setResult([]);
      return undefined;
    }
    setLoading(true);
    const t = setTimeout(() => {
      searchMulti(search)
        .then((r) => !cancelled && setResult(r.filter((x) => x.mediaType !== "person")))
        .catch(() => !cancelled && setResult([]))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [search]);

  return (
    <div className="container">
      <header className="page-hero">
        <p className="eyebrow">Search</p>
        <h1>{search ? <>Results for “{search}”</> : "Search titles"}</h1>
      </header>
      {result.length ? (
        <div className="grid">
          {result.map((t) => (
            <TitleCard key={`${t.mediaType}_${t.id}`} title={t} showType />
          ))}
        </div>
      ) : (
        <p className="search-empty">
          {loading ? "Searching…" : search.length < 2 ? "Type at least two letters in the search bar." : "No matches. Try another title."}
        </p>
      )}
    </div>
  );
}

export default Search;
