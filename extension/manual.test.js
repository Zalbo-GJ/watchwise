import test from "node:test";
import assert from "node:assert/strict";
import "./parse.js";
import {
  siteForUrl, buildManualDetection, hasCompleteClues, commandAction, buildPrefill, prefillFor,
  formPrefill, formToInput, resultMessage, tabIdFromSearch, PREFILL_MS, SEASON_HINT, shortcutText, upNext, upNextText,
} from "./manual.js";

const { parseCandidates } = globalThis.Watchwise;
const NOW = Date.UTC(2026, 10, 20);

test("siteForUrl: netflix, hostname, else manual", () => {
  assert.equal(siteForUrl("https://www.netflix.com/watch/1"), "netflix");
  assert.equal(siteForUrl("https://Video.Example.com/x"), "video.example.com");
  assert.equal(siteForUrl("chrome://extensions"), "manual");
  assert.equal(siteForUrl("https://chromewebstore.google.com/detail/x"), "manual");
  assert.equal(siteForUrl("http://localhost:3010/#/shelf"), "manual");
  assert.equal(siteForUrl(undefined), "manual");
});

test("buildManualDetection: episode", () => {
  const r = buildManualDetection({ kind: "episode", show: "  Breaking   Bad ", season: 2, episode: "3", year: 2008 }, "netflix", NOW, () => "id1");
  assert.deepEqual(r, {
    detection: {
      id: "id1", site: "netflix", kind: "episode", show: "Breaking Bad", year: 2008, season: 2, episode: 3,
      confirmed: true, source: "manual", watchedAt: new Date(NOW).toISOString(),
    },
  });
});

test("buildManualDetection: film ignores season/episode; site defaults to manual", () => {
  const r = buildManualDetection({ kind: "movie", show: "Heat", season: 0, episode: "x" }, "", NOW, () => "id2");
  assert.deepEqual(r.detection, {
    id: "id2", site: "manual", kind: "movie", show: "Heat", year: null,
    confirmed: true, source: "manual", watchedAt: new Date(NOW).toISOString(),
  });
});

test("buildManualDetection: validation", () => {
  const ep = (o) => buildManualDetection({ kind: "episode", show: "Dark", season: 1, episode: 1, ...o }, "x", NOW, () => "i");
  assert.ok(ep({ show: "   " }).error);
  assert.ok(ep({ show: undefined }).error);
  assert.ok(ep({ season: null }).error);
  assert.ok(ep({ season: 0 }).error);
  assert.ok(ep({ season: 1.5 }).error);
  assert.ok(ep({ episode: 0 }).error);
  assert.ok(ep({ episode: "" }).error);
  assert.ok(buildManualDetection({ kind: "song", show: "X" }, "x", NOW).error);
  assert.ok(buildManualDetection(null, "x", NOW).error);
  assert.ok(ep({}).detection);
});

test("hasCompleteClues / commandAction choose ask vs popup", () => {
  const ep = { show: "Dark", kind: "episode", season: 2, episode: 3 };
  const netflix = "https://www.netflix.com/watch/1";
  assert.equal(hasCompleteClues(ep), true);
  assert.equal(hasCompleteClues({ ...ep, season: null }), false);
  assert.equal(hasCompleteClues({ show: "Heat", kind: "movie" }), true);
  assert.equal(hasCompleteClues(null), false);
  assert.equal(commandAction({ clues: ep }, netflix, {}), "ask");
  assert.equal(commandAction({ clues: { ...ep, season: null, episodeTitle: "X" } }, netflix, {}), "popup");
  assert.equal(commandAction({ clues: null }, netflix, {}), "popup");
  // general sites: only when switched on (prompt.js is registered there)
  assert.equal(commandAction({ clues: ep }, "https://a.com/v", {}), "popup");
  assert.equal(commandAction({ clues: ep }, "https://a.com/v", { "https://a.com": { players: [] } }), "ask");
  assert.equal(commandAction({ clues: ep }, "chrome://newtab", {}), "popup");
  assert.equal(commandAction(undefined, netflix, undefined), "popup");
});

