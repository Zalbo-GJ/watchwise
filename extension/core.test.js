import test from "node:test";
import assert from "node:assert/strict";
import {
  dueAlerts,
  newTabState, onProgress, onClues, cluesFromMedia, toDetection, enqueue, ack, rateItem, dropUnqueueable, resolveRateId,
  recordHistory, forgetHistory, weekSummary, weekText,
} from "./core.js";

const H = 3600 * 1000;
const clues = (season, episode) => ({
  parsed: { show: "Breaking Bad", season, episode, year: null },
});

function play(state, key, from, to, duration, step = 4) {
  const events = [];
  for (let t = from; t <= to; t += step) {
    const r = onProgress(state, { key, currentTime: t, duration, paused: false }, 0);
    state = r.tabState;
    if (r.event) events.push({ t, event: r.event });
  }
  return { state, events };
}

test("steady playback of 2400 s fires threshold once at >= 2040 s", () => {
  const { events } = play(newTabState(), "k", 0, 2400, 2400);
  assert.equal(events.length, 1);
  assert.ok(events[0].t >= 2040);
});

test("jump from 10 s to 2200 s does not fire", () => {
  let s = newTabState();
  s = onProgress(s, { key: "k", currentTime: 10, duration: 2400 }, 0).tabState;
  const r = onProgress(s, { key: "k", currentTime: 2200, duration: 2400 }, 0);
  assert.equal(r.event, undefined);
  assert.ok(r.tabState.playedSeconds < 1200);
});

test("120 s video never fires", () => {
  const { events } = play(newTabState(), "k", 0, 120, 120);
  assert.equal(events.length, 0);
});

test("onClues with a new episode resets and the next episode can fire", () => {
  let s = onClues(newTabState(), clues(2, 3));
  let r = play(s, "k", 0, 2400, 2400);
  assert.equal(r.events.length, 1);
  s = onClues(r.state, clues(2, 4));
  assert.equal(s.fired, false);
  assert.equal(s.playedSeconds, 0);
  r = play(s, "k", 0, 2400, 2400);
  assert.equal(r.events.length, 1);
});

test("onClues with same episode keeps state", () => {
  let s = onClues(newTabState(), clues(2, 3));
  s = play(s, "k", 0, 400, 2400).state;
  const before = s.playedSeconds;
  s = onClues(s, clues(2, 3));
  assert.equal(s.playedSeconds, before);
});

test("new key resets progress", () => {
  let s = play(newTabState(), "a", 0, 400, 2400).state;
  s = onProgress(s, { key: "b", currentTime: 1, duration: 2400 }, 0).tabState;
  assert.equal(s.key, "b");
  assert.equal(s.playedSeconds, 0);
});

test("state survives JSON round trip mid-video", () => {
  let s = play(newTabState(), "k", 0, 1000, 2400).state;
  s = JSON.parse(JSON.stringify(s));
  const r = play(s, "k", 1004, 2400, 2400);
  assert.equal(r.events.length, 1);
});

test("onClues parses candidates with injected parser; no show keeps null", () => {
  const parse = (c) => (c[0] === "x" ? { show: "X", season: 1, episode: 2, year: 2020 } : null);
  let s = onClues(newTabState(), { site: "a.com", candidates: ["x"] }, parse);
  assert.deepEqual(s.clues, { site: "a.com", source: null, show: "X", season: 1, episode: 2, episodeTitle: null, year: 2020, kind: "episode" });
  s = onClues(newTabState(), { site: "a.com", candidates: ["y"] }, parse);
  assert.equal(s.clues, null);
});

test("kind is movie without season and episode", () => {
  const s = onClues(newTabState(), { site: "a.com", parsed: { show: "Heat", season: null, episode: null, year: 1995 } });
  assert.equal(s.clues.kind, "movie");
});

test("toDetection builds the web-app shape", () => {
  let s = onClues(newTabState(), { site: "netflix", ...clues(2, 3) });
  const d = toDetection(s, Date.UTC(2026, 0, 1), true, () => "id1");
  assert.deepEqual(d, {
    id: "id1", site: "netflix", kind: "episode", show: "Breaking Bad",
    year: null, season: 2, episode: 3, confirmed: true,
    watchedAt: "2026-01-01T00:00:00.000Z",
  });
  s = onClues(newTabState(), { site: "a.com", parsed: { show: "Heat", year: 1995 } });
  const m = toDetection(s, 0, false, () => "id2");
  assert.equal(m.kind, "movie");
  assert.equal("season" in m, false);
  assert.equal(m.year, 1995);
});

test("enqueue dedupes within 12 h, keeps after 13 h", () => {
  const mk = (show, at) => ({ id: String(at), site: "netflix", show, season: 1, episode: 1, watchedAt: new Date(at).toISOString() });
  let q = enqueue([], mk("Breaking Bad", 0), 0);
  q = enqueue(q, mk("breaking bad", 11 * H), 11 * H);
  assert.equal(q.length, 1);
  q = enqueue(q, mk("Breaking Bad", 13 * H), 13 * H);
  assert.equal(q.length, 2);
});

test("ack moves item to recent and trims to 20", () => {
  let state = { queue: [{ id: "a" }, { id: "b" }], recent: Array.from({ length: 20 }, (_, i) => ({ id: "r" + i })) };
  state = ack(state, "a", "saved", 5);
  assert.deepEqual(state.queue.map((x) => x.id), ["b"]);
  assert.equal(state.recent.length, 20);
  assert.equal(state.recent[0].id, "a");
  assert.equal(state.recent[0].result, "saved");
  assert.ok(state.recent[0].ackedAt);
  assert.deepEqual(ack(state, "zzz", "saved"), state);
});

// Fix round 1
test("1x playback with 2 s and 5.2 s steps fires", () => {
  assert.equal(play(newTabState(), "k", 0, 2400, 2400, 2).events.length, 1);
  assert.equal(play(newTabState(), "k", 0, 2400, 2400, 5.2).events.length, 1);
});

test("2x playback (4 s media per step) fires", () => {
  assert.equal(play(newTabState(), "k", 0, 2400, 2400, 4).events.length, 1);
  assert.equal(play(newTabState(), "k", 0, 2400, 2400, 9).events.length, 1);
});

