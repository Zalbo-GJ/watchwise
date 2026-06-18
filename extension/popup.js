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

async function getTabState(tab) {
  if (!tab || tab.id == null) return null;
  try {
    return await chrome.runtime.sendMessage({ type: "getTab", tabId: tab.id });
  } catch {
    return null;
  }
}

const seasonsCache = new Map(); // tvId -> seasons reply, shared by the form and Up next
let upNextItem = null; // what Log it logs: {input}
let upNextGate = 0;
let nowLoggedId = null; // the item the card's Undo takes back
let popupTab = null; // the tab this popup is about (set in init)

// Redraw the card and the lists after a log, an undo or a Remove.
async function refresh() {
  const fresh = await getTabState(popupTab);
  await Promise.all([renderNow(fresh), renderLists()]);
}

async function renderNow(state) {
  let recent = [];
  let queue = [];
  try {
    ({ recent = [], queue = [] } = await chrome.storage.local.get(["recent", "queue"]));
  } catch {
    // Show the card without the saved state.
  }
  const status = tabStatus(state, recent);
  nowLoggedId = state && state.logged ? state.logged.id : null;
  const queued = nowLoggedId != null && queue.some((d) => d.id === nowLoggedId);
  const card = nowCard(status, state && state.clues, { queued });
  const empty = card.statusText === "Nothing playing";
  $("now").hidden = empty;
  if (empty) return card;
  $("now-status").dataset.state = status.state;
  $("now-title").textContent = card.title;
  $("now-sub").textContent = card.sub;
  $("now-sub").hidden = !card.sub;
  $("now-status").textContent = card.statusText;
  $("now-bar").hidden = !card.showBar;
  // The bar runs to the 85% mark, where the show is logged.
  $("now-fill").style.width = `${card.percent * 0.85}%`;
  $("now-bar").setAttribute("aria-valuenow", String(card.percent));
  $("now-log").hidden = !card.actions.includes("log");
  $("now-fix").hidden = !card.actions.includes("fix");
  $("now-season").hidden = !card.actions.includes("season");
  $("now-undo").hidden = !card.actions.includes("undo");
  $("now-actions").hidden = card.actions.length === 0;
  // Not awaited: the seasons request can take seconds and must not hold the rest of the popup.
  renderUpNext(status.state, [...queue, ...recent].find((d) => d.id === nowLoggedId)).catch(() => {});
  return card;
}

// "Up next" under a logged/saved episode. Seasons come through the app when the
// item has a TMDB id; otherwise (or if the app is closed) the next number is guessed.
async function renderUpNext(state, item) {
  const gate = ++upNextGate;
  const el = $("up-next");
  upNextItem = null;
  el.hidden = true;
  if (!["logged", "saved"].includes(state) || !item || item.kind !== "episode" || !Number.isInteger(item.season)) return;
  let data = null;
  if (item.tmdbId != null) {
    let reply = seasonsCache.get(item.tmdbId);
    if (!reply) reply = await appRequest({ op: "seasons", tvId: item.tmdbId });
    if (reply && reply.ok && Array.isArray(reply.data) && reply.data.length) {
      seasonsCache.set(item.tmdbId, reply);
      data = reply.data;
    }
  }
  if (gate !== upNextGate) return;
  const next = upNext(data, item.season, item.episode);
  if (!next) return;
  const pick = item.tmdbId != null && item.mediaType ? { id: item.tmdbId, mediaType: item.mediaType } : null;
  const input = formToInput({ show: item.show, kind: "episode", season: next.season, episode: next.episode }, null, pick);
  if (Number.isInteger(item.year)) input.year = item.year;
  upNextItem = { input };
  $("up-next-text").textContent = upNextText(next);
  el.hidden = false;
}

// A settings flag switch: absent = on.
async function initSettingToggle(id, flag) {
  const toggle = $(id);
  try {
    const { settings = {} } = await chrome.storage.local.get("settings");
    toggle.checked = !(settings && settings[flag] === false);
  } catch {
    // Default on.
  }
  toggle.addEventListener("change", async () => {
    try {
      const { settings = {} } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({ settings: { ...settings, [flag]: toggle.checked } });
    } catch {
      toggle.checked = !toggle.checked;
    }
  });
}

const initToasts = () => initSettingToggle("toasts-toggle", "toasts");
const initBgSync = () => initSettingToggle("bgsync-toggle", "bgSync");
const initAlerts = () => initSettingToggle("alerts-toggle", "episodeAlerts");

const label = itemLabel;

function resultTag(r) {
  if (typeof r === "string") return r;
  return r && typeof r.status === "string" ? r.status : "";
}

