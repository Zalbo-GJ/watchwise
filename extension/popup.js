import "./parse.js";
import { planGrant, addSite, removeSite, siteKind, originPattern } from "./sites.js";
import { tabStatus, weekSummary, weekText } from "./core.js";
import {
  nowCard, formPrefill, formToInput, prefillFor, resultMessage, tabIdFromSearch, formFocusFor, formStart, logNowInput,
  latestOnly, focusHandoff, pickDefault, episodeOptions, seasonOptions, searchView, posterUrl, typeLabel, pickHint, seasonDefault,
  shouldSearch, SEARCH_DELAY_MS, searchingView, undoMessage, syncText, shortcutText, upNext, upNextText, itemLabel,
} from "./manual.js";

const WATCHWISE_URL = "http://localhost:3010/#/shelf";
const $ = (id) => document.getElementById(id);
const openWatchwise = () => chrome.tabs.create({ url: WATCHWISE_URL });

const scriptIds = (origin) => {
  const h = origin.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { top: `ww-top-${h}`, video: `ww-video-${h}` };
};

async function getSites() {
  const { sites = {} } = await chrome.storage.local.get("sites");
  return sites;
}

async function unregister(ids) {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids });
  const have = existing.map((s) => s.id);
  if (have.length) await chrome.scripting.unregisterContentScripts({ ids: have });
}

async function registerVideo(origin, matches) {
  const ids = scriptIds(origin);
  await unregister([ids.video]);
  await chrome.scripting.registerContentScripts([{
    id: ids.video, js: ["readers/video.js"], matches, allFrames: true,
    runAt: "document_idle", persistAcrossSessions: true,
  }]);
}

async function registerSite(origin, patterns) {
  const ids = scriptIds(origin);
  await unregister([ids.top]);
  await chrome.scripting.registerContentScripts([{
    id: ids.top, js: ["parse.js", "readers/general.js", "prompt.js"], css: ["prompt.css"],
    matches: [originPattern(origin)], allFrames: false,
    runAt: "document_idle", persistAcrossSessions: true,
  }]);
  await registerVideo(origin, patterns);
}

async function injectNow(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId }, files: ["parse.js", "readers/general.js", "prompt.js"],
    });
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["prompt.css"] });
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true }, files: ["readers/video.js"],
    });
  } catch {
    // The page may block injection; the registration still applies on next load.
  }
}

async function disableSite(origin) {
  const { sites, revoke } = removeSite(await getSites(), origin);
  const old = scriptIds(origin);
  await unregister([old.top, old.video]);
  await chrome.storage.local.set({ sites });
  if (revoke.length) await chrome.permissions.remove({ origins: revoke });
  // Sites that still use a shared player keep a working video registration.
  for (const [o, s] of Object.entries(sites)) {
    await registerVideo(o, [originPattern(o), ...(s.players || [])]);
  }
}
