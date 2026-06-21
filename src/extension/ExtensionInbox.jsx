// "Added by the extension": what the browser extension saved to the shelf,
// with Undo, a way to confirm ambiguous matches and fix the episode.
import { useEffect, useId, useState } from "react";
import { useShelf } from "../shelf/ShelfContext";
import { useGuard } from "../shelf/useGuard";
import { EpisodePicker } from "../shelf/TrackerControls";
import { getDetails, img, searchMulti } from "../api/tmdb";
import { canUndo, subscribeInbox, updateItem } from "./inboxStore";
import { confirmMatch, fixEpisode, undoItem } from "./apply";

// Search results must match the detection: a show for an episode, a film for a movie.
const typeFor = (d) => (d.kind === "episode" ? "tv" : "movie");

const LIMIT = 8;
const HINTS = {
  older: "Only the latest can be undone",
  changed: "You've changed this since",
};

export function timeAgo(at, now = Date.now()) {
  const mins = Math.floor((now - at) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function Poster({ title }) {
  const src = title && img(title.posterPath, "w92");
  return src ? (
    <img className="ext-inbox-poster" src={src} alt="" />
  ) : (
    <div className="ext-inbox-poster poster-placeholder" />
  );
}

function Candidate({ title, onPick }) {
  return (
    <li className="ext-inbox-cand">
      <Poster title={title} />
      <span className="ext-inbox-name">{title.title}</span>
      <button type="button" className="tracker-btn" onClick={() => onPick(title)}>
        This one
      </button>
    </li>
  );
}

function Search({ mediaType, onPick }) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const run = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    try {
      const found = await searchMulti(query.trim());
      setResults(found.filter((t) => t.mediaType === mediaType));
    } catch (err) {
      setResults([]);
    }
  };
  return (
    <div className="ext-inbox-search">
      <form className="tracker-row" onSubmit={run}>
        <label className="sr-only" htmlFor={inputId}>Find the right title</label>
        <input
          id={inputId}
          className="shelf-select"
          placeholder="Find the right title"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="tracker-btn">Search</button>
      </form>
      {results && (
        <ul className="ext-inbox-cands">
          {results.slice(0, 5).map((t) => (
            <Candidate key={`${t.mediaType}_${t.id}`} title={t} onPick={onPick} />
          ))}
        </ul>
      )}
    </div>
  );
}

function FixEpisode({ item, onPick }) {
  const [details, setDetails] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    getDetails("tv", item.title.id)
      .then((d) => live && setDetails(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [item.title.id]);
  if (failed) return <p className="tracker-progress">Couldn't load episodes</p>;
  if (!details) return <p className="tracker-progress">Loading…</p>;
  return <EpisodePicker progress={item.saved && item.saved.progress} details={details} onPick={onPick} />;
}

function Row({ item, entry, shelfApi }) {
  const { guard } = useGuard();
  const [fixing, setFixing] = useState(false);
  const d = item.detection;
  const name = (item.title && item.title.title) || d.show;
  const isEpisode = d.kind === "episode";
  const pick = (title) => guard(() => confirmMatch(item.id, title, shelfApi));
  const dismiss = () => updateItem(item.id, { state: "dismissed" });

  let body = null;
  if (item.state === "saved") {
    const can = canUndo(item, entry);
    body = (
      <>
        <div className="tracker-row">
          <button
            type="button"
            className="tracker-btn"
            disabled={!can.ok}
            onClick={() => guard(() => undoItem(item.id, shelfApi))}
          >
            Undo
          </button>
          {isEpisode && item.title && (
            <button type="button" className="tracker-btn" onClick={() => setFixing((f) => !f)}>
              Fix episode
            </button>
          )}
          {!can.ok && can.reason && <small className="ext-inbox-hint">{HINTS[can.reason]}</small>}
        </div>
        {fixing && (
          <FixEpisode
            item={item}
            onPick={(target) =>
              guard(async () => {
                await fixEpisode(item.id, target, shelfApi);
                setFixing(false);
              })
            }
          />
        )}
      </>
    );
  } else if (item.state === "ambiguous") {
    body = (
      <>
        <p className="ext-inbox-q">Is this the right show?</p>
        <ul className="ext-inbox-cands">
          {(item.candidates || []).map((t) => (
            <Candidate key={`${t.mediaType}_${t.id}`} title={t} onPick={pick} />
          ))}
        </ul>
        <button type="button" className="tracker-btn" onClick={dismiss}>Dismiss</button>
      </>
    );
  } else if (item.state === "unmatched") {
    body = (
      <>
        <p className="ext-inbox-q">Couldn't find this one</p>
        <Search mediaType={typeFor(d)} onPick={pick} />
        <button type="button" className="tracker-btn" onClick={dismiss}>Dismiss</button>
      </>
    );
  } else if (item.state === "undone") {
    body = <small className="ext-inbox-hint">Undone</small>;
  }

  return (
    <li className="ext-inbox-row">
      {item.state === "saved" || item.state === "undone" ? <Poster title={item.title} /> : null}
      <div className="ext-inbox-main">
        <div className="ext-inbox-line">
          <strong className="ext-inbox-name">{name}</strong>
          {isEpisode && d.season != null && (
            <span className="tracker-progress">S{d.season} · E{d.episode}</span>
          )}
          <small className="ext-inbox-time">{timeAgo(item.at)}</small>
        </div>
        {body}
      </div>
    </li>
  );
}

function ExtensionInbox() {
  const { entries, restoreEntry, removeTitle } = useShelf();
  const [inbox, setInbox] = useState({ items: [], seen: false });
  const [all, setAll] = useState(false);
  useEffect(() => subscribeInbox(setInbox), []);

  const items = inbox.items.filter((i) => i.state !== "dismissed").sort((a, b) => b.at - a.at);
  if (!inbox.seen && items.length === 0) return null;
  const shown = all ? items : items.slice(0, LIMIT);
  const shelfApi = { entries, restoreEntry, removeTitle };

  return (
    <section className="shelf-section ext-inbox" aria-labelledby="ext-inbox-h">
      <h2 id="ext-inbox-h">Added by the extension</h2>
      {items.length === 0 ? (
        <p className="tracker-progress">Nothing added yet.</p>
      ) : (
        <ul className="ext-inbox-list">
          {shown.map((i) => (
            <Row key={i.id} item={i} entry={entries.get(i.titleKey)} shelfApi={shelfApi} />
          ))}
        </ul>
      )}
      {!all && items.length > LIMIT && (
        <button type="button" className="see-all" onClick={() => setAll(true)}>
          Show all
        </button>
      )}
    </section>
  );
}

export default ExtensionInbox;