test("buildPrefill: selection first, parsed when it names an episode", () => {
  const tab = { id: 4, url: "https://a.com/x", title: "Some Page" };
  let p = buildPrefill({ selectionText: "  Heat  " }, tab, { clues: { show: "Dark", kind: "movie" } }, parseCandidates, NOW);
  assert.deepEqual(p, { tabId: 4, at: NOW, from: "selection", title: "Heat" });
  p = buildPrefill({ selectionText: "Breaking Bad S02E03" }, tab, null, parseCandidates, NOW);
  assert.deepEqual(p, { tabId: 4, at: NOW, from: "selection", title: "Breaking Bad", kind: "episode", season: 2, episode: 3 });
});

test("buildPrefill: detected show, then parsed tab title, then empty", () => {
  const tab = { id: 4, url: "https://www.netflix.com/watch/1", title: "Netflix" };
  const clues = { show: "Dark", kind: "episode", season: null, episode: 6, year: null };
  assert.deepEqual(buildPrefill({}, tab, { clues }, parseCandidates, NOW), {
    tabId: 4, at: NOW, from: "detected", title: "Dark", kind: "episode", season: null, episode: 6, year: null,
  });
  const p = buildPrefill({}, { id: 5, url: "https://a.com/", title: "Breaking Bad S01E02 | Site" }, null, parseCandidates, NOW);
  assert.equal(p.from, "title");
  assert.equal(p.title, "Breaking Bad");
  assert.equal(p.season, 1);
  assert.equal(p.episode, 2);
  assert.deepEqual(buildPrefill({}, { id: 6, url: "chrome://extensions", title: "Extensions" }, null, parseCandidates, NOW),
    { tabId: 6, at: NOW, from: "none", title: "" });
  assert.deepEqual(buildPrefill(undefined, undefined, undefined, undefined, NOW), { tabId: null, at: NOW, from: "none", title: "" });
});

test("prefillFor: same tab within 2 minutes only", () => {
  const p = { tabId: 4, at: NOW, from: "selection", title: "Heat" };
  assert.equal(PREFILL_MS, 2 * 60 * 1000);
  assert.equal(prefillFor(p, 4, NOW + PREFILL_MS), p);
  assert.equal(prefillFor(p, 4, NOW + PREFILL_MS + 1), null);
  assert.equal(prefillFor(p, 5, NOW), null);
  assert.equal(prefillFor(p, 4, NOW - 60000), null);
  assert.equal(prefillFor(undefined, 4, NOW), null);
});

test("formPrefill: detected episode with a season", () => {
  const clues = { site: "netflix", show: "Dark", kind: "episode", season: 2, episode: 3, year: null };
  assert.deepEqual(formPrefill({ clues, url: "https://www.netflix.com/watch/1" }), {
    show: "Dark", kind: "episode", season: 2, episode: 3, year: null, remembered: false, hint: "",
  });
});

test("formPrefill: remembered season is flagged; season-less Netflix gets the hint", () => {
  const url = "https://www.netflix.com/watch/1";
  const fromMem = { site: "netflix", show: "Dark", kind: "episode", season: 2, episode: 6, year: null, seasonFrom: "memory" };
  assert.equal(formPrefill({ clues: fromMem, url }).remembered, true);
  const bare = { ...fromMem, season: null, seasonFrom: undefined };
  const memory = { dark: { season: 3, lastEpisode: 4, updatedAt: 0 } };
  const r = formPrefill({ clues: bare, url, memory });
  assert.equal(r.season, 3);
  assert.equal(r.remembered, true);
  const none = formPrefill({ clues: bare, url, memory: {} });
  assert.equal(none.season, null);
  assert.equal(none.episode, 6);
  assert.equal(none.hint, SEASON_HINT);
  assert.equal(SEASON_HINT, "Set the season once — later episodes fill it in");
});