test("a 10 s to 2200 s jump adds nothing", () => {
  let s = onProgress(newTabState(), { key: "k", currentTime: 10, duration: 2400 }, 0).tabState;
  s = onProgress(s, { key: "k", currentTime: 2200, duration: 2400 }, 0).tabState;
  assert.equal(s.playedSeconds, 0);
});

test("first clues keep played seconds; null-clues threshold can fire after clues", () => {
  let r = play(newTabState(), "k", 0, 2400, 2400);
  assert.equal(r.events.length, 1);
  let s = { ...r.state, fired: false }; // background recovery when clues were null
  s = onClues(s, clues(1, 1));
  assert.ok(s.playedSeconds > 1200);
  const p = onProgress(s, { key: "k", currentTime: 2400, duration: 2400 }, 0);
  assert.equal(p.event, "threshold");
  let mid = play(newTabState(), "k", 0, 400, 2400).state;
  const before = mid.playedSeconds;
  mid = onClues(mid, clues(1, 1));
  assert.equal(mid.playedSeconds, before);
});

test("short-duration messages are ignored entirely", () => {
  let s = play(newTabState(), "main", 0, 400, 2400).state;
  const before = JSON.stringify(s);
  const r = onProgress(s, { key: "ad", currentTime: 5, duration: 30 }, 0);
  assert.equal(JSON.stringify(r.tabState), before);
  assert.equal(r.event, undefined);
});

test("cluesFromMedia builds candidates", () => {
  assert.deepEqual(cluesFromMedia({ title: "S1E2", album: "Show", artist: "" }), ["Show S1E2", "S1E2", "Show"]);
  assert.deepEqual(cluesFromMedia({ title: "Heat" }), ["Heat"]);
  assert.deepEqual(cluesFromMedia(null), []);
});

test("media candidates feed onClues when no clues", () => {
  const parse = (c) => (c[0] === "Show S1E2" ? { show: "Show", season: 1, episode: 2, year: null } : null);
  const s = onClues(newTabState(), { site: "a.com", candidates: cluesFromMedia({ title: "S1E2", album: "Show" }) }, parse);
  assert.equal(s.clues.show, "Show");
});

test("onClues with no show: null clues; resets only if old clues existed", () => {
  const parse = () => null;
  let s = play(newTabState(), "k", 0, 400, 2400).state;
  const kept = onClues(s, { site: "a", candidates: ["x"] }, parse);
  assert.equal(kept.clues, null);
  assert.equal(kept.playedSeconds, s.playedSeconds);
  s = onClues(s, clues(1, 1));
  const wiped = onClues(s, { site: "a", candidates: ["x"] }, parse);
  assert.equal(wiped.clues, null);
  assert.equal(wiped.playedSeconds, 0);
  // the old video's position goes too, so the badge reads 0% for the next clues
  assert.equal(wiped.lastTime, 0);
  assert.equal(wiped.duration, 0);
  assert.equal(wiped.key, null);
  // the next progress adopts its key cleanly
  const r = onProgress(wiped, { key: "k2", currentTime: 30, duration: 400 }, 0);
  assert.equal(r.tabState.key, "k2");
  assert.equal(r.tabState.lastTime, 30);
  assert.equal(r.tabState.playedSeconds, 0);
});

test("siteFromHostname maps netflix hosts to netflix", async () => {
  const { siteFromHostname } = await import("./core.js");
  assert.equal(siteFromHostname("www.netflix.com"), "netflix");
  assert.equal(siteFromHostname("netflix.com"), "netflix");
  assert.equal(siteFromHostname("www.notnetflix.com"), "www.notnetflix.com");
  assert.equal(siteFromHostname("www.youtube.com"), "www.youtube.com");
});

test("onClues keeps the source marker", () => {
  const p = { show: "Dark", season: 1, episode: 2, year: null };
  assert.equal(onClues(newTabState(), { site: "netflix", parsed: p, source: "media" }).clues.source, "media");
  assert.equal(onClues(newTabState(), { site: "netflix", parsed: p }).clues.source, null);
});

test("general site: no film signal means no clues; signals make a movie", async () => {
  await import("./parse.js");
  const parse = globalThis.Watchwise.parseGeneral;
  assert.equal(onClues(newTabState(), { site: "a.com", candidates: ["Some Video"] }, parse).clues, null);
  assert.equal(onClues(newTabState(), { site: "a.com", candidates: ["Show Episode 4"], ogType: "video.movie" }, parse).clues, null);
  const og = onClues(newTabState(), { site: "a.com", candidates: ["Heat"], ogType: "video.movie" }, parse);
  assert.equal(og.clues.kind, "movie");
  // A media session alone (YouTube, music players) is not a film signal on other sites.
  assert.equal(onClues(newTabState(), { site: "a.com", candidates: ["Heat"], media: true }, parse).clues, null);
  assert.equal(onClues(newTabState(), { site: "a.com", source: "media", candidates: ["Heat"] }, parse).clues, null);
  const fromMedia = onClues(newTabState(), { site: "netflix", source: "media", candidates: ["Heat"] }, parse);
  assert.equal(fromMedia.clues.kind, "movie");
  const year = onClues(newTabState(), { site: "a.com", candidates: ["Heat (1995)"] }, parse);
  assert.deepEqual([year.clues.kind, year.clues.year], ["movie", 1995]);
});

test("onClues with parsed:null clears clues and played time", () => {
  let s = play(newTabState(), "k", 0, 400, 2400).state;
  s = onClues(s, { site: "netflix", ...clues(1, 1) });
  const cleared = onClues(s, { site: "netflix", parsed: null });
  assert.equal(cleared.clues, null);
  assert.equal(cleared.playedSeconds, 0);
});

test("enqueue skips an item already acked into recent within 12 h", () => {
  const mk = (id, show, at, extra = {}) => ({ id, site: "netflix", show, season: 1, episode: 1, watchedAt: new Date(at).toISOString(), ...extra });
  const recent = [mk("r", "Breaking Bad", 0, { result: "saved" })];
  assert.equal(enqueue([], mk("a", "breaking bad", 11 * H), 11 * H, recent).length, 0);
  assert.equal(enqueue([], mk("b", "Breaking Bad", 13 * H), 13 * H, recent).length, 1);
  assert.equal(enqueue([], mk("c", "Other", 1 * H), 1 * H, recent).length, 1);
  const movie = { id: "m", site: "a.com", show: "Heat", watchedAt: new Date(0).toISOString() };
  assert.equal(enqueue([], { ...movie, id: "m2" }, 2 * H, [movie]).length, 0);
});

