function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div>
          <p className="footer-brand">
            Watch<span>wise</span>
          </p>
          <p className="copy">&copy; 2026 Zalbo · Find tonight's watch in seconds.</p>
        </div>
        <div className="footer-credit">
          <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
            <img
              src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg"
              alt="TMDB"
              height="16"
            />
          </a>
          <p className="tmdb-credit">
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
