// Pure title-part parsing for the Netflix reader. Classic script (no import/export),
// shared with content scripts and loaded in Node tests.
(function (root) {
  root.Watchwise = root.Watchwise || {};

  const SE = /^S(?:eason)?\s*(\d{1,3})\s*[:,.\-]?\s*E(?:p(?:isode)?\.?)?\s*(\d{1,4})$/i;
  const SEASON = /^(?:S|Season\s*)(\d{1,3})$/i;
  const EPISODE = /^(?:E|Ep\.?|Episode)\s*(\d{1,4})$/i;
  const YEAR = /^\d{4}$/;

  function fromTitleParts(parts) {
    if (!Array.isArray(parts)) return null;
    const list = parts.map((p) => String(p == null ? "" : p).replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!list.length) return null;

    let season = null;
    let episode = null;
    const rest = [];
    let yearPart = null;
    for (const part of list) {
      let m;
      if ((m = part.match(SE))) {
        season = Number(m[1]);
        episode = Number(m[2]);
      } else if ((m = part.match(SEASON))) {
        season = Number(m[1]);
      } else if ((m = part.match(EPISODE))) {
        episode = Number(m[1]);
      } else if (YEAR.test(part) && rest.length) {
        yearPart = Number(part);
      } else {
        rest.push(part);
      }
    }
    if (!rest.length) return null;
    const year = yearPart;
    if (season !== null && episode !== null) {
      return { kind: "episode", show: rest[0], season, episode, episodeTitle: rest[1] || null, year };
    }
    // Netflix sometimes shows only "E6" plus the episode name; the app finds the season.
    if (season === null && episode !== null && rest.length >= 2) {
      return { kind: "episode", show: rest[0], season: null, episode, episodeTitle: rest[1], year };
    }
    // Leftover text without full markers could be an episode we can't read: stay quiet.
    if (season === null && episode === null && rest.length === 1) {
      return { kind: "movie", show: rest[0], season: null, episode: null, year };
    }
    return null;
  }

  root.Watchwise.fromTitleParts = fromTitleParts;
})(globalThis);
