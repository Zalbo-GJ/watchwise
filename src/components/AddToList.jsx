import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiList, FiPlus } from "react-icons/fi";
import { useShelf } from "../shelf/ShelfContext";
import { useGuard } from "../shelf/useGuard";

const has = (list, title) =>
  list.items.some((i) => i.mediaType === title.mediaType && i.tmdbId === title.id);

// "Add to list": tick the lists a title belongs to, or start a new one with it.
function AddToList({ title }) {
  const { lists, toggleInList, createList } = useShelf();
  const { guard } = useGuard();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const box = useRef(null);
  const count = lists.filter((l) => has(l, title)).length;

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const create = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const n = name;
    setName("");
    guard(() => createList(n, [{
      mediaType: title.mediaType, tmdbId: title.id, title: title.title, posterPath: title.posterPath ?? null, year: title.year ?? "",
    }]));
  };

  return (
    <div className="add-to-list" ref={box}>
      <button
        type="button"
        className="tracker-btn"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
      >
        <FiList aria-hidden="true" /> {count ? `In ${count} list${count === 1 ? "" : "s"}` : "Add to list"}
      </button>
      {open && (
        <div className="list-pop" role="group" aria-label="Your lists">
          {lists.length > 0 ? (
            <ul>
              {lists.map((l) => (
                <li key={l.id}>
                  <label className="list-pop-item">
                    <input type="checkbox" checked={has(l, title)} onChange={() => guard(() => toggleInList(l.id, title))} />
                    <span className="list-pop-check" aria-hidden="true">{has(l, title) && <FiCheck />}</span>
                    <span>{l.name}</span>
                    <small>{l.items.length}</small>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="stat-note">No lists yet. Start one with this title.</p>
          )}
          <form className="list-pop-new" onSubmit={create}>
            <label htmlFor="new-list-name" className="sr-only">New list name</label>
            <input id="new-list-name" placeholder="New list…" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="icon-btn" aria-label="Create list" disabled={!name.trim()}>
              <FiPlus aria-hidden="true" />
            </button>
          </form>
          <Link to="/lists" className="see-all">All lists</Link>
        </div>
      )}
    </div>
  );
}

export default AddToList;