test("alreadyTracked checks queue and recent within 12 h", async () => {
  const { alreadyTracked } = await import("./core.js");
  const d = { site: "a.com", show: "Heat", watchedAt: new Date(0).toISOString() };
  assert.equal(alreadyTracked([], [d], { ...d }, 3 * H), true);
  assert.equal(alreadyTracked([d], [], { ...d }, 3 * H), true);
  assert.equal(alreadyTracked([], [d], { ...d }, 13 * H), false);
  assert.equal(alreadyTracked([], undefined, d, 0), false);
});

test("a season-less episode with a name is an episode and carries episodeTitle", () => {
  const msg = { site: "netflix", parsed: { show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null } };
  let s = onClues(newTabState(), msg);
  assert.equal(s.clues.kind, "episode");
  assert.equal(s.clues.season, null);
  assert.equal(s.clues.episodeTitle, "Red Handed");
  const d = toDetection(s, Date.UTC(2026, 0, 1), true, () => "id1");
  assert.deepEqual(d, {
    id: "id1", site: "netflix", kind: "episode", show: "The Mentalist",
    year: null, season: null, episode: 6, episodeTitle: "Red Handed", confirmed: true,
    watchedAt: "2026-01-01T00:00:00.000Z",
  });
  // No season and no name: not an episode.
  s = onClues(newTabState(), { site: "netflix", parsed: { show: "The Mentalist", season: null, episode: 6, episodeTitle: "" } });
  assert.equal(s.clues.kind, "movie");
});

test("onClues: a different episode name resets played time", () => {
  const msg = (episodeTitle) => ({ site: "netflix", parsed: { show: "The Mentalist", season: null, episode: 6, episodeTitle } });
  let s = onClues(newTabState(), msg("Red Handed"));
  s = { ...s, playedSeconds: 500, fired: true };
  assert.equal(onClues(s, msg("Red Handed")).playedSeconds, 500);
  const next = onClues(s, msg("Red John"));
  assert.equal(next.playedSeconds, 0);
  assert.equal(next.fired, false);
});

test("dedupe tells season-less episodes apart by name", async () => {
  const { alreadyTracked } = await import("./core.js");
  const mk = (episodeTitle) => ({ site: "netflix", show: "The Mentalist", season: null, episode: 6, episodeTitle, watchedAt: new Date(0).toISOString() });
  assert.equal(alreadyTracked([mk("Red Handed")], [], mk("Red Handed"), H), true);
  assert.equal(alreadyTracked([mk("Red Handed")], [], mk("Red John"), H), false);
  assert.equal(enqueue([mk("Red Handed")], mk("Red John"), H).length, 2);
});

// Task ML: remembered Netflix season and the season guard
test("rememberSeason / seasonFor: same season, rollover on E1 after E22, unknown show", async () => {
  const { rememberSeason, seasonFor } = await import("./core.js");
  let m = rememberSeason({}, "  Dark ", 2, 22, 5);
  assert.deepEqual(m, { dark: { season: 2, lastEpisode: 22, updatedAt: 5 } });
  assert.equal(seasonFor(m, "DARK", 23), 2);
  assert.equal(seasonFor(m, "Dark", 1), 3); // next season started
  assert.equal(seasonFor(rememberSeason({}, "Dark", 2, 1, 0), "Dark", 1), 2);
  assert.equal(seasonFor(m, "Other", 4), null);
  assert.equal(seasonFor(undefined, "Dark", 4), null);
  // bad input leaves memory alone
  assert.equal(rememberSeason(m, "", 2, 3, 0), m);
  assert.equal(rememberSeason(m, "Dark", null, 3, 0), m);
  assert.equal(rememberSeason(m, "Dark", 0, 3, 0), m);
});

test("withSeasonMemory: S:E updates memory, season-less fills from memory and marks seasonFrom", async () => {
  const { withSeasonMemory } = await import("./core.js");
  const se = { show: "Dark", season: 2, episode: 5, episodeTitle: "Truths", year: null };
  let r = withSeasonMemory(se, {}, 1);
  assert.equal(r.parsed, se);
  assert.deepEqual(r.memory, { dark: { season: 2, lastEpisode: 5, updatedAt: 1 } });

  const bare = { show: "Dark", season: null, episode: 6, episodeTitle: "Sic Mundus", year: null };
  r = withSeasonMemory(bare, r.memory, 2);
  assert.equal(r.parsed.season, 2);
  assert.equal(r.parsed.seasonFrom, "memory");
  assert.equal(r.memory.dark.lastEpisode, 6);

  r = withSeasonMemory({ ...bare, episode: 1 }, r.memory, 3);
  assert.equal(r.parsed.season, 3);
  assert.deepEqual(r.memory.dark, { season: 3, lastEpisode: 1, updatedAt: 3 });
  // same read again stays on season 3 and doesn't rewrite memory
  const again = withSeasonMemory({ ...bare, episode: 1 }, r.memory, 4);
  assert.equal(again.parsed.season, 3);
  assert.equal(again.memory, r.memory);

  const unknown = withSeasonMemory({ ...bare, show: "Other" }, r.memory, 5);
  assert.equal(unknown.parsed.season, null);
  assert.equal("seasonFrom" in unknown.parsed, false);
  assert.equal(unknown.memory, r.memory);
  assert.deepEqual(withSeasonMemory(null, {}, 0), { parsed: null, memory: {} });
});

test("seasonFrom memory is carried to clues and the detection", () => {
  const parsed = { show: "Dark", season: 2, episode: 6, episodeTitle: "X", year: null, seasonFrom: "memory" };
  const s = onClues(newTabState(), { site: "netflix", parsed });
  assert.equal(s.clues.seasonFrom, "memory");
  const d = toDetection(s, 0, true, () => "i");
  assert.equal(d.seasonFrom, "memory");
  assert.equal(d.season, 2);
  const plain = onClues(newTabState(), { site: "netflix", parsed: { ...parsed, seasonFrom: undefined } });
  assert.equal("seasonFrom" in plain.clues, false);
});

