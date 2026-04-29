import { Link } from "react-router-dom";
import { FiArrowRight } from "react-icons/fi";
import { useShelf } from "../shelf/ShelfContext";
import { useShelfDetails } from "../stats/useShelfDetails";
import { computeStats } from "../stats/compute";
import { img } from "../api/tmdb";

const fmt = (n, digits = 1) => (n == null ? "–" : n.toFixed(digits));

function Tile({ label, value, note }) {
  return (
    <div className="stat-tile">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {note && <p className="stat-note">{note}</p>}
    </div>
  );
}

function gapNote(gap) {
  if (gap == null) return "Rate a few titles to compare with TMDB";
  if (Math.abs(gap) < 0.1) return "Right in line with TMDB";
  return `${fmt(Math.abs(gap))}★ ${gap > 0 ? "kinder" : "tougher"} than TMDB`;
}

// Vertical bars, one series: titles finished per month.
function MonthChart({ months }) {
  const max = Math.max(1, ...months.map((m) => m.count));
  const peak = months.reduce((a, b) => (b.count > a.count ? b : a), months[0]);
  return (
    <figure className="stat-card">
      <figcaption className="stat-card-title">Titles finished per month</figcaption>
      <div className="month-chart" aria-hidden="true">
        {months.map((m) => (
          <div key={m.key} className="month-col" tabIndex={-1} data-tip={`${m.label}: ${m.count}`}>
            <div className="month-track">
              {peak.count > 0 && m.key === peak.key && <span className="month-peak">{m.count}</span>}
              <div className="month-bar" style={{ height: `${(m.count / max) * 100}%` }} />
            </div>
            <span className="month-label">{m.label}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>Titles finished per month</caption>
        <tbody>
          {months.map((m) => (
            <tr key={m.key}><th scope="row">{m.key}</th><td>{m.count}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

// Horizontal bars with the name and count written out, so nothing relies on colour.
function BarList({ title, rows, empty }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <figure className="stat-card">
      <figcaption className="stat-card-title">{title}</figcaption>
      {rows.every((r) => !r.count) ? (
        <p className="stat-note">{empty}</p>
      ) : (
        <ul className="bar-list">
          {rows.map((r) => (
            <li key={r.label}>
              <span className="bar-name">{r.label}</span>
              <span className="bar-track">{r.count > 0 && <span className="bar-fill" style={{ width: `${(r.count / max) * 100}%` }} />}</span>
              <span className="bar-count">{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

function Stats() {
  const { entries, ready } = useShelf();
  const list = [...entries.values()].filter((e) => e.status === "watched" || e.status === "watching");
  const { details, loaded, total } = useShelfDetails(list);

  if (!ready) return <div className="shelf-page"><p className="shelf-status">Loading your stats...</p></div>;

  if (!list.length) {
    return (
      <div className="shelf-page stats-page">
        <h1 className="shelf-title">Your stats</h1>
        <div className="shelf-empty">
          <p>Mark a few titles as Watching or Watched and your stats show up here.</p>
          <Link to="/recommend" className="shelf-link">Find something with Pick for me</Link>
        </div>
      </div>
    );
  }

  const s = computeStats(entries, details);
  const fav = s.year.favourite;

  return (
    <div className="shelf-page stats-page">
      <div className="stats-head">
        <h1 className="shelf-title">Your stats</h1>
        {loaded < total && (
          <p className="stat-note" role="status">Counting runtimes… {loaded} of {total}</p>
        )}
      </div>

      <div className="stat-tiles">
        <Tile label="Films watched" value={s.films} />
        <Tile label="Series finished" value={s.series} note={s.watching ? `${s.watching} in progress` : null} />
        <Tile label="Hours watched" value={s.hours.toLocaleString()} note="Including episodes so far" />
        <Tile label="Your average" value={s.yourAverage == null ? "–" : `${fmt(s.yourAverage)}★`} note={gapNote(s.ratingGap)} />
      </div>

      <section className="year-card" aria-labelledby="year-title">
        <div>
          <p className="eyebrow">Year in review</p>
          <h2 id="year-title">
            {s.year.year}: <span className="highlight">{s.year.count} title{s.year.count === 1 ? "" : "s"}</span>,{" "}
            {s.year.hours} hours
          </h2>
          {fav ? (
            <p>
              Your favourite so far is{" "}
              <Link to={`/title/${fav.mediaType}/${fav.tmdbId}`}>{fav.title}</Link>, rated {"★".repeat(fav.rating)}.
            </p>
          ) : (
            <p>Rate what you finish this year and your favourite shows up here.</p>
          )}
        </div>
        {fav && img(fav.posterPath, "w185") && (
          <img className="year-poster" src={img(fav.posterPath, "w185")} alt="" />
        )}
      </section>

      <div className="stat-grid">
        <MonthChart months={s.months} />
        <BarList
          title="Top genres"
          rows={s.genres.map((g) => ({ label: g.name, count: g.count }))}
          empty="Genres appear once runtimes are counted."
        />
        <BarList
          title="How you rate"
          rows={[...s.ratings].reverse().map((r) => ({ label: "★".repeat(r.stars), count: r.count }))}
          empty="No ratings yet."
        />
      </div>

      <Link to="/shelf" className="see-all">Back to My shelf <FiArrowRight aria-hidden="true" /></Link>
    </div>
  );
}

export default Stats;