function li(title, tag, button) {
  const item = document.createElement("li");
  const t = document.createElement("span");
  t.className = "title";
  t.textContent = title;
  item.appendChild(t);
  if (tag) {
    const g = document.createElement("span");
    g.className = "tag";
    g.textContent = tag;
    item.appendChild(g);
  }
  if (button) item.appendChild(button);
  return item;
}

async function renderWeek() {
  const el = $("week-line");
  let text = "";
  try {
    const { history = [] } = await chrome.storage.local.get("history");
    text = weekText(weekSummary(history, Date.now()));
  } catch {
    // No line without the history.
  }
  el.textContent = text;
  el.hidden = !text;
}

async function renderLists() {
  renderWeek();
  const { queue = [], recent = [] } = await chrome.storage.local.get(["queue", "recent"]);
  $("queue").hidden = queue.length === 0;
  $("queue-title").textContent = syncText(queue.length);
  const ql = $("queue-list");
  ql.replaceChildren();
  for (const d of queue) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn ghost";
    b.textContent = "Remove";
    // Through the worker (one at a time with other writes), so tabs that logged it forget it.
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await chrome.runtime.sendMessage({ type: "undoLog", id: d.id, tabId: popupTab && popupTab.id != null ? popupTab.id : null });
      } catch {
        // popup closing; the list redraws next time
      }
      await refresh();
    });
    ql.appendChild(li(label(d), "", b));
  }
  const last = recent.slice(0, 5); // recent is stored newest first
  const rl = $("recent-list");
  rl.replaceChildren();
  for (const d of last) rl.appendChild(li(label(d), resultTag(d.result)));
  $("recent-empty").hidden = last.length > 0;
}

// A right-click prefill for this tab, used once.
async function takePrefill(tabId) {
  try {
    const { manualPrefill } = await chrome.storage.session.get("manualPrefill");
    const fromQuery = tabIdFromSearch(location.search) != null;
    const p = prefillFor(manualPrefill, tabId, Date.now(), { fromQuery });
    if (p) await chrome.storage.session.remove("manualPrefill");
    return p;
  } catch {
    return null;
  }
}

// The worker's "focus a field" flag for this tab (or ?focus=season|title), used once:
// "season" after Set season, "title" after Wrong? on the page.
async function takeFormFocus(tabId) {
  try {
    const { formFocus } = await chrome.storage.session.get("formFocus");
    if (formFocus) await chrome.storage.session.remove("formFocus");
    return formFocusFor(location.search, formFocus, tabId, Date.now());
  } catch {
    return formFocusFor(location.search, null, tabId, Date.now());
  }
}

// What the search knows, for the "pick a title" hint under Season/Episode.
const pickState = { picked: false, results: 0 };
function renderPickHint() {
  const kind = document.querySelector('input[name="kind"]:checked')?.value;
  const text = pickHint({ kind, ...pickState });
  $("log-pick-hint").textContent = text;
  $("log-pick-hint").hidden = !text;
}

function setKind(kind) {
  for (const r of document.querySelectorAll('input[name="kind"]')) r.checked = r.value === kind;
  $("log-se").hidden = kind !== "episode";
  renderPickHint();
}

const numText = (n) => (n == null ? "" : String(n));

// Search and seasons go through the worker to the open Watchwise tab.
async function appRequest(req) {
  try {
    return await chrome.runtime.sendMessage({ type: "appRequest", ...req });
  } catch {
    return undefined; // treated as "didn't answer"
  }
}

function fillSelect(sel, options, placeholder, want) {
  sel.replaceChildren();
  const hasWant = options.some((o) => o.value === want);
  if (!hasWant) {
    const p = document.createElement("option");
    p.value = "";
    p.textContent = placeholder;
    sel.appendChild(p);
  }
  for (const o of options) {
    const el = document.createElement("option");
    el.value = String(o.value);
    el.textContent = o.label;
    sel.appendChild(el);
  }
  sel.value = hasWant ? String(want) : "";
}