test("queueable: an episode needs a positive integer season and episode", async () => {
  const { queueable } = await import("./core.js");
  assert.equal(queueable({ kind: "episode", season: 2, episode: 3 }), true);
  assert.equal(queueable({ kind: "episode", season: null, episode: 3, episodeTitle: "X" }), false);
  assert.equal(queueable({ kind: "episode", season: 0, episode: 3 }), false);
  assert.equal(queueable({ kind: "episode", season: 1.5, episode: 3 }), false);
  assert.equal(queueable({ kind: "movie", show: "Heat" }), true);
  assert.equal(queueable(null), false);
});

test("dedupe: with a season the episode name is ignored (manual log vs auto-save)", async () => {
  const { alreadyTracked } = await import("./core.js");
  const auto = { site: "netflix", show: "Dark", season: 2, episode: 6, episodeTitle: "X", watchedAt: new Date(0).toISOString() };
  const manual = { site: "netflix", show: "dark", season: 2, episode: 6, watchedAt: new Date(0).toISOString() };
  assert.equal(alreadyTracked([auto], [], manual, H), true);
});

// Fix round
test("markDeclined / isDeclined remember a No per detection", async () => {
  const { markDeclined, isDeclined } = await import("./core.js");
  const d = { site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3 };
  let s = newTabState();
  assert.equal(isDeclined(s, d), false);
  s = markDeclined(s, { ...d, show: "DARK", episodeTitle: "x" });
  assert.equal(isDeclined(s, d), true);
  assert.equal(isDeclined(s, { ...d, episode: 4 }), false);
  assert.equal(markDeclined(s, d).declined.length, 1); // no duplicates
  assert.equal(isDeclined(undefined, d), false);
});

test("dropUnqueueable removes season-less episodes, keeps the rest", async () => {
  const { dropUnqueueable } = await import("./core.js");
  const q = [
    { id: "a", kind: "episode", season: null, episode: 6, episodeTitle: "X" },
    { id: "b", kind: "episode", season: 2, episode: 3 },
    { id: "c", kind: "movie", show: "Heat" },
    { id: "d", kind: "episode", season: 0, episode: 1 },
  ];
  assert.deepEqual(dropUnqueueable(q).map((x) => x.id), ["b", "c"]);
  const ok = [q[1]];
  assert.equal(dropUnqueueable(ok), ok); // unchanged list is returned as is
});

const epClues = (o = {}) => ({ site: "netflix", show: "The Mentalist", season: 3, episode: 6, episodeTitle: null, year: null, kind: "episode", ...o });

test("statusLabel: S/E, E-only, film", async () => {
  const { statusLabel } = await import("./core.js");
  assert.equal(statusLabel({ show: "The Mentalist", season: 3, episode: 6, kind: "episode" }), "The Mentalist · S3 E6");
  assert.equal(statusLabel({ show: "The Mentalist", season: null, episode: 6, kind: "episode" }), "The Mentalist · E6");
  assert.equal(statusLabel({ show: "Heat", season: null, episode: null, kind: "movie" }), "Heat");
});

test("tabStatus covers none, tracking, needs, logged, saved", async () => {
  const { tabStatus, newTabState, detectionKeyOf } = await import("./core.js");
  const base = { ...newTabState(), duration: 1200, lastTime: 510 };
  assert.deepEqual(tabStatus(newTabState(), []), { state: "none", percent: 0, label: "" });
  assert.deepEqual(tabStatus({ ...base, clues: epClues() }, []), { state: "tracking", percent: 50, label: "The Mentalist · S3 E6" });
  assert.equal(tabStatus({ ...base, clues: epClues({ season: null, episodeTitle: "Red Handed" }) }, []).state, "needs");
  assert.equal(tabStatus({ ...base, clues: epClues({ season: null, episodeTitle: "Red Handed" }) }, []).label, "The Mentalist · E6");
  const logged = { ...base, clues: epClues(), logged: { id: "a", key: detectionKeyOf(epClues()) } };
  assert.equal(tabStatus(logged, []).state, "logged");
  assert.equal(tabStatus(logged, [{ id: "a", result: "duplicate" }]).state, "logged");
  assert.equal(tabStatus(logged, [{ id: "b", result: "saved" }]).state, "logged");
  assert.equal(tabStatus(logged, [{ id: "a", result: "saved" }]).state, "saved");
});

test("tabStatus percent is capped at 100 and 0 without duration", async () => {
  const { tabStatus, newTabState } = await import("./core.js");
  const s = { ...newTabState(), clues: epClues() };
  assert.equal(tabStatus({ ...s, duration: 1200, lastTime: 1190 }, []).percent, 100);
  assert.equal(tabStatus({ ...s, duration: 0, lastTime: 50 }, []).percent, 0);
});

test("badgeFor gives exact text, colour and title per state", async () => {
  const { badgeFor } = await import("./core.js");
  const label = "The Mentalist · S3 E6";
  assert.deepEqual(badgeFor({ state: "none", percent: 0, label: "" }), { text: "", color: "#3B82F6", title: "Watchwise" });
  assert.deepEqual(badgeFor({ state: "tracking", percent: 50, label }), { text: "50%", color: "#3B82F6", title: `Tracking ${label} — 50%` });
  assert.deepEqual(badgeFor({ state: "needs", percent: 0, label }), { text: "?", color: "#F59E0B", title: `${label} — set the season` });
  assert.deepEqual(badgeFor({ state: "logged", percent: 0, label }), { text: "✓", color: "#22C55E", title: `Logged ${label} — saves when Watchwise is open` });
  assert.deepEqual(badgeFor({ state: "saved", percent: 0, label }), { text: "✓", color: "#22C55E", title: "Saved to Watchwise" });
});

test("newTabState has logged, toasted, badge as null; onClues resets logged/toasted only on a change", async () => {
  const { newTabState, onClues } = await import("./core.js");
  const n = newTabState();
  assert.equal(n.logged, null);
  assert.equal(n.toasted, null);
  assert.equal(n.badge, null);
  const parse = (e) => ({ show: "The Mentalist", season: 3, episode: e });
  const msg = (e) => ({ site: "netflix", parsed: parse(e) });
  let s = onClues(newTabState(), msg(6));
  s = { ...s, logged: { id: "a", key: "k" }, toasted: "k", badge: { text: "?", color: "x", title: "t" } };
  const same = onClues(s, msg(6));
  assert.deepEqual(same.logged, { id: "a", key: "k" });
  assert.equal(same.toasted, "k");
  const next = onClues(s, msg(7));
  assert.equal(next.logged, null);
  assert.equal(next.toasted, null);
  assert.deepEqual(next.badge, s.badge);
});

