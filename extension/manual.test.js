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
