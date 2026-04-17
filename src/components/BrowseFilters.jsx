import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiSliders, FiX } from "react-icons/fi";
import { LANGUAGES, RATINGS, RUNTIMES, SORTS, activeCount } from "../browse/filters";

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={`seg-btn${value === v ? " on" : ""}`}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function YearInput({ id, label, value, onCommit }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const v = /^\d{4}$/.test(draft) ? draft : "";
    if (v !== value) onCommit(v);
    else setDraft(value);
  };
  return (
    <label htmlFor={id} className="year-field">
      <span>{label}</span>
      <input
        id={id}
        inputMode="numeric"
        placeholder="Any"
        maxLength={4}
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </label>
  );
}

// Sort and filter controls for the Movies and Series pages. Every change is
// applied straight away through `set`, which writes it to the URL.
function BrowseFilters({ mediaType, filters: f, set, clear, genres, hasProviders, canHideWatched }) {
  const [open, setOpen] = useState(() => activeCount(f) > 0);
  const count = activeCount(f);
  const genreName = (id) => (genres.find((g) => g.id === id) || {}).name || "Genre";
  const runtimeLabel = (RUNTIMES[mediaType].find(([v]) => v === f.runtime) || [])[1];
  const langLabel = (LANGUAGES.find(([v]) => v === f.lang) || [])[1];
  const toggleGenre = (id) =>
    set({ genres: f.genres.includes(id) ? f.genres.filter((g) => g !== id) : [...f.genres, id] });

  const chips = [
    ...f.genres.map((id) => [`g${id}`, genreName(id), () => toggleGenre(id)]),
    f.rating && ["rating", `${f.rating}+ ★`, () => set({ rating: 0 })],
    (f.from || f.to) && ["years", `${f.from || "…"}–${f.to || "now"}`, () => set({ from: "", to: "" })],
    f.runtime && ["runtime", runtimeLabel, () => set({ runtime: "" })],
    f.lang && ["lang", langLabel, () => set({ lang: "" })],
    f.services && ["services", "On my services", () => set({ services: false })],
    f.hideWatched && ["hide", "Hiding watched", () => set({ hideWatched: false })],
  ].filter(Boolean);

  return (
    <div className="filters">
      <div className="filters-bar">
        <label className="sort-field">
          <span className="sr-only">Sort by</span>
          <select value={f.sort} onChange={(e) => set({ sort: e.target.value })}>
            {SORTS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        </label>
        <button
          type="button"
          className={`btn btn-glass filters-toggle${open ? " on" : ""}`}
          aria-expanded={open}
          aria-controls="filters-panel"
          onClick={() => setOpen((o) => !o)}
        >
          <FiSliders aria-hidden="true" /> Filters
          {count > 0 && <span className="filters-count">{count}</span>}
        </button>
        {chips.length > 0 && (
          <ul className="filter-chips" aria-label="Active filters">
            {chips.map(([key, text, remove]) => (
              <li key={key}>
                <button type="button" onClick={remove} aria-label={`Remove filter: ${text}`}>
                  {text} <FiX aria-hidden="true" />
                </button>
              </li>
            ))}
            <li><button type="button" className="filters-clear" onClick={clear}>Clear all</button></li>
          </ul>
        )}
      </div>

      {open && (
        <div id="filters-panel" className="filters-panel">
          <fieldset className="filter-group filter-genres">
            <legend>Genres</legend>
            <div className="genre-chips">
              {genres.length
                ? genres.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={f.genres.includes(g.id)}
                      className={`genre-chip${f.genres.includes(g.id) ? " on" : ""}`}
                      onClick={() => toggleGenre(g.id)}
                    >
                      {g.name}
                    </button>
                  ))
                : <span className="stat-note">Loading genres…</span>}
            </div>
            {f.genres.length > 1 && <p className="stat-note">Showing titles that match all selected genres.</p>}
          </fieldset>

          <fieldset className="filter-group">
            <legend>Rating</legend>
            <Segmented
              label="Minimum rating"
              options={RATINGS.map((r) => [r, r ? `${r}+ ★` : "Any"])}
              value={f.rating}
              onChange={(rating) => set({ rating })}
            />
          </fieldset>

          <fieldset className="filter-group">
            <legend>{mediaType === "tv" ? "First aired" : "Release year"}</legend>
            <div className="year-range">
              <YearInput id="year-from" label="From" value={f.from} onCommit={(from) => set({ from })} />
              <span aria-hidden="true">–</span>
              <YearInput id="year-to" label="To" value={f.to} onCommit={(to) => set({ to })} />
            </div>
          </fieldset>

          <fieldset className="filter-group">
            <legend>{mediaType === "tv" ? "Episode length" : "Runtime"}</legend>
            <Segmented label="Runtime" options={RUNTIMES[mediaType]} value={f.runtime} onChange={(runtime) => set({ runtime })} />
          </fieldset>

          <fieldset className="filter-group">
            <legend>Original language</legend>
            <select className="filter-select" value={f.lang} onChange={(e) => set({ lang: e.target.value })} aria-label="Original language">
              {LANGUAGES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
            </select>
          </fieldset>

          <fieldset className="filter-group">
            <legend>Your shelf</legend>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={f.services}
                disabled={!hasProviders}
                onChange={() => set({ services: !f.services })}
              />
              <span className="switch-track" aria-hidden="true" />
              <span>Only on my services</span>
            </label>
            {!hasProviders && (
              <p className="stat-note"><Link to="/settings" className="link-btn">Choose your services</Link> to use this.</p>
            )}
            {canHideWatched && (
              <label className="switch">
                <input type="checkbox" role="switch" checked={f.hideWatched} onChange={() => set({ hideWatched: !f.hideWatched })} />
                <span className="switch-track" aria-hidden="true" />
                <span>Hide what I've watched</span>
              </label>
            )}
          </fieldset>
        </div>
      )}
    </div>
  );
}

export default BrowseFilters;
