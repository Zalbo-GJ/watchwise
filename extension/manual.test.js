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