test("logged applies only to its own episode: autoplay to S3E7 tracks, back to S3E6 is logged", async () => {
  const { tabStatus, newTabState, onClues, detectionKeyOf } = await import("./core.js");
  const msg = (e) => ({ site: "netflix", parsed: { show: "The Mentalist", season: 3, episode: e } });
  let s = onClues(newTabState(), msg(6));
  s = { ...s, duration: 1200, lastTime: 510, logged: { id: "a", key: detectionKeyOf(s.clues) } };
  assert.equal(tabStatus(s, []).state, "logged");
  s = onClues(s, { site: "netflix", parsed: null });
  assert.equal(tabStatus(s, []).state, "none");
  s = onClues(s, msg(7));
  assert.equal(tabStatus(s, []).state, "tracking");
  s = onClues(s, { site: "netflix", parsed: null });
  s = onClues(s, msg(6));
  assert.equal(tabStatus(s, []).state, "logged");
});

test("findTracked returns the queued or recent item a dedupe hit matched", async () => {
  const { findTracked } = await import("./core.js");
  const H = 60 * 60 * 1000;
  const d = { id: "a", site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, watchedAt: new Date(0).toISOString() };
  assert.equal(findTracked([d], [], { ...d, id: "b" }, H).id, "a");
  assert.equal(findTracked([], [{ ...d, id: "r", result: "saved" }], { ...d, id: "b" }, H).id, "r");
  assert.equal(findTracked([d], [], { ...d, episode: 4 }, H), null);
  assert.equal(findTracked([d], [], d, 13 * H), null);
});

test("dedupe tells two picks with the same name and S/E apart by tmdbId", async () => {
  const { alreadyTracked } = await import("./core.js");
  const mk = (tmdbId) => ({ site: "manual", show: "Dark", kind: "episode", season: 1, episode: 1, watchedAt: new Date(H).toISOString(), ...(tmdbId ? { tmdbId } : {}) });
  assert.equal(alreadyTracked([mk(1)], [], mk(2), H), false);
  assert.equal(alreadyTracked([mk(1)], [], mk(1), H), true);
  assert.equal(alreadyTracked([mk()], [], mk(), H), true);
});

test("globalBadge: count, cap and backed-off title", async () => {
  const { globalBadge } = await import("./core.js");
  assert.deepEqual(globalBadge(0, false), { text: "", color: "#7c3aed", title: "Watchwise" });
  assert.deepEqual(globalBadge(3, false), { text: "3", color: "#7c3aed", title: "3 waiting to sync" });
  assert.equal(globalBadge(120, false).text, "99+");
  assert.equal(globalBadge(120, false).title, "120 waiting to sync");
  assert.equal(globalBadge(3, true).title, "Waiting \u2014 start Watchwise to sync");
  assert.equal(globalBadge(0, true).title, "Watchwise");
});

// --- syncPlan: background-tab sync state machine ---
const T = 1_000_000;
const queued = (n, appTabLive = false, bgSync = true) => ({ type: "queueChanged", queued: n, appTabLive, bgSync });
const fresh = () => ({ tabId: null, openedAt: 0, readyAt: 0, adopted: false, backoffUntil: 0, lastQueueChange: 0 });
const doing = (actions, what) => actions.filter((a) => a.do === what);

// Opens tab 7 at T (debounce tick), returning the state after `opened`.
async function openedAt7() {
  const { syncPlan } = await import("./core.js");
  let r = syncPlan(fresh(), queued(1), T - 15000);
  r = syncPlan(r.state, { type: "tick" }, T);
  assert.deepEqual(r.actions, [{ do: "open" }]);
  return syncPlan(r.state, { type: "opened", tabId: 7 }, T);
}

test("syncPlan constants", async () => {
  const c = await import("./core.js");
  assert.equal(c.SYNC_DEBOUNCE_MS, 15000);
  assert.equal(c.SYNC_READY_MS, 30000);
  assert.equal(c.SYNC_MAX_MS, 90000);
  assert.equal(c.SYNC_BACKOFF_MS, 1800000);
  assert.equal(c.SYNC_STALE_MS, 120000);
});

test("syncPlan: queues then opens after debounce", async () => {
  const { syncPlan } = await import("./core.js");
  let r = syncPlan(fresh(), queued(1), T);
  assert.deepEqual(r.actions, [{ do: "schedule", at: T + 15000 }]);
  assert.deepEqual(syncPlan(r.state, { type: "tick" }, T + 5000).actions.filter((a) => a.do === "open"), []); // early alarm
  r = syncPlan(r.state, { type: "tick" }, T + 15000);
  assert.deepEqual(r.actions, [{ do: "open" }]);
});

test("syncPlan: no open when app tab live", async () => {
  const { syncPlan } = await import("./core.js");
  let r = syncPlan(fresh(), queued(2, true), T);
  assert.deepEqual(r.actions, [{ do: "schedule", at: T + 120000 }]);
  r = syncPlan(r.state, { type: "tick" }, T + 120000);
  assert.deepEqual(r.actions, [{ do: "open" }]);
  // the worker passes liveness on the tick too: a newer queue change resets the stale clock
  let s = syncPlan(fresh(), queued(1, false), T).state;
  r = syncPlan(s, { type: "tick", appTabLive: true }, T + 15000);
  assert.deepEqual(doing(r.actions, "open"), []);
  assert.deepEqual(r.actions, [{ do: "schedule", at: T + 120000 }]);
});

test("syncPlan: no open when bgSync off", async () => {
  const { syncPlan } = await import("./core.js");
  const r = syncPlan(fresh(), queued(3, false, false), T);
  assert.deepEqual(r.actions, []);
  assert.deepEqual(syncPlan(r.state, { type: "tick" }, T + 200000).actions, []);
  // switched off between the queue change and the tick
  const s = syncPlan(fresh(), queued(1), T).state;
  assert.deepEqual(syncPlan(s, { type: "tick", bgSync: false }, T + 15000).actions, []);
  // empty queue: nothing to do either
  assert.deepEqual(syncPlan(fresh(), queued(0), T).actions, []);
});