// Title search under the Title box: results list, picked title, seasons as selects.
function initSearch(v) {
  const input = $("log-show");
  const list = $("log-results");
  const gate = latestOnly();
  const seasonGate = latestOnly();
  let items = [];
  let active = -1;
  let timer = null;
  let pick = null;
  let seasons = null; // selects in use while set
  let autoPick = null; // the detected title's exact match, for Log now

  const num = (s) => (/^\d+$/.test(s) ? Number(s) : null);

  function note(view) {
    const show = view && view.state !== "results";
    $("log-search").hidden = !show;
    $("log-search-text").textContent = show ? view.text : "";
    $("log-open").hidden = !(view && view.state === "no-app");
  }

  function setActive(i) {
    active = i;
    [...list.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === i)));
    if (i >= 0 && list.children[i]) {
      input.setAttribute("aria-activedescendant", list.children[i].id);
      list.children[i].scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function closeList() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    setActive(-1);
  }

  function openList() {
    if (!items.length) return;
    list.replaceChildren();
    items.forEach((r, i) => {
      const li = document.createElement("li");
      li.id = `log-opt-${i}`;
      li.className = "result";
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      const src = posterUrl(r.posterPath);
      const poster = document.createElement(src ? "img" : "span");
      poster.className = "poster";
      if (src) {
        poster.src = src;
        poster.alt = "";
      }
      poster.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "r-text";
      const t = document.createElement("span");
      t.className = "r-title";
      t.textContent = r.title;
      const m = document.createElement("span");
      m.className = "r-meta";
      m.textContent = [r.year, typeLabel(r.mediaType)].filter(Boolean).join(" · ");
      text.append(t, m);
      li.append(poster, text);
      // Keep focus in the Title box so blur doesn't close the list before the click.
      li.addEventListener("mousedown", (e) => e.preventDefault());
      li.addEventListener("click", () => choose(r));
      list.appendChild(li);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    setActive(-1);
  }

  // Show one of the pair for each field, keeping focus if the hidden one had it.
  function swapFields(toSelects) {
    for (const f of ["season", "episode"]) {
      const box = $(`log-${f}`);
      const sel = $(`log-${f}-select`);
      const [show, hide] = toSelects ? [sel, box] : [box, sel];
      const target = focusHandoff(document.activeElement, hide, show);
      show.hidden = false;
      hide.hidden = true;
      box.closest("label").htmlFor = show.id;
      if (target) {
        target.focus();
        if (typeof target.select === "function" && target.tagName === "INPUT") target.select();
      }
    }
  }

  function useNumbers() {
    if (seasons) {
      // Keep what was chosen in the selects.
      $("log-season").value = $("log-season-select").value;
      $("log-episode").value = $("log-episode-select").value;
    }
    seasons = null;
    swapFields(false);
  }

  function fillEpisodes(want) {
    const s = seasons.find((x) => String(x.season) === $("log-season-select").value);
    fillSelect($("log-episode-select"), episodeOptions(s), "Episode…", want);
  }

  function useSelects(data, want) {
    seasons = data;
    const opts = seasonOptions(data);
    fillSelect($("log-season-select"), opts, "Season…", seasonDefault(opts, want.season));
    fillEpisodes(want.episode);
    swapFields(true);
  }

  async function loadSeasons(tvId, want) {
    const id = seasonGate.next();
    let reply = seasonsCache.get(tvId);
    if (!reply) reply = await appRequest({ op: "seasons", tvId });
    if (!seasonGate.accept(id) || !pick || pick.id !== tvId) return;
    if (reply && reply.ok && Array.isArray(reply.data) && reply.data.length) {
      seasonsCache.set(tvId, reply);
      $("log-picked-hint").hidden = true;
      useSelects(reply.data, want);
    } else {
      $("log-picked-hint").hidden = false;
    }
  }

  function showPicked() {
    const el = $("log-picked");
    el.hidden = !pick;
    pickState.picked = Boolean(pick);
    renderPickHint();
    el.replaceChildren();
    if (!pick) return;
    // A big poster so you can tell which title you picked.
    const src = posterUrl(pick.posterPath, "w185");
    const poster = document.createElement(src ? "img" : "span");
    poster.className = "picked-poster";
    if (src) {
      poster.src = src;
      poster.alt = `Poster for ${pick.title}`;
    } else {
      poster.setAttribute("aria-hidden", "true");
    }
    const text = document.createElement("span");
    text.className = "picked-text";
    const label = document.createElement("span");
    label.className = "picked-label";
    label.textContent = "Picked";
    const t = document.createElement("span");
    t.className = "picked-title";
    t.textContent = pick.title;
    const m = document.createElement("span");
    m.className = "r-meta";
    m.textContent = [pick.year, typeLabel(pick.mediaType)].filter(Boolean).join(" · ");
    const h = document.createElement("span");
    h.id = "log-picked-hint";
    h.className = "r-meta";
    h.hidden = true;
    h.textContent = "Couldn't load its seasons, type the numbers.";
    text.append(label, t, m, h);
    el.append(poster, text);
  }

  function clearPick() {
    if (!pick) return;
    pick = null;
    seasonGate.next();
    useNumbers();
    showPicked();
  }

  function choose(r) {
    const want = seasons
      ? { season: num($("log-season-select").value), episode: num($("log-episode-select").value) }
      : { season: num($("log-season").value.trim()), episode: num($("log-episode").value.trim()) };
    gate.next(); // a search still in flight must not reopen the list over the pick
    clearTimeout(timer);
    useNumbers();
    pick = r;
    input.value = r.title;
    closeList();
    note(null);
    showPicked();
    setKind(r.mediaType === "tv" ? "episode" : "movie");
    if (r.mediaType === "tv") loadSeasons(r.id, want);
  }

  async function run(query, auto) {
    const id = gate.next();
    note(searchingView());
    const reply = await appRequest({ op: "search", query: query.trim() });
    if (!gate.accept(id)) return; // an older search
    const view = searchView(reply);
    items = view.items;
    pickState.results = items.length;
    renderPickHint();
    note(view);
    const def = auto ? pickDefault(items, v.show, v.kind, v.year) : null;
    if (def) autoPick = def;
    if (def) choose(def);
    else if (items.length) openList();
    else closeList();
  }

  input.addEventListener("input", () => {
    gate.next(); // the user is typing: drop anything in flight, incl. the on-open search
    clearPick();
    clearTimeout(timer);
    if (!shouldSearch(input.value)) {
      items = [];
      closeList();
      note(null);
      return;
    }
    timer = setTimeout(() => run(input.value, false), SEARCH_DELAY_MS);
  });

  input.addEventListener("keydown", (e) => {
    const open = !list.hidden;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) openList();
      else setActive(Math.min(active + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      if (!open) return;
      e.preventDefault();
      setActive(Math.max(active - 1, 0));
    } else if (e.key === "Enter") {
      if (open && active >= 0) {
        e.preventDefault(); // pick, don't submit
        choose(items[active]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        closeList();
      }
    }
  });
  input.addEventListener("blur", closeList);
  // Background tab: the popup stays open and the typed title is kept.
  $("log-open").addEventListener("click", () => chrome.tabs.create({ url: WATCHWISE_URL, active: false }));
  $("log-season-select").addEventListener("change", () => fillEpisodes(null));

  // Detected (or prefilled) title: search straight away, pre-select its exact match.
  if (shouldSearch(v.show)) run(v.show, true);

  return {
    get pick() { return pick; },
    get autoPick() { return autoPick; },
    clearPick,
    season: () => (seasons ? $("log-season-select") : $("log-season")),
    episode: () => (seasons ? $("log-episode-select") : $("log-episode")),
  };
}

// Sends one manualLog and reports in `status`; on "queued" offers Undo with `undoBtn`.
async function sendLog(tabId, detection, status, btn, undoBtn, correcting) {
  btn.disabled = true;
  undoBtn.hidden = true;
  status.textContent = "Logging…";
  let reply;
  try {
    const msg = { type: "manualLog", tabId, detection };
    if (correcting) msg.correcting = true;
    reply = await chrome.runtime.sendMessage(msg);
  } catch {
    reply = null;
  }
  status.textContent = resultMessage(reply);
  btn.disabled = false;
  return reply;
}

async function undo(id, tabId, status, btn) {
  btn.disabled = true;
  let reply;
  try {
    reply = await chrome.runtime.sendMessage({ type: "undoLog", id, tabId });
  } catch {
    reply = null;
  }
  btn.disabled = false;
  status.textContent = undoMessage(reply);
  if (reply && ["undone", "gone", "missing"].includes(reply.result)) btn.hidden = true;
  return reply;
}

async function renderLog(tab, state, card) {
  const tabId = tab && tab.id != null ? tab.id : null;
  const [{ seasonMemory = {} }, prefill] = await Promise.all([
    chrome.storage.local.get("seasonMemory"),
    takePrefill(tabId),
  ]);
  const v = formPrefill({
    clues: state && state.clues, memory: seasonMemory, prefill,
    url: tab && tab.url, tabTitle: tab && tab.title, parse: globalThis.Watchwise?.parseCandidates,
  });
  // What the card shows, for Log now (a right-click prefill may differ).
  const detected = state && state.clues && state.clues.show ? formPrefill({ clues: state.clues, memory: seasonMemory }) : null;
  $("log-show").value = v.show;
  $("log-season").value = numText(v.season);
  $("log-episode").value = numText(v.episode);
  setKind(v.kind);
  $("log-hint").textContent = v.hint;
  $("log-hint").hidden = !v.hint;
  $("log-remembered").hidden = !v.remembered;
  $("log-remembered-text").textContent = v.remembered ? `Season ${v.season}, remembered for ${v.show}.` : "";

  const search = initSearch(v);
  const openForm = disclosure($("log-toggle"));
  let correcting = false;
  // A kind that contradicts the picked title goes back to free text.
  const fits = (kind) => !search.pick || (search.pick.mediaType === "tv") === (kind === "episode");
  for (const r of document.querySelectorAll('input[name="kind"]')) {
    r.addEventListener("change", () => {
      if (!r.checked) return;
      if (!fits(r.value)) search.clearPick();
      setKind(r.value);
    });
  }
  const focusSeasonField = () => {
    openForm(true);
    if (!fits("episode")) search.clearPick();
    setKind("episode");
    const f = search.season();
    f.focus();
    if (f.select) f.select();
  };
  const focusTitle = () => {
    openForm(true);
    const t = $("log-show");
    t.focus();
    t.select();
  };
  $("log-change").addEventListener("click", focusSeasonField);


  // Now watching card.
  const nowNote = $("now-note");
  $("now-season").addEventListener("click", focusSeasonField);
  $("now-fix").addEventListener("click", () => {
    correcting = true;
    focusTitle();
  });
  $("now-log").addEventListener("click", async () => {
    if (!detected) return;
    const input = logNowInput(detected, search.autoPick);
    nowNote.classList.remove("sr-only");
    const reply = await sendLog(tabId, input, nowNote, $("now-log"), $("now-undo"), false);
    if (reply && reply.result === "queued") {
      await refresh(); // the card's pill turns to "Logged ✓", with Undo
      nowNote.classList.add("sr-only"); // still announced, not shown twice
      if (!$("now-undo").hidden) $("now-undo").focus();
    }
  });
  $("up-next-log").addEventListener("click", async () => {
    if (!upNextItem) return;
    nowNote.classList.remove("sr-only");
    const reply = await sendLog(tabId, upNextItem.input, nowNote, $("up-next-log"), $("now-undo"), false);
    if (reply && reply.result === "queued") {
      await refresh();
      nowNote.classList.add("sr-only");
    }
  });
  $("now-undo").addEventListener("click", async () => {
    if (nowLoggedId == null) return;
    nowNote.classList.remove("sr-only");
    await undo(nowLoggedId, tabId, nowNote, $("now-undo"));
    await refresh();
    $("log-undo").hidden = true;
    if (!$("now-log").hidden) $("now-log").focus();
  });

  // Closed only for a plain open over a detected show. Nothing playing, a right-click
  // prefill, or Wrong?/Set season on the page open it on Title (or Season).
  const nothing = !card || card.statusText === "Nothing playing";
  if (nothing) {
    $("log-toggle").textContent = "Log what I'm watching";
    $("log-toggle").classList.remove("plus");
  }
  const start = formStart({ detected: !nothing, prefill, focus: await takeFormFocus(tabId) });
  if (start.focus === "season") focusSeasonField();
  else if (start.focus === "title") focusTitle();

  const status = $("log-status");
  const btn = $("log-btn");
  const undoBtn = $("log-undo");
  let lastId = null;
  undoBtn.addEventListener("click", async () => {
    if (lastId == null) return;
    await undo(lastId, tabId, status, undoBtn);
    await refresh();
  });
  $("log-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = document.querySelector('input[name="kind"]:checked')?.value || "episode";
    const detection = formToInput({
      show: $("log-show").value, kind, season: search.season().value, episode: search.episode().value,
    }, v, search.pick);
    const reply = await sendLog(tabId, detection, status, btn, undoBtn, correcting);
    correcting = false; // one try; the worker keeps nothing behind on already/invalid
    if (reply && reply.result === "queued") {
      lastId = reply.id != null ? reply.id : null;
      undoBtn.hidden = lastId == null;
      await refresh();
    }
  });
}

// Opened from the toolbar: the active tab. Opened as a window (popup.html?tab=<id>): that tab.
async function targetTab() {
  const id = tabIdFromSearch(location.search);
  if (id != null) {
    try {
      return await chrome.tabs.get(id);
    } catch {
      return null;
    }
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function initShortcut() {
  $("shortcut-change").addEventListener("click", () => {
    chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
    window.close();
  });
  try {
    $("shortcut-text").textContent = shortcutText(await chrome.commands.getAll());
  } catch {
    // Keep the static text.
  }
}

async function init() {
  $("open").addEventListener("click", openWatchwise);
  disclosure($("queue-toggle"));
  disclosure($("more-toggle"));
  initShortcut();
  const tab = await targetTab();
  popupTab = tab;
  const state = await getTabState(tab);
  const [card] = await Promise.all([renderNow(state), initToasts(), initBgSync(), initAlerts()]);
  await Promise.all([renderLists(), renderSite(tab), renderLog(tab, state, card)]);
}

init();