test("formPrefill: context-menu prefill wins over detection", () => {
  const clues = { site: "netflix", show: "Dark", kind: "episode", season: 2, episode: 3 };
  const prefill = { tabId: 1, at: NOW, from: "selection", title: "Heat" };
  assert.deepEqual(formPrefill({ clues, prefill }), {
    show: "Heat", kind: "movie", season: null, episode: null, year: null, remembered: false, hint: "",
  });
});

test("formPrefill: nothing detected parses the tab title; unsupported pages stay empty", () => {
  const r = formPrefill({ url: "https://a.com/", tabTitle: "Breaking Bad S01E02 | Site", parse: parseCandidates });
  assert.equal(r.show, "Breaking Bad");
  assert.equal(r.kind, "episode");
  assert.equal(r.season, 1);
  const e = formPrefill({ url: "chrome://extensions", tabTitle: "Extensions", parse: parseCandidates });
  assert.equal(e.show, "");
  assert.equal(formPrefill({}).show, "");
});

test("formToInput: numbers, film drops season/episode, year kept only for the same title", () => {
  const pre = { show: "Heat", year: 1995 };
  assert.deepEqual(formToInput({ show: "Heat", kind: "movie", season: "2", episode: "3" }, pre),
    { kind: "movie", show: "Heat", season: null, episode: null, year: 1995 });
  assert.deepEqual(formToInput({ show: "Dark", kind: "episode", season: "2", episode: "" }, pre),
    { kind: "episode", show: "Dark", season: 2, episode: null, year: null });
  assert.deepEqual(formToInput({ show: " Heat ", kind: "episode", season: " 1 ", episode: "4" }, pre),
    { kind: "episode", show: " Heat ", season: 1, episode: 4, year: 1995 });
});

test("resultMessage and tabIdFromSearch", () => {
  assert.equal(resultMessage({ result: "queued" }), "Logged ✓");
  assert.equal(resultMessage({ result: "already" }), "Already logged in the last 12 hours");
  assert.equal(resultMessage({ result: "invalid", error: "Enter a title." }), "Enter a title.");
  assert.ok(resultMessage(undefined));
  assert.equal(tabIdFromSearch("?tab=42"), 42);
  assert.equal(tabIdFromSearch("?tab=x"), null);
  assert.equal(tabIdFromSearch(""), null);
});

// Fix round
test("prefillFor: a prefill with no tab applies when the popup has no ?tab query", () => {
  const p = { tabId: null, at: NOW, from: "selection", title: "Heat" };
  assert.equal(prefillFor(p, 7, NOW), p);
  assert.equal(prefillFor(p, null, NOW), p);
  assert.equal(prefillFor(p, 7, NOW, { fromQuery: true }), null);
  assert.equal(prefillFor(p, 7, NOW + PREFILL_MS + 1), null);
  // a prefill for a known tab still needs that tab
  assert.equal(prefillFor({ ...p, tabId: 4 }, 7, NOW), null);
});

test("formPrefill: a detected right-click prefill gets the Netflix season logic", () => {
  const tab = { id: 4, url: "https://www.netflix.com/watch/1", title: "Netflix" };
  const clues = { site: "netflix", show: "Dark", kind: "episode", season: null, episode: 6, episodeTitle: "X", year: null };
  const prefill = buildPrefill({}, tab, { clues }, parseCandidates, NOW);
  const mem = { dark: { season: 2, lastEpisode: 5, updatedAt: 0 } };
  const r = formPrefill({ prefill, memory: mem });
  assert.equal(r.season, 2);
  assert.equal(r.remembered, true);
  const none = formPrefill({ prefill, memory: {} });
  assert.equal(none.season, null);
  assert.equal(none.hint, SEASON_HINT);
  // a selection prefill is left alone
  assert.equal(formPrefill({ prefill: { tabId: 4, at: NOW, from: "selection", title: "Dark" }, memory: mem }).season, null);
});

import { nowCard } from "./manual.js";

