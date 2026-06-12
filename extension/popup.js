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

function setError(msg) {
  $("site-error").textContent = msg || "";
  $("site-error").hidden = !msg;
}

function playerHosts(patterns, page) {
  return patterns.filter((p) => p !== page).map((p) => new URL(p.replace("/*", "/")).host);
}

function showPlayers(hosts) {
  const el = $("site-players");
  el.hidden = hosts.length === 0;
  el.textContent = hosts.length
    ? `This site plays video from ${hosts.join(", ")} — that's included too.`
    : "";
}

// A disclosure button and the element it shows (aria-controls). Returns open(bool).
function disclosure(btn, { onOpen } = {}) {
  const panel = $(btn.getAttribute("aria-controls"));
  const set = (open) => {
    btn.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open && onOpen) onOpen();
  };
  btn.addEventListener("click", () => set(btn.getAttribute("aria-expanded") !== "true"));
  return set;
}

async function renderSite(tab) {
  const kind = siteKind(tab && tab.url);
  const section = $("site");
  section.hidden = false;
  const note = $("site-note");
  if (kind === "netflix") {
    note.textContent = "Netflix is tracked automatically";
    return;
  }
  if (kind !== "other") {
    note.textContent = "Can't track this page";
    return;
  }
  const origin = new URL(tab.url).origin;
  const pagePattern = originPattern(origin);
  const toggle = $("site-toggle");
  $("site-switch").hidden = false;
  note.textContent = new URL(origin).host;

  const sites = await getSites();
  toggle.checked = Boolean(sites[origin]);
  if (sites[origin]) showPlayers(playerHosts(sites[origin].players || [], pagePattern));

  // Work out what to ask for before the click so the request keeps the user gesture.
  let origins = [pagePattern];
  try {
    const frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) || [];
    origins = planGrant(origin, frames.map((f) => f.url));
  } catch {
    // Fall back to the page origin alone.
  }
  if (!sites[origin]) showPlayers(playerHosts(origins, pagePattern));

  toggle.addEventListener("change", () => {
    setError("");
    if (toggle.checked) {
      // Must be the first thing called in the handler: it needs the click's user gesture.
      const asked = chrome.permissions.request({ origins });
      toggle.disabled = true;
      asked
        .then(async (granted) => {
          if (!granted) throw new Error("denied");
          await registerSite(origin, origins);
          await chrome.storage.local.set({ sites: addSite(await getSites(), origin, origins) });
          await injectNow(tab.id);
          showPlayers(playerHosts(origins, pagePattern));
        })
        .catch((e) => {
          toggle.checked = false;
          setError(e.message === "denied" ? "Permission wasn't granted, so this site isn't tracked." : "Couldn't switch tracking on for this site.");
        })
        .finally(() => { toggle.disabled = false; });
    } else {
      toggle.disabled = true;
      disableSite(origin)
        .then(() => showPlayers([]))
        .catch(() => {
          toggle.checked = true;
          setError("Couldn't switch tracking off for this site.");
        })
        .finally(() => { toggle.disabled = false; });
    }
  });
}
