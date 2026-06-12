// Manual logging (popup form, Alt+Shift+W, right-click menu). Pure, no chrome.* here.
// ES module, shared by the service worker and the popup.
import { siteFromHostname, seasonFor } from "./core.js";
import { siteKind } from "./sites.js";

export const PREFILL_MS = 2 * 60 * 1000;
export const SEASON_HINT = "Set the season once — later episodes fill it in";

const isPosInt = (n) => Number.isInteger(n) && n >= 1;

function toInt(v) {
  if (typeof v === "string" && /^\s*\d+\s*$/.test(v)) return Number(v);
  return v;
}

function cleanText(v) {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

// "netflix" on Netflix, the hostname on other web pages, else "manual".
export function siteForUrl(url) {
  const kind = siteKind(url);
  if (kind === "netflix") return "netflix";
  if (kind === "other") return siteFromHostname(new URL(url).hostname);
  return "manual";
}

// Same shape as toDetection, marked confirmed and source "manual".
export function buildManualDetection(input, site, now, makeId = () => crypto.randomUUID()) {
  const i = input || {};
  const show = cleanText(i.show);
  if (!show) return { error: "Enter a title." };
  const kind = i.kind === "episode" ? "episode" : i.kind === "movie" || i.kind === "film" ? "movie" : null;
  if (!kind) return { error: "Pick Episode or Film." };
  const d = { id: makeId(), site: site || "manual", kind, show, year: Number.isInteger(i.year) ? i.year : null };
  if (kind === "episode") {
    const season = toInt(i.season);
    const episode = toInt(i.episode);
    if (!isPosInt(season)) return { error: "Enter the season (1 or more)." };
    if (!isPosInt(episode)) return { error: "Enter the episode (1 or more)." };
    d.season = season;
    d.episode = episode;
  }
  if (i.tmdbId != null || i.mediaType != null) {
    // A picked search result: the app saves straight to this TMDB title.
    if (!isPosInt(i.tmdbId) || (i.mediaType !== "tv" && i.mediaType !== "movie")) return { error: "Pick the title again." };
    if ((kind === "episode") !== (i.mediaType === "tv")) {
      return { error: i.mediaType === "tv" ? "That's a series: pick Episode." : "That's a film: pick Film." };
    }
    d.tmdbId = i.tmdbId;
    d.mediaType = i.mediaType;
  }
  d.confirmed = true;
  d.source = "manual";
  d.watchedAt = new Date(now).toISOString();
  return { detection: d };
}

export function hasCompleteClues(clues) {
  if (!clues || !clues.show) return false;
  if (clues.kind === "movie") return true;
  return clues.kind === "episode" && isPosInt(clues.season) && isPosInt(clues.episode);
}

// prompt.js runs on Netflix and on sites the user switched on.
export function promptRuns(url, sites) {
  const kind = siteKind(url);
  if (kind === "netflix") return true;
  if (kind !== "other") return false;
  return Boolean(sites && sites[new URL(url).origin]);
}