test("nowCard: statusText per state", () => {
  const s = (state, percent = 0) => nowCard({ state, percent, label: "Show · S3 E6" }, {}).statusText;
  assert.equal(s("tracking", 40), "Tracking");
  assert.equal(s("needs"), "Needs the season");
  assert.equal(s("logged"), "Logged ✓");
  assert.equal(s("saved"), "Saved ✓");
  assert.equal(s("none"), "Nothing playing");
});

test("nowCard: title, sub, percent and bar", () => {
  const c = { show: "Severance", kind: "episode", season: 3, episode: 6, episodeTitle: null, site: "netflix" };
  const card = nowCard({ state: "tracking", percent: 42, label: "x" }, c);
  assert.deepEqual(card, { title: "Severance", sub: "S3 · E6 · Netflix", statusText: "Tracking", percent: 42, showBar: true, actions: ["log", "fix"] });
  const noSeason = nowCard({ state: "needs", percent: 0, label: "x" }, { ...c, season: null, episodeTitle: "Red Handed" });
  assert.equal(noSeason.sub, "E6 · Red Handed · Netflix");
  assert.equal(nowCard({ state: "logged", percent: 0, label: "x" }, c).showBar, false);
  const film = nowCard({ state: "tracking", percent: 5, label: "x" }, { show: "Heat", kind: "movie", site: "x.com" });
  assert.equal(film.sub, "x.com");
});

test("nowCard: nothing playing", () => {
  assert.deepEqual(nowCard({ state: "none", percent: 0, label: "" }, null),
    { title: "", sub: "", statusText: "Nothing playing", percent: 0, showBar: false, actions: [] });
});

import { focusSeason } from "./manual.js";

test("focusSeason: ?focus=season, or a fresh session flag for this tab", () => {
  const NOW = 1_000_000;
  assert.equal(focusSeason("?tab=1&focus=season", null, 1, NOW), true);
  assert.equal(focusSeason("", { field: "season", tabId: 1, at: NOW - 1000 }, 1, NOW), true);
  assert.equal(focusSeason("", { field: "season", tabId: 2, at: NOW }, 1, NOW), false);
  assert.equal(focusSeason("", { field: "season", tabId: 1, at: NOW - 3 * 60 * 1000 }, 1, NOW), false);
  assert.equal(focusSeason("", null, 1, NOW), false);
  assert.equal(focusSeason("?tab=1", undefined, 1, NOW), false);
});

test("nowCard: Netflix is named, not shown as the site id", () => {
  const c = { show: "Dark", kind: "episode", season: 2, episode: 3, site: "netflix" };
  assert.equal(nowCard({ state: "tracking", percent: 1, label: "x" }, c).sub, "S2 · E3 · Netflix");
});

import {
  latestOnly, pickDefault, episodeOptions, seasonOptions, searchView, posterUrl, typeLabel, pickHint, seasonDefault,
  normTitle, shouldSearch, SEARCH_MIN, SEARCH_DELAY_MS,
} from "./manual.js";

test("search timing constants and shouldSearch", () => {
  assert.equal(SEARCH_MIN, 2);
  assert.equal(SEARCH_DELAY_MS, 300);
  assert.equal(shouldSearch("B"), false);
  assert.equal(shouldSearch("  B  "), false);
  assert.equal(shouldSearch("Br"), true);
  assert.equal(shouldSearch(undefined), false);
});

test("latestOnly: responses for an older reqId are dropped", () => {
  const gate = latestOnly();
  const a = gate.next();
  const b = gate.next();
  assert.notEqual(a, b);
  assert.equal(gate.accept(a), false);
  assert.equal(gate.accept(b), true);
  const c = gate.next();
  assert.equal(gate.accept(b), false);
  assert.equal(gate.accept(c), true);
  gate.next(); // e.g. title cleared: nothing in flight is wanted
  assert.equal(gate.accept(c), false);
});

const RESULTS = [
  { id: 1, mediaType: "movie", title: "Breaking Bad", year: 2017, posterPath: null },
  { id: 1396, mediaType: "tv", title: "Breaking Bad", year: 2008, posterPath: "/bb.jpg" },
  { id: 3, mediaType: "tv", title: "Breaking Bad: Behind", year: 2010, posterPath: null },
];

