import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiSearch, FiCornerDownLeft } from "react-icons/fi";
import { img, searchMulti } from "../api/tmdb";

export const OPEN_EVENT = "watchwise:palette";

export const PAGES = [
  { label: "Home", to: "/", key: "h" },
  { label: "Pick for me", to: "/recommend", key: "p" },
  { label: "My shelf", to: "/shelf", key: "s" },
  { label: "Your stats", to: "/stats" },
  { label: "My lists", to: "/lists", key: "l" },
  { label: "Watch together", to: "/together" },
  { label: "Movies", to: "/movie" },
  { label: "Tv Series", to: "/tv" },
  { label: "Settings", to: "/settings" },
  { label: "Import from Letterboxd or IMDb", to: "/import" },
];

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
export const MOD = isMac ? "⌘" : "Ctrl";

const typing = (el) =>
  el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

// Ctrl/⌘ K opens the palette from anywhere; single keys work when you're not typing.
function useShortcuts(open, setOpen) {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (open || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key === "/") {
        const field = [...document.querySelectorAll(".nav-search input")].find((i) => i.offsetParent);
        if (field) {
          e.preventDefault();
          field.focus();
        }
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setOpen(true);
        return;
      }
      const page = PAGES.find((p) => p.key === e.key);
      if (page) navigate(page.to);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [open, setOpen, navigate]);
}

function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [titles, setTitles] = useState([]);
  const [active, setActive] = useState(0);
  const input = useRef(null);
  const returnFocus = useRef(null);
  const navigate = useNavigate();
  useShortcuts(open, setOpen);

  useEffect(() => {
    if (open) {
      returnFocus.current = document.activeElement;
      setQuery("");
      setTitles([]);
      setActive(0);
      setTimeout(() => input.current && input.current.focus(), 0);
    } else if (returnFocus.current && returnFocus.current.focus) {
      returnFocus.current.focus();
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setTitles([]);
      return undefined;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      searchMulti(q)
        .then((r) => !cancelled && setTitles(r.slice(0, 6)))
        .catch(() => !cancelled && setTitles([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  const q = query.trim().toLowerCase();
  const pages = PAGES.filter((p) => !q || p.label.toLowerCase().includes(q));
  const items = [
    ...pages.map((p) => ({ id: `page-${p.to}`, kind: "Go to", label: p.label, to: p.to, hint: p.key })),
    ...titles.map((t) => ({
      id: `title-${t.mediaType}-${t.id}`,
      kind: t.mediaType === "tv" ? "Series" : "Movie",
      label: t.title,
      meta: t.year,
      poster: img(t.posterPath, "w92"),
      to: `/title/${t.mediaType}/${t.id}`,
    })),
  ];
  const current = Math.min(active, Math.max(0, items.length - 1));

  const go = useCallback(
    (item) => {
      setOpen(false);
      navigate(item.to);
    },
    [navigate],
  );

  if (!open) return null;

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((current + 1) % Math.max(1, items.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current - 1 + items.length) % Math.max(1, items.length));
    } else if (e.key === "Enter" && items[current]) {
      e.preventDefault();
      go(items[current]);
    } else if (e.key === "Tab") {
      e.preventDefault();
    }
  };

  return (
    <div className="palette-backdrop" onMouseDown={() => setOpen(false)}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="palette-input">
          <FiSearch aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[current] ? items[current].id : undefined}
            aria-label="Search titles or jump to a page"
            placeholder="Search titles or jump to a page"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="palette-list" role="listbox" className="palette-list" aria-label="Results">
          {items.map((item, i) => (
            <li
              key={item.id}
              id={item.id}
              role="option"
              aria-selected={i === current}
              className={`palette-item${i === current ? " on" : ""}`}
              onMouseMove={() => i !== current && setActive(i)}
              onClick={() => go(item)}
            >
              {item.poster !== undefined ? (
                item.poster ? <img src={item.poster} alt="" /> : <span className="palette-thumb" />
              ) : null}
              <span className="palette-kind">{item.kind}</span>
              <span className="palette-label">
                {item.label}
                {item.meta && <small> {item.meta}</small>}
              </span>
              {item.hint && <kbd>{item.hint.toUpperCase()}</kbd>}
              {i === current && <FiCornerDownLeft aria-hidden="true" className="palette-enter" />}
            </li>
          ))}
          {q.length >= 2 && !titles.length && !pages.length && (
            <li className="palette-empty" role="presentation">Searching…</li>
          )}
        </ul>
        <p className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>/</kbd> search</span>
          <span><kbd>H</kbd> <kbd>P</kbd> <kbd>S</kbd> <kbd>L</kbd> home · pick · shelf · lists</span>
          <span><kbd>{MOD}</kbd><kbd>K</kbd> toggle</span>
        </p>
      </div>
    </div>
  );
}

export default CommandPalette;
