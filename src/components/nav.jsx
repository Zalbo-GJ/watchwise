import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { useContext, useEffect, useState } from "react";
import { FiSearch, FiMenu, FiX } from "react-icons/fi";
import { MdOutlineSlowMotionVideo } from "react-icons/md";
import { SearchContext } from "../searchContext";
import AuthNav from "../auth/AuthNav";
import { useEpisodeAlerts } from "../shelf/useEpisodeAlerts";
import { MOD, OPEN_EVENT } from "./CommandPalette";

function SearchField({ className, id }) {
  const { search, setSearch } = useContext(SearchContext);
  const navigate = useNavigate();
  const onChange = (e) => {
    setSearch(e.target.value);
    if (e.target.value.trim().length >= 2) navigate("/srch");
  };
  return (
    <form className={className} role="search" onSubmit={(e) => { e.preventDefault(); navigate("/srch"); }}>
      <label htmlFor={id} className="sr-only">Search movies and series</label>
      <FiSearch aria-hidden="true" />
      <input id={id} type="search" placeholder="Search titles" value={search} onChange={onChange} />
    </form>
  );
}

function Nav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const close = () => setOpen(false);
  const { pathname } = useLocation();
  const { newCount } = useEpisodeAlerts();

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={`site-nav${scrolled || open ? " is-scrolled" : ""}`}>
      <nav className="container" aria-label="Main">
        <Link to="/" className="brand" onClick={close} aria-label="Watchwise home">
          <MdOutlineSlowMotionVideo aria-hidden="true" />
          <span>Watch<em>wise</em></span>
        </Link>
        <div id="nav-links" className={`nav-links${open ? " open" : ""}`}>
          <NavLink to="/" end onClick={close}>Home</NavLink>
          <NavLink to="/movie" onClick={close}>Movies</NavLink>
          <NavLink to="/tv" onClick={close}>Tv Series</NavLink>
          <NavLink to="/recommend" className="nav-cta" onClick={close}>Pick for me</NavLink>
          <NavLink to="/shelf" onClick={close}>
            My shelf
            {newCount > 0 && (
              <span className="nav-badge" aria-label={`${newCount} show${newCount === 1 ? "" : "s"} with new episodes`}>
                {newCount}
              </span>
            )}
          </NavLink>
          <SearchField className="nav-search nav-search-mobile" id="nav-search-mobile" />
        </div>
        <div className="nav-right">
          <SearchField className="nav-search" id="nav-search" />
          <button
            type="button"
            className="kbd-btn"
            aria-label="Open command palette"
            onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
          >
            <kbd>{MOD}</kbd><kbd>K</kbd>
          </button>
          <AuthNav onNavigate={close} />
          <button
            className="menu-btn"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="nav-links"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <FiX aria-hidden="true" /> : <FiMenu aria-hidden="true" />}
          </button>
        </div>
      </nav>
    </header>
  );
}

export default Nav;