test("normTitle: case, accents, punctuation and spaces", () => {
  assert.equal(normTitle("  Amélie! "), "amelie");
  assert.equal(normTitle("Grey's   Anatomy"), "greys anatomy");
  assert.equal(normTitle("Spider-Man"), "spider man");
  assert.equal(normTitle(null), "");
});

test("pickDefault: first exact title match of the right type", () => {
  assert.equal(pickDefault(RESULTS, "breaking bad", "episode").id, 1396);
  assert.equal(pickDefault(RESULTS, "Breaking Bad", "movie").id, 1);
  assert.equal(pickDefault(RESULTS, "Breaking Bad", undefined), null); // movie and series both match: ambiguous
  assert.equal(pickDefault(RESULTS, "Breaking", "episode"), null);
  assert.equal(pickDefault(RESULTS, "", "episode"), null);
  assert.equal(pickDefault([], "Breaking Bad", "episode"), null);
  assert.equal(pickDefault(null, "Breaking Bad", "episode"), null);
});

test("pickDefault: ambiguous exact matches are not auto-picked; year narrows", () => {
  const R = [
    { id: 1, mediaType: "tv", title: "Dark", year: 2017 },
    { id: 2, mediaType: "tv", title: "Dark", year: 1950 },
  ];
  assert.equal(pickDefault(R, "Dark", "episode"), null);
  assert.equal(pickDefault(R, "Dark", "episode", null), null);
  assert.equal(pickDefault(R, "Dark", "episode", 2017).id, 1);
  assert.equal(pickDefault(R, "Dark", "episode", 2018).id, 1);
  assert.equal(pickDefault(R, "Dark", "episode", 1999), null);
  const same = [{ id: 1, mediaType: "tv", title: "Dark", year: 2017 }, { id: 3, mediaType: "tv", title: "Dark", year: 2018 }];
  assert.equal(pickDefault(same, "Dark", "episode", 2017), null);
});

test("episodeOptions: numbered and named", () => {
  assert.deepEqual(episodeOptions({ season: 3, name: "Season 3", episodes: [{ episode: 6, name: "Red Handed" }, { episode: 7, name: "" }] }), [
    { value: 6, label: "Episode 6 · Red Handed" },
    { value: 7, label: "Episode 7" },
  ]);
  assert.deepEqual(episodeOptions(null), []);
});

test("seasonOptions: Season N, with a distinct name added", () => {
  assert.deepEqual(seasonOptions([
    { season: 1, name: "Season 1", episodes: [] },
    { season: 2, name: "Book Two: Earth", episodes: [] },
    { season: 3, name: "", episodes: [] },
  ]), [
    { value: 1, label: "Season 1" },
    { value: 2, label: "Season 2 · Book Two: Earth" },
    { value: 3, label: "Season 3" },
  ]);
  assert.deepEqual(seasonOptions(undefined), []);
});

test("searchView: results, empty, no-app, timeout and errors", () => {
  assert.deepEqual(searchView({ ok: true, data: RESULTS }), { state: "results", items: RESULTS, text: "" });
  assert.deepEqual(searchView({ ok: true, data: [] }), { state: "empty", items: [], text: "No matches. Try the original title or fewer words." });
  assert.deepEqual(searchView({ ok: false, error: "no-app" }), { state: "no-app", items: [], text: "Open Watchwise to search" });
  assert.deepEqual(searchView({ ok: false, error: "timeout" }), { state: "timeout", items: [], text: "Watchwise didn't answer" });
  assert.deepEqual(searchView({ ok: false, error: "reload-app" }), { state: "reload-app", items: [], text: "Reload the Watchwise tab" });
  assert.deepEqual(searchView(undefined), { state: "timeout", items: [], text: "Watchwise didn't answer" });
  assert.equal(searchView({ ok: false, error: "tmdb" }).state, "error");
  assert.equal(searchView({ ok: true, data: RESULTS.concat(RESULTS, RESULTS) }).items.length, 6);
});