test("syncPlan: closes when queue empties", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  assert.equal(r.state.tabId, 7);
  assert.equal(r.state.openedAt, T);
  assert.deepEqual(r.actions, [{ do: "schedule", at: T + 30000 }]);
  r = syncPlan(r.state, { type: "ready" }, T + 3000);
  assert.equal(r.state.readyAt, T + 3000);
  assert.deepEqual(r.actions, [{ do: "schedule", at: T + 90000 }]);
  r = syncPlan(r.state, { type: "acked", queued: 1 }, T + 4000);
  assert.deepEqual(doing(r.actions, "close"), []);
  r = syncPlan(r.state, { type: "acked", queued: 0 }, T + 5000);
  assert.deepEqual(r.actions, [{ do: "close", tabId: 7 }]);
  assert.equal(r.state.tabId, null);
  assert.equal(r.state.backoffUntil, 0);
});

test("syncPlan: closes at hard limit", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  r = syncPlan(r.state, { type: "ready" }, T + 1000);
  r = syncPlan(r.state, { type: "tick" }, T + 30000); // ready, so the 30 s check passes
  assert.deepEqual(doing(r.actions, "close"), []);
  r = syncPlan(r.state, { type: "tick" }, T + 90000);
  assert.deepEqual(doing(r.actions, "close"), [{ do: "close", tabId: 7 }]);
  assert.equal(r.state.tabId, null);
  assert.equal(r.state.backoffUntil, 0);
});

test("syncPlan: sync backs off after failure", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  assert.deepEqual(syncPlan(r.state, { type: "navError", tabId: 99 }, T + 1000).actions, []); // another tab
  r = syncPlan(r.state, { type: "navError", tabId: 7 }, T + 1000);
  assert.deepEqual(doing(r.actions, "close"), [{ do: "close", tabId: 7 }]);
  assert.equal(r.state.backoffUntil, T + 1000 + 1800000);
  assert.equal(r.state.tabId, null);
  r = syncPlan(r.state, queued(2), T + 60000);
  assert.deepEqual(r.actions, [{ do: "schedule", at: T + 1000 + 1800000 }]);
  assert.deepEqual(doing(syncPlan(r.state, { type: "tick" }, T + 100000).actions, "open"), []);
  assert.deepEqual(syncPlan(r.state, { type: "tick" }, T + 1000 + 1800000).actions, [{ do: "open" }]);
  // tabs.create threw: navError with no tab backs off too, nothing to close
  const s = syncPlan(syncPlan(fresh(), queued(1), T).state, { type: "tick" }, T + 15000).state;
  r = syncPlan(s, { type: "navError", tabId: null }, T + 15000);
  assert.deepEqual(doing(r.actions, "close"), []);
  assert.equal(r.state.backoffUntil, T + 15000 + 1800000);
});

test("syncPlan: no ready within 30s backs off", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  r = syncPlan(r.state, { type: "tick" }, T + 30000);
  assert.deepEqual(doing(r.actions, "close"), [{ do: "close", tabId: 7 }]);
  assert.equal(r.state.backoffUntil, T + 30000 + 1800000);
  // an ack counts as ready
  r = await openedAt7();
  r = syncPlan(r.state, { type: "acked", queued: 1 }, T + 2000);
  r = syncPlan(r.state, { type: "tick" }, T + 30000);
  assert.deepEqual(doing(r.actions, "close"), []);
});

test("syncPlan: adopted tab is never closed", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  assert.equal(syncPlan(r.state, { type: "activated", tabId: 3 }, T + 1000).state.tabId, 7); // other tab
  r = syncPlan(r.state, { type: "activated", tabId: 7 }, T + 1000);
  assert.deepEqual(r.actions, []);
  assert.equal(r.state.tabId, null);
  assert.equal(r.state.adopted, true);
  let t = syncPlan(r.state, { type: "tick" }, T + 95000);
  assert.deepEqual(doing(t.actions, "close"), []);
  assert.deepEqual(doing(t.actions, "open"), []);
  t = syncPlan(r.state, { type: "acked", queued: 0 }, T + 96000);
  assert.deepEqual(t.actions, []);
  assert.equal(t.state.backoffUntil, 0);
});

test("syncPlan: one tab at a time", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  r = syncPlan(r.state, queued(4), T + 2000);
  assert.deepEqual(doing(r.actions, "open"), []);
  assert.equal(r.state.tabId, 7);
  r = syncPlan(r.state, { type: "tick" }, T + 15000 + 2000);
  assert.deepEqual(doing(r.actions, "open"), []);
  // user closed the sync tab: forgotten, no backoff
  r = syncPlan(r.state, { type: "closed", tabId: 7 }, T + 20000);
  assert.equal(r.state.tabId, null);
  assert.equal(r.state.backoffUntil, 0);
});

test("syncPlan: userAppTab clears backoff", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  r = syncPlan(r.state, { type: "navError", tabId: 7 }, T + 1000);
  assert.ok(r.state.backoffUntil > 0);
  r = syncPlan(r.state, { type: "userAppTab" }, T + 5000);
  assert.equal(r.state.backoffUntil, 0);
});

test("syncPlan: hard close with items left schedules one retry in 30 min", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7(); // queued 1
  r = syncPlan(r.state, { type: "ready" }, T + 1000);
  r = syncPlan(r.state, { type: "tick" }, T + 90000);
  assert.deepEqual(r.actions, [{ do: "close", tabId: 7 }, { do: "schedule", at: T + 90000 + 1800000 }]);
  assert.equal(r.state.tabId, null);
  assert.equal(r.state.backoffUntil, 0); // not a failure
  assert.deepEqual(doing(syncPlan(r.state, { type: "tick" }, T + 100000).actions, "open"), []);
  assert.deepEqual(syncPlan(r.state, { type: "tick" }, T + 90000 + 1800000).actions, [{ do: "open" }]);
});

test("syncPlan: queue emptied without an ack closes the ready sync tab", async () => {
  const { syncPlan } = await import("./core.js");
  let r = await openedAt7();
  // not ready yet: left to the 30 s check
  assert.deepEqual(syncPlan(r.state, queued(0), T + 500).actions, []);
  r = syncPlan(r.state, { type: "ready" }, T + 1000);
  r = syncPlan(r.state, queued(0), T + 2000);
  assert.deepEqual(r.actions, [{ do: "close", tabId: 7 }]);
  assert.equal(r.state.tabId, null);
});

