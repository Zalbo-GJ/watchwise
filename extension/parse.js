// Title parser shared with content scripts (classic script, no import/export).
// Exposes globalThis.Watchwise.parseCandidates.
// Rule of thumb: when unsure, return null rather than a confident wrong show.
(function () {
  const root = globalThis;
  root.Watchwise = root.Watchwise || {};

  const GENERIC = new Set([
    "home", "movies", "movie", "tv", "shows", "show", "series", "films", "film",
    "free", "online", "video", "videos", "player", "hd", "full", "watch",
    "stream", "streaming", "index", "download", "page", "play", "embed", "e", "v",
  ]);
  const BRANDS = [
    "netflix", "prime video", "amazon prime video", "disney+", "disney plus",
    "max", "hbo", "hbo max", "hulu", "youtube",
  ];
  const SEP = "(?:\\||::|[-–—])";
  const LEADING_BRAND = new RegExp(
    "^\\s*(?:" + BRANDS.map((b) => b.replace(/[+]/g, "\\+")).join("|") +
      "|[a-z0-9-]+(?:\\.[a-z0-9-]+)+)\\s+" + SEP + "\\s+(?=\\S)",
    "i"
  );
  const NOISE_WORD =
    "(?:in\\s+hd|online|free|hd|full(?:\\s+(?:movie|episode))?|stream(?:ing)?|(?:english\\s+)?(?:subbed|subs?|dub(?:bed)?)|(?:480|720|1080|2160)p|4k)";
  const TRAILING_NOISE = new RegExp("\\s+(?:" + NOISE_WORD + "\\s*)+$", "i");
  const NOISE_AFTER_YEAR = new RegExp(
    "(\\(\\s*(?:19|20)\\d{2}\\s*\\))\\s+(?:" + NOISE_WORD + "\\s*)+$", "i"
  );

  const EPISODE_PATTERNS = [
    /\bS(\d{1,2})\s*[.\-_: ]?\s*E(\d{1,3})\b/i,
    /\bseason\s*(\d{1,2})[\s,\-–—:._]*(?:episode|ep\.?|e)\s*(\d{1,3})\b/i,
    /\b(\d{1,2})x(\d{1,3})\b/i,
  ];
  const SEASON_ONLY = /\bseason\s*\d{1,2}\b/i;

  function titleCase(text) {
    return text.replace(/(^|\s)(\S)/g, (_, space, ch) => space + ch.toUpperCase());
  }

  function trimSeparators(text) {
    return text
      .replace(/\s+/g, " ")
      .replace(/[\s\-–—:|,]+$/, "")
      .replace(/^[\s\-–—:|,]+/, "");
  }

  function isGeneric(show) {
    const words = show.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return words.length === 0 || words.every((w) => GENERIC.has(w));
  }

  function validShow(show) {
    if (!show || show.length < 3) return false;
    if (/^[\d\s]+$/.test(show)) return false;
    return !isGeneric(show);
  }

  function matchEpisode(text) {
    for (const pattern of EPISODE_PATTERNS) {
      const m = text.match(pattern);
      if (m) return { season: Number(m[1]), episode: Number(m[2]), index: m.index };
    }
    return null;
  }

  function extractYear(head) {
    let year = null;
    let out = head.replace(/\s*\(\s*((?:19|20)\d{2})\s*\)/, (_, y) => {
      year = Number(y);
      return " ";
    });
    if (year === null) {
      // A year counts only after a separator ("Inception - 2010").
      const m = out.match(/^(.*\S)\s+[-–—|:]+\s+((?:19|20)\d{2})$/);
      if (m) {
        year = Number(m[2]);
        out = m[1];
      }
    }
    return { show: trimSeparators(out), year };
  }

  function parseText(input) {
    let text = input.replace(LEADING_BRAND, "");
    text = text.split(/\s+(?:\||::)\s+/)[0];
    if (!text.trim()) return null;

    let hadNoise = false;
    text = text.replace(NOISE_AFTER_YEAR, (_, year) => {
      hadNoise = true;
      return year;
    });

    const found = matchEpisode(text);
    let head;
    let season = null;
    let episode = null;
    if (found) {
      season = found.season;
      episode = found.episode;
      head = text.slice(0, found.index);
    } else {
      const seasonOnly = text.match(SEASON_ONLY);
      if (seasonOnly) {
        head = text.slice(0, seasonOnly.index);
      } else {
        const segs = text.split(new RegExp("\\s+" + SEP + "\\s+"));
        head = segs[0];
        if (segs[1] && /^(?:19|20)\d{2}$/.test(segs[1].trim())) head += " - " + segs[1].trim();
        const noise = head.match(TRAILING_NOISE);
        if (noise && /^watch\s+\S/i.test(head.slice(0, noise.index))) {
          head = head.slice(0, noise.index);
          hadNoise = true;
        }
      }
    }

    head = trimSeparators(head);
    if ((found || hadNoise) && /^watch\s+\S/i.test(head)) head = head.replace(/^watch\s+/i, "");

    const { show, year } = extractYear(head);
    if (!validShow(show)) return null;
    return { show, season, episode, year };
  }

  function slugText(segment) {
    let slug = segment;
    try {
      slug = decodeURIComponent(slug);
    } catch (e) {
      // keep raw
    }
    slug = slug.replace(/\.(html?|php|aspx?)$/i, "");
    return slug.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function parseUrl(input) {
    let path;
    try {
      path = new URL(input, "http://x.invalid").pathname;
    } catch (e) {
      path = input.split(/[?#]/)[0];
    }
    const segments = path.split("/").filter(Boolean).map(slugText).filter(Boolean);

    let season = null;
    let episode = null;
    let seasonEpisodeIndex = -1;
    let headShow = null;
    const candidates = [];

    segments.forEach((t, i) => {
      const both = matchEpisode(t);
      let m;
      if (both) {
        season = both.season;
        episode = both.episode;
        if (seasonEpisodeIndex < 0) seasonEpisodeIndex = i;
        const head = trimSeparators(t.slice(0, both.index));
        if (validShow(head)) headShow = head;
      } else if ((m = t.match(/^(.*?)\bseason\s*(\d{1,2})$/i))) {
        season = Number(m[2]);
        if (seasonEpisodeIndex < 0) seasonEpisodeIndex = i;
        if (validShow(trimSeparators(m[1]))) headShow = trimSeparators(m[1]);
      } else if ((m = t.match(/^(.*?)\b(?:episode|ep|e)\s*(\d{1,3})$/i))) {
        episode = Number(m[2]);
        if (seasonEpisodeIndex < 0) seasonEpisodeIndex = i;
        if (validShow(trimSeparators(m[1]))) headShow = trimSeparators(m[1]);
      } else if (seasonEpisodeIndex < 0 && validShow(t)) {
        candidates.push(t);
      }
    });

    let show = headShow;
    if (!show && candidates.length) show = candidates[candidates.length - 1];
    if (!show) return null;
    if (season === null || episode === null) {
      season = null;
      episode = null;
    }
    return { show: titleCase(show), season, episode, year: null };
  }

  function parseOne(candidate) {
    if (typeof candidate !== "string") return null;
    const text = candidate.trim();
    if (!text) return null;
    if (/^\//.test(text) || /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return parseUrl(text);
    return parseText(text);
  }

  function parseCandidates(candidates) {
    if (!Array.isArray(candidates)) return null;
    let firstWithShow = null;
    for (const candidate of candidates) {
      const parsed = parseOne(candidate);
      if (!parsed) continue;
      if (parsed.season !== null && parsed.episode !== null) return parsed;
      if (!firstWithShow) firstWithShow = parsed;
    }
    return firstWithShow;
  }

  // General sites: an episode when season and episode are found; a film only
  // with a clear signal (a "(YYYY)" year in that candidate, or hints.movie from
  // og:type "video.movie"). A lone "Episode N" or
  // "Season N" anywhere means we can't read it: stay quiet.
  const PARTIAL = /\b(?:season|episode|ep\.?)\s*\d{1,3}\b/i;
  const PAREN_YEAR = /\(\s*(?:19|20)\d{2}\s*\)/;

  function parseGeneral(candidates, hints) {
    if (!Array.isArray(candidates)) return null;
    const movieHint = !!(hints && hints.movie);
    let movie = null;
    let partial = false;
    for (const candidate of candidates) {
      if (typeof candidate !== "string") continue;
      const parsed = parseOne(candidate);
      if (parsed && parsed.season !== null && parsed.episode !== null) return parsed;
      if (PARTIAL.test(candidate.replace(/[-_+/]+/g, " "))) partial = true;
      const yearSignal = PAREN_YEAR.test(candidate) && parsed && typeof parsed.year === "number";
      if (parsed && !movie && (movieHint || yearSignal)) movie = parsed;
    }
    return partial ? null : movie;
  }

  root.Watchwise.parseCandidates = parseCandidates;
  root.Watchwise.parseGeneral = parseGeneral;
})();