test("posterUrl and typeLabel", () => {
  assert.equal(posterUrl("/bb.jpg"), "https://image.tmdb.org/t/p/w92/bb.jpg");
  assert.equal(posterUrl(null), null);
  assert.equal(posterUrl("//evil.example/x.jpg"), null);
  assert.equal(posterUrl("/a b.jpg"), null);
  assert.equal(posterUrl("/bb.jpg", "w185"), "https://image.tmdb.org/t/p/w185/bb.jpg");
  assert.equal(posterUrl("/bb.jpg", "original"), "https://image.tmdb.org/t/p/w92/bb.jpg");
  assert.equal(typeLabel("tv"), "Series");
  assert.equal(typeLabel("movie"), "Film");
});

test("buildManualDetection keeps tmdbId/mediaType and rejects a kind mismatch", () => {
  const ep = buildManualDetection({ kind: "episode", show: "Breaking Bad", season: 1, episode: 2, tmdbId: 1396, mediaType: "tv" }, "manual", NOW, () => "i");
  assert.equal(ep.detection.tmdbId, 1396);
  assert.equal(ep.detection.mediaType, "tv");
  const film = buildManualDetection({ kind: "movie", show: "Heat", tmdbId: 949, mediaType: "movie" }, "manual", NOW, () => "i");
  assert.equal(film.detection.tmdbId, 949);
  assert.equal(film.detection.mediaType, "movie");
  assert.ok(buildManualDetection({ kind: "movie", show: "Heat", tmdbId: 949, mediaType: "tv" }, "x", NOW).error);
  assert.ok(buildManualDetection({ kind: "episode", show: "Dark", season: 1, episode: 1, tmdbId: 1, mediaType: "movie" }, "x", NOW).error);
  assert.ok(buildManualDetection({ kind: "movie", show: "Heat", tmdbId: "949", mediaType: "movie" }, "x", NOW).error);
  assert.ok(buildManualDetection({ kind: "movie", show: "Heat", tmdbId: 949 }, "x", NOW).error);
  assert.ok(buildManualDetection({ kind: "movie", show: "Heat", tmdbId: 949, mediaType: "movie" }, "x", NOW).detection.id);
  const plain = buildManualDetection({ kind: "movie", show: "Heat" }, "x", NOW, () => "i").detection;
  assert.equal("tmdbId" in plain, false);
  assert.equal("mediaType" in plain, false);
});

test("formToInput: a pick adds tmdbId/mediaType and its year", () => {
  const pick = { id: 1396, mediaType: "tv", title: "Breaking Bad", year: 2008 };
  assert.deepEqual(formToInput({ show: "Breaking Bad", kind: "episode", season: "1", episode: "2" }, null, pick), {
    kind: "episode", show: "Breaking Bad", season: 1, episode: 2, year: 2008, tmdbId: 1396, mediaType: "tv",
  });
  const noPick = formToInput({ show: "Heat", kind: "movie" }, null, null);
  assert.equal("tmdbId" in noPick, false);
});

import { focusHandoff } from "./manual.js";

test("focusHandoff: focus moves only when the hidden field had it", () => {
  const input = { id: "in" };
  const select = { id: "sel" };
  assert.equal(focusHandoff(input, input, select), select);
  assert.equal(focusHandoff({ id: "other" }, input, select), null);
  assert.equal(focusHandoff(null, input, select), null);
  assert.equal(focusHandoff(input, null, select), null);
});

import { searchingView, undoMessage, syncText } from "./manual.js";

test("nowCard: actions per state", () => {
  const c = { show: "Dark", kind: "episode", season: 2, episode: 3, site: "netflix" };
  const a = (state, opts) => nowCard({ state, percent: 10, label: "x" }, c, opts).actions;
  assert.deepEqual(a("tracking"), ["log", "fix"]);
  assert.deepEqual(a("needs"), ["season"]);
  assert.deepEqual(a("logged"), ["undo"]);
  assert.deepEqual(a("logged", { queued: true }), ["undo"]);
  // already synced (not in the queue any more): nothing to undo here
  assert.deepEqual(a("logged", { queued: false }), []);
  assert.deepEqual(a("saved"), []);
  assert.deepEqual(a("none"), []);
});