const rated = (queue, recent, id, rating) => rateItem(queue, recent, id, rating, 1000, () => "r1");

test("rating while queued sets field", () => {
  const queue = [{ id: "a", kind: "film", show: "Heat", site: "x" }];
  const r = rated(queue, [], "a", 4);
  assert.equal(r.changed, true);
  assert.equal(r.queue[0].rating, 4);
  assert.equal(queue[0].rating, undefined);
});

test("rating after ack queues a rate item", () => {
  const recent = [{ id: "a", kind: "episode", show: "Dark", site: "netflix", season: 2, episode: 3, tmdbId: 9, mediaType: "tv", result: "saved" }];
  const r = rated([], recent, "a", 5);
  assert.equal(r.changed, true);
  assert.deepEqual(r.queue, [{
    id: "r1", action: "rate", ref: "a", rating: 5, kind: "episode", show: "Dark", site: "netflix",
    season: 2, episode: 3, tmdbId: 9, mediaType: "tv", confirmed: true, watchedAt: new Date(1000).toISOString(),
  }]);
  assert.deepEqual(dropUnqueueable(r.queue), r.queue);
  assert.equal(rated([], [{ ...recent[0], result: "undone" }], "a", 5).changed, false);
});

test("rating for unknown id does nothing", () => {
  assert.equal(rated([], [{ id: "b", result: "saved" }], "a", 3).changed, false);
});

test("invalid rating ignored", () => {
  const queue = [{ id: "a" }];
  for (const v of [0, 6, 2.5, "3", null]) assert.equal(rated(queue, [], "a", v).changed, false);
});

test("resolveRateId: own id, else the deduped item's id", () => {
  const now = Date.now();
  const mk = (id) => ({ id, site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, watchedAt: new Date(now).toISOString() });
  const card = mk("card");
  assert.equal(resolveRateId([mk("q")], [], "card", card, now), "q");
  assert.equal(resolveRateId([], [mk("r")], "card", card, now), "r");
  assert.equal(resolveRateId([card], [], "card", card, now), "card");
  assert.equal(resolveRateId([], [], "card", card, now), "card");
  assert.equal(resolveRateId([mk("q")], [], "card", undefined, now), "card");
  // end to end with rateItem
  assert.equal(rateItem([mk("q")], [], resolveRateId([mk("q")], [], "card", card, now), 4, now).queue[0].rating, 4);
  const r = rateItem([], [{ ...mk("r"), result: "saved" }], resolveRateId([], [mk("r")], "card", card, now), 4, now, () => "n");
  assert.equal(r.queue[0].ref, "r");
});

test("watchlistTarget: TMDB movie/tv link, title cut at the separator", async () => {
  const { watchlistTarget } = await import("./core.js");
  assert.deepEqual(watchlistTarget({ url: "https://www.themoviedb.org/movie/27205-inception", title: "Inception (2010) — The Movie Database (TMDB)" }),
    { show: "Inception", tmdbId: 27205, mediaType: "movie", kind: "movie" });
  assert.deepEqual(watchlistTarget({ url: "https://www.themoviedb.org/tv/1396", title: "Breaking Bad - The Movie Database" }),
    { show: "Breaking Bad", tmdbId: 1396, mediaType: "tv", kind: "episode" });
  // a link wins over the page
  const t = watchlistTarget({ url: "https://example.com/", linkUrl: "https://www.themoviedb.org/movie/603", linkText: "The Matrix", title: "x" });
  assert.equal(t.tmdbId, 603);
  assert.equal(t.show, "The Matrix");
});

test("watchlistTarget: IMDb movie and TV series titles", async () => {
  const { watchlistTarget } = await import("./core.js");
  assert.deepEqual(watchlistTarget({ url: "https://www.imdb.com/title/tt1375666/", title: "Inception (2010) - IMDb" }),
    { show: "Inception", year: 2010, imdbId: "tt1375666", kind: "movie" });
  assert.deepEqual(watchlistTarget({ url: "https://www.imdb.com/title/tt0412142/?ref_=x", title: "House (TV Series 2005–2013) - IMDb" }),
    { show: "House", year: 2005, imdbId: "tt0412142", kind: "episode", mediaType: "tv" });
});

test("watchlistTarget: Letterboxd film, with a leading U+200E", async () => {
  const { watchlistTarget } = await import("./core.js");
  assert.deepEqual(watchlistTarget({ url: "https://letterboxd.com/film/inception/", title: "Inception (2010) directed by Christopher Nolan • Letterboxd" }),
    { show: "Inception", year: 2010, kind: "movie" });
  assert.deepEqual(watchlistTarget({ url: "https://letterboxd.com/film/inception/", title: "‎Inception (2010)" }),
    { show: "Inception", year: 2010, kind: "movie" });
});

test("watchlistTarget: selection text, and null otherwise", async () => {
  const { watchlistTarget } = await import("./core.js");
  assert.deepEqual(watchlistTarget({ url: "https://blog.example.com/", selectionText: " Dune (2021) " }), { show: "Dune", year: 2021, kind: "movie" });
  assert.deepEqual(watchlistTarget({ url: "https://blog.example.com/", selectionText: "Heat" }), { show: "Heat", kind: "movie" });
  assert.equal(watchlistTarget({ url: "https://blog.example.com/", title: "Some blog" }), null);
  assert.equal(watchlistTarget({}), null);
});

test("queueable keeps want/rate items even without a season", async () => {
  const { queueable } = await import("./core.js");
  assert.equal(queueable({ action: "want", kind: "episode", mediaType: "tv", show: "House" }), true);
  assert.equal(queueable({ action: "rate", kind: "episode", show: "House" }), true);
  assert.equal(queueable({ kind: "episode", show: "House" }), false);
  const q = [{ id: "w", action: "want", kind: "episode", show: "House" }];
  assert.equal(dropUnqueueable(q), q);
});

test("resolveRateId: a queued rate item for the episode takes the rating; undone recent is skipped", () => {
  const now = Date.now();
  const mk = (id, extra = {}) => ({ id, site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, watchedAt: new Date(now).toISOString(), ...extra });
  const card = mk("card");
  const rq = mk("rq", { action: "rate", ref: "x", rating: 1 });
  const id = resolveRateId([rq], [], "card", card, now);
  assert.equal(id, "rq");
  const r = rateItem([rq], [], id, 5, now);
  assert.equal(r.changed, true);
  assert.equal(r.queue[0].rating, 5);
  const recent = [mk("newer", { result: "undone" }), mk("older", { result: "saved" })];
  assert.equal(resolveRateId([], recent, "card", card, now), "older");
});

