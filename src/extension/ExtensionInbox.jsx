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

export default ExtensionInbox;