test("searchingView: shown while a search is in flight", () => {
  assert.deepEqual(searchingView(), { state: "searching", items: [], text: "Searching…" });
});

test("undoMessage per reply", () => {
  assert.equal(undoMessage({ result: "undone" }), "Undone");
  assert.equal(undoMessage({ result: "gone" }), "Already saved — undo it in Watchwise");
  assert.equal(undoMessage(null), "Couldn't undo that. Try again.");
  assert.equal(undoMessage({ ok: false }), "Couldn't undo that. Try again.");
});

test("syncText", () => {
  assert.equal(syncText(1), "1 waiting to sync");
  assert.equal(syncText(3), "3 waiting to sync");
});

import { formFocusFor, formStart, logNowInput } from "./manual.js";

test("formFocusFor: season or title from the query or a fresh flag for this tab", () => {
  const NOW = 1_000_000;
  assert.equal(formFocusFor("?tab=1&focus=season", null, 1, NOW), "season");
  assert.equal(formFocusFor("?tab=1&focus=title", null, 1, NOW), "title");
  assert.equal(formFocusFor("", { field: "title", tabId: 1, at: NOW - 10 }, 1, NOW), "title");
  assert.equal(formFocusFor("", { field: "season", tabId: 1, at: NOW - 10 }, 1, NOW), "season");
  assert.equal(formFocusFor("", { field: "title", tabId: 2, at: NOW }, 1, NOW), null);
  assert.equal(formFocusFor("", { field: "title", tabId: 1, at: NOW - 3 * 60 * 1000 }, 1, NOW), null);
  assert.equal(formFocusFor("?focus=evil", null, 1, NOW), null);
  assert.equal(formFocusFor("", null, 1, NOW), null);
});

test("formStart: closed only for a plain popup over a detected show", () => {
  assert.deepEqual(formStart({ detected: true, prefill: null, focus: null }), { open: false, focus: null });
  assert.deepEqual(formStart({ detected: false, prefill: null, focus: null }), { open: true, focus: "title" });
  assert.deepEqual(formStart({ detected: true, prefill: { title: "X" }, focus: null }), { open: true, focus: "title" });
  assert.deepEqual(formStart({ detected: true, prefill: null, focus: "title" }), { open: true, focus: "title" });
  assert.deepEqual(formStart({ detected: true, prefill: null, focus: "season" }), { open: true, focus: "season" });
  assert.deepEqual(formStart({ detected: false, prefill: { title: "X" }, focus: "season" }), { open: true, focus: "season" });
});

test("logNowInput: the detected item; a pick only when it is that title and type; year from the clues", () => {
  const detected = { show: "Dark", kind: "episode", season: 2, episode: 3, year: 2017 };
  const pick = { id: 70523, title: "Dark", mediaType: "tv", year: 2018 };
  assert.deepEqual(logNowInput(detected, pick), {
    kind: "episode", show: "Dark", season: 2, episode: 3, year: 2017, tmdbId: 70523, mediaType: "tv",
  });
  assert.equal(logNowInput({ ...detected, year: null }, pick).year, 2018);
  const other = logNowInput(detected, { ...pick, title: "Heat" });
  assert.equal("tmdbId" in other, false);
  assert.equal(other.year, 2017);
  assert.equal("tmdbId" in logNowInput(detected, { ...pick, mediaType: "movie" }), false);
  assert.equal("tmdbId" in logNowInput(detected, null), false);
  const film = logNowInput({ show: "Heat", kind: "movie", season: null, episode: null, year: null }, null);
  assert.deepEqual(film, { kind: "movie", show: "Heat", season: null, episode: null, year: null });
});

