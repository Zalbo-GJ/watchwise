import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { discoverPage, getGenres, getPopular } from "../api/tmdb";
import { defaultRegion } from "../api/tmdbHelpers";
import { useShelf } from "../shelf/ShelfContext";
import { DEFAULTS, isPlainPopular, parseFilters, toDiscover, toParams } from "../browse/filters";
import TitleCard from "./TitleCard";
import BrowseFilters from "./BrowseFilters";

function Pager({ page, setPage, last, className = "" }) {
  return (
    <div className={`pager ${className}`}>
      <button className="btn btn-glass" onClick={() => setPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
        <FiChevronLeft aria-hidden="true" /> Prev
      </button>
      <span className="page-num">Page {page}{last > 1 ? ` of ${last.toLocaleString()}` : ""}</span>
      <button className="btn btn-glass" onClick={() => setPage(page + 1)} disabled={page >= last} aria-label="Next page">
        Next <FiChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}

function Browse({ mediaType, heading, blurb }) {
  const [params, setParams] = useSearchParams();
  const f = useMemo(() => parseFilters(params), [params]);
  const { entries, profile } = useShelf();
  const providers = (profile && profile.providers) || [];
  const region = (profile && profile.region) || defaultRegion();
  const [data, setData] = useState({ items: null, totalPages: 1, totalResults: null, error: false });
  const [genres, setGenres] = useState([]);

  useEffect(() => {
    let cancelled = false;
    getGenres(mediaType).then((g) => !cancelled && setGenres(g)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mediaType]);

  const query = JSON.stringify(toDiscover(mediaType, f, { providers, region }));
  useEffect(() => {
    let cancelled = false;
    setData((d) => ({ ...d, items: null, error: false }));
    const load = isPlainPopular(f)
      ? getPopular(mediaType, f.page).then((results) => ({ results, totalPages: 500, totalResults: null }))
      : discoverPage(mediaType, JSON.parse(query));
    load
      .then((r) => !cancelled && setData({ items: r.results, totalPages: r.totalPages, totalResults: r.totalResults, error: false }))
      .catch(() => !cancelled && setData({ items: [], totalPages: 1, totalResults: null, error: true }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaType, query]);

  // Any filter change goes back to page 1; paging keeps the filters.
  const set = (patch) => setParams(toParams({ ...f, ...patch, page: patch.page || 1 }), { replace: !("page" in patch) });
  const clear = () => setParams(toParams({ ...DEFAULTS, sort: f.sort }), { replace: true });
  const setPage = (p) => {
    set({ page: Math.max(1, p) });
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };

  const watched = (t) => {
    const e = entries.get(`${mediaType}_${t.id}`);
    return e && e.status === "watched";
  };
  const items = data.items && (f.hideWatched ? data.items.filter((t) => !watched(t)) : data.items);
  const hasWatched = [...entries.values()].some((e) => e.status === "watched" && e.mediaType === mediaType);
  const plain = isPlainPopular(f) && !f.hideWatched;

  return (
    <div className="container">
      <header className="page-hero section-head">
        <div>
          <p className="eyebrow">{plain ? "Popular right now" : "Filtered"}</p>
          <h1>{heading}</h1>
          {plain && f.sort === "popular" && <p>{blurb}</p>}
        </div>
        <Pager page={f.page} setPage={setPage} last={data.totalPages} />
      </header>

      <BrowseFilters
        mediaType={mediaType}
        filters={f}
        set={set}
        clear={clear}
        genres={genres}
        hasProviders={providers.length > 0}
        canHideWatched={hasWatched || f.hideWatched}
      />
      {data.totalResults != null && !data.error && (
        <p className="results-count" role="status">{data.totalResults.toLocaleString()} title{data.totalResults === 1 ? "" : "s"}</p>
      )}

      {data.error ? (
        <p className="status-msg">Couldn't load titles. Check your connection and try again.</p>
      ) : items && items.length === 0 ? (
        <div className="shelf-empty">
          <p>No titles match these filters.</p>
          <button type="button" className="shelf-link link-btn" onClick={clear}>Clear filters</button>
        </div>
      ) : (
        <div className="grid" aria-busy={!items}>
          {(items || []).map((t) => (
            <TitleCard key={t.id} title={{ ...t, mediaType }} />
          ))}
        </div>
      )}
      {items && items.length > 0 && <Pager page={f.page} setPage={setPage} last={data.totalPages} className="pager-bottom" />}
    </div>
  );
}

export default Browse;