// ---- history / this week ----
const L = (y, m, d, h = 12, mi = 0) => new Date(y, m, d, h, mi);
const hrow = (id, date, kind = "episode") => ({ id, at: date.toISOString(), kind });
const det = (id, date, extra = {}) => ({ id, kind: "episode", watchedAt: date.toISOString(), ...extra });

test("recordHistory: appends plain and watched detections, skips want/rate", () => {
  const now = L(2026, 10, 23).getTime();
  let h = recordHistory([], det("a", L(2026, 10, 23, 9)), now);
  h = recordHistory(h, det("b", L(2026, 10, 23, 10), { action: "watched", kind: "movie" }), now);
  h = recordHistory(h, det("c", L(2026, 10, 23, 11), { action: "want" }), now);
  h = recordHistory(h, det("d", L(2026, 10, 23, 11), { action: "rate" }), now);
  assert.deepEqual(h.map((r) => [r.id, r.kind]), [["a", "episode"], ["b", "movie"]]);
  assert.equal(h[0].at, L(2026, 10, 23, 9).toISOString());
});

test("recordHistory: prunes rows older than 60 days", () => {
  const now = L(2026, 10, 23).getTime();
  const old = hrow("old", new Date(now - 61 * 86400000));
  const keep = hrow("keep", new Date(now - 59 * 86400000));
  const h = recordHistory([old, keep], det("n", new Date(now)), now);
  assert.deepEqual(h.map((r) => r.id), ["keep", "n"]);
});

test("forgetHistory removes by id", () => {
  assert.deepEqual(forgetHistory([{ id: "a" }, { id: "b" }], "a"), [{ id: "b" }]);
});

test("weekSummary: week starts Monday 00:00 local", () => {
  // 2026-11-23 is a Monday (Nov 23, 2026)
  const now = L(2026, 10, 25, 12);
  const sun = hrow("sun", L(2026, 10, 22, 23, 59));
  const mon = hrow("mon", L(2026, 10, 23, 0, 0), "movie");
  const s = weekSummary([sun, mon], now);
  assert.equal(s.episodes, 0);
  assert.equal(s.movies, 1);
});

test("weekSummary: streak counts back from yesterday when today is empty", () => {
  const now = L(2026, 10, 25, 12);
  const h = [hrow("a", L(2026, 10, 24)), hrow("b", L(2026, 10, 23))];
  assert.equal(weekSummary(h, now).streak, 2);
});

test("weekSummary: streak includes today and a gap breaks it", () => {
  const now = L(2026, 10, 25, 12);
  const h = [hrow("a", L(2026, 10, 25, 8)), hrow("b", L(2026, 10, 24)), hrow("c", L(2026, 10, 22))];
  assert.equal(weekSummary(h, now).streak, 2);
  assert.equal(weekSummary([hrow("c", L(2026, 10, 22))], now).streak, 0);
});

test("weekSummary: counts episodes and movies this week", () => {
  const now = L(2026, 10, 26, 12);
  const h = [hrow("a", L(2026, 10, 23)), hrow("b", L(2026, 10, 24)), hrow("c", L(2026, 10, 25), "movie")];
  assert.deepEqual(weekSummary(h, now), { episodes: 2, movies: 1, streak: 3 });
});

test("weekText: plural, singular, zero parts and empty", () => {
  assert.equal(weekText({ episodes: 6, movies: 2, streak: 4 }), "This week: 6 episodes · 2 movies · 4-day streak");
  assert.equal(weekText({ episodes: 1, movies: 1, streak: 1 }), "This week: 1 episode · 1 movie · 1-day streak");
  assert.equal(weekText({ episodes: 3, movies: 0, streak: 0 }), "This week: 3 episodes");
  assert.equal(weekText({ episodes: 0, movies: 0, streak: 0 }), "");
});

test("dueAlerts: due today or earlier, not future, not already notified", () => {
  const items = [
    { tmdbId: 1, season: 2, episode: 6, airDate: "2026-11-23", show: "A" },
    { tmdbId: 2, season: 1, episode: 1, airDate: "2026-11-24", show: "B" },
    { tmdbId: 3, season: 1, episode: 2, airDate: "2026-11-20", show: "C" },
  ];
  const r = dueAlerts(items, { "3:1:2": "2026-11-21" }, "2026-11-23");
  assert.deepEqual(r.due.map((i) => i.tmdbId), [1]);
  assert.equal(r.notified["1:2:6"], "2026-11-23");
  assert.equal(r.notified["3:1:2"], "2026-11-21");
  assert.equal(r.notified["2:1:1"], undefined);
});

test("dueAlerts: prunes notified entries older than 60 days", () => {
  const r = dueAlerts([], { old: "2026-09-01", fresh: "2026-10-01", bad: "x" }, "2026-11-23");
  assert.deepEqual(r.notified, { fresh: "2026-10-01" });
  assert.deepEqual(r.due, []);
});

test("dueAlerts: stale items (over 7 days old) are marked notified but not due", () => {
  const items = [
    { tmdbId: 1, season: 1, episode: 1, airDate: "2026-11-15", show: "Old" },
    { tmdbId: 2, season: 1, episode: 1, airDate: "2026-11-16", show: "Edge" },
    { tmdbId: 3, season: 1, episode: 1, airDate: "2026-11-23", show: "Today" },
  ];
  const r = dueAlerts(items, {}, "2026-11-23");
  assert.deepEqual(r.due.map((i) => i.tmdbId), [2, 3]);
  assert.equal(r.notified["1:1:1"], "2026-11-23");
});

test("resolveRateId: a synced rate item never shadows the item it rates", () => {
  const now = Date.now();
  const mk = (id, extra = {}) => ({ id, site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, watchedAt: new Date(now).toISOString(), ...extra });
  const recent = [mk("rate1", { action: "rate", ref: "orig", rating: 4, result: "saved" }), mk("orig", { result: "saved" })];
  assert.equal(resolveRateId([], recent, "card", mk("card"), now), "orig");
});