test("undoMessage: missing", () => {
  assert.equal(undoMessage({ result: "missing" }), "Already removed");
});

test("pickHint asks for a pick when results exist but no series is picked", () => {
  assert.equal(pickHint({ kind: "episode", picked: false, results: 3 }), "Pick the right title above to choose its season and episode.");
  assert.equal(pickHint({ kind: "episode", picked: true, results: 3 }), "");
  assert.equal(pickHint({ kind: "episode", picked: false, results: 0 }), "");
  assert.equal(pickHint({ kind: "movie", picked: false, results: 3 }), "");
});

test("seasonDefault keeps a known season, else the first one so episodes list straight away", () => {
  const opts = [{ value: 1 }, { value: 2 }, { value: 3 }];
  assert.equal(seasonDefault(opts, 2), 2);
  assert.equal(seasonDefault(opts, null), 1);
  assert.equal(seasonDefault(opts, 9), 1);
  assert.equal(seasonDefault([], null), null);
});

test("shortcutText reads the log-now command", () => {
  assert.equal(shortcutText([{ name: "log-now", shortcut: "Alt+Shift+W" }]), "Shortcut: Alt+Shift+W");
  assert.equal(shortcutText([{ name: "log-now", shortcut: "" }]), "Shortcut: Not set");
  assert.equal(shortcutText([{ name: "other", shortcut: "Ctrl+Q" }]), "Shortcut: Not set");
  assert.equal(shortcutText(undefined), "Shortcut: Not set");
});

const SEASONS = [
  { season: 1, name: "Season 1", episodes: [1, 2, 3, 4, 5].map((e) => ({ episode: e, name: `E${e} name` })) },
  { season: 2, name: "Season 2", episodes: [1, 2, 3, 4, 5, 6, 7, 8].map((e) => ({ episode: e, name: e === 1 ? "" : `B${e}` })) },
];

test("upNext: same season next", () => {
  assert.deepEqual(upNext(SEASONS.slice(0, 1), 1, 3), { season: 1, episode: 4, name: "E4 name" });
});

test("upNext: rolls to next season", () => {
  assert.deepEqual(upNext(SEASONS, 1, 5), { season: 2, episode: 1, name: "" });
});

test("upNext: caught up returns null", () => {
  assert.equal(upNext(SEASONS, 2, 8), null);
});

test("upNext: no data guesses e+1", () => {
  assert.deepEqual(upNext(null, 2, 5), { season: 2, episode: 6, name: "" });
});

test("upNext: episode missing from data", () => {
  const data = [{ season: 1, name: "S", episodes: [{ episode: 1, name: "a" }, { episode: 2, name: "b" }, { episode: 4, name: "d" }] }];
  assert.deepEqual(upNext(data, 1, 3), { season: 1, episode: 4, name: "d" });
  assert.equal(upNext(data, 1, 9), null);
  assert.equal(upNext(data, 7, 1), null);
});

test("upNextText", () => {
  assert.equal(upNextText({ season: 2, episode: 6, name: "Name" }), "Up next: S2 E6 · Name");
  assert.equal(upNextText({ season: 2, episode: 6, name: "" }), "Up next: S2 E6");
});

test("itemLabel: plain, rate and want items", async () => {
  const { itemLabel } = await import("./manual.js");
  assert.equal(itemLabel({ show: "Dark", season: 1, episode: 3 }), "Dark S1·E3");
  assert.equal(itemLabel({ show: "Heat" }), "Heat");
  assert.equal(itemLabel({}), "Unknown");
  assert.equal(itemLabel({ action: "rate", rating: 4, show: "Dark", season: 1, episode: 3 }), "Rated 4★ · Dark S1·E3");
  assert.equal(itemLabel({ action: "rate", rating: 5, show: "Heat" }), "Rated 5★ · Heat");
  assert.equal(itemLabel({ action: "want", show: "Inception" }), "Watchlist · Inception");
  assert.equal(itemLabel({ action: "want", tmdbId: 5 }), "Watchlist · Unknown");
});
