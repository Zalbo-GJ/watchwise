// Loads background.js against a fake chrome.* and drives its listeners.
import test from "node:test";
import assert from "node:assert/strict";

function area(name, listeners = []) {
  const data = {};
  return {
    data,
    async get(keys) {
      const list = keys == null ? Object.keys(data) : [].concat(keys);
      const out = {};
      for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    async set(obj) {
      const changes = {};
      for (const k of Object.keys(obj)) changes[k] = { oldValue: data[k], newValue: structuredClone(obj[k]) };
      Object.assign(data, structuredClone(obj));
      for (const fn of listeners) fn(changes, name);
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete data[k];
    },
  };
}

function fakeChrome({ tabs = {}, active = null, openPopup, sendMessage, local = {}, session = null } = {}) {
  const on = {};
  const storageListeners = [];
  const ev = (name) => ({ addListener: (fn) => { on[name] = fn; } });
  const calls = { openPopup: 0, windows: [], sent: [], menus: [], badge: [], alarms: [], created: [], removed: [], notes: [] };
  const chrome = {
    storage: { local: area("local", storageListeners), session: area("session"), onChanged: { addListener: (fn) => storageListeners.push(fn) } },
    runtime: {
      onMessage: ev("message"), onInstalled: ev("installed"), onStartup: ev("startup"),
      getURL: (p) => `chrome-extension://id/${p}`,
    },
    alarms: {
      onAlarm: ev("alarm"),
      create: async (name, info) => { calls.alarms.push({ name, ...info }); },
    },
    tabs: {
      onRemoved: ev("removed"),
      onActivated: ev("activated"),
      create: async (o) => {
        calls.created.push(o);
        const id = 500 + calls.created.length;
        tabs[id] = { id, url: o.url };
        return tabs[id];
      },
      remove: async (id) => { calls.removed.push(id); delete tabs[id]; },
      get: async (id) => {
        if (!tabs[id]) throw new Error("No tab");
        return tabs[id];
      },
      query: async () => (active != null ? [tabs[active]] : []),
      sendMessage: async (id, msg, opts) => {
        calls.sent.push({ id, msg, opts });
        return sendMessage ? sendMessage(id, msg) : { shown: true };
      },
    },
    commands: { onCommand: ev("command") },
    contextMenus: {
      onClicked: ev("menu"),
      removeAll: (cb) => { calls.menus = []; if (cb) cb(); },
      create: (item, cb) => { calls.menus.push(item); if (cb) cb(); },
    },
    action: {
      setBadgeText: async (o) => { if (o.tabId != null && !tabs[o.tabId]) throw new Error("No tab"); calls.badge.push({ api: "text", ...o }); },
      setBadgeBackgroundColor: async (o) => { if (o.tabId != null && !tabs[o.tabId]) throw new Error("No tab"); calls.badge.push({ api: "color", ...o }); },
      setTitle: async (o) => { if (o.tabId != null && !tabs[o.tabId]) throw new Error("No tab"); calls.badge.push({ api: "title", ...o }); },
      openPopup: async () => {
        calls.openPopup++;
        if (openPopup) return openPopup();
      },
    },
    windows: { create: async (o) => { calls.windows.push(o); }, getLastFocused: async () => ({ id: 42 }) },
    notifications: { create: (a, b) => { const o = typeof a === "string" ? { ...b, id: a } : a; calls.notes.push(o); }, onClicked: ev("noteClick") },
    webNavigation: { onCommitted: ev("committed"), onErrorOccurred: ev("navError") },
  };
  Object.assign(chrome.storage.local.data, structuredClone(local));
  if (session) chrome.storage.session = session; // shared across a simulated worker restart
  return { chrome, on, calls };
}

let n = 0;
async function boot(opts) {
  const f = fakeChrome(opts);
  globalThis.chrome = f.chrome;
  await import(`./background.js?boot=${++n}`);
  f.send = (msg, sender = {}) =>
    new Promise((resolve) => {
      if (f.on.message(msg, sender, resolve) !== true) resolve(undefined);
    });
  return f;
}

const asks = (f) => f.calls.sent.filter((s) => s.msg.type === "ask");
const toasts = (f) => f.calls.sent.filter((s) => s.msg.type === "toast");

const NETFLIX = { id: 1, url: "https://www.netflix.com/watch/1", title: "Netflix" };

async function watch(f, tabId, duration = 200) {
  for (let t = 0; t <= duration; t += 5) {
    await f.send({ type: "progress", key: "v", currentTime: t, duration }, { tab: { id: tabId } });
  }
}

test("guard: a Netflix episode without a season is never queued", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  const parsed = { show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null };
  await f.send({ type: "clues", site: "netflix", parsed }, { tab: { id: 1 } });
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue || [], []);
  assert.equal(asks(f).length, 0); // not asked either
  // a card answer for a season-less detection is refused too
  await f.send({ type: "confirm", answer: "yes", detection: { id: "x", site: "a.com", kind: "episode", show: "X", season: null, episode: 2, episodeTitle: "Y", watchedAt: new Date().toISOString() } }, { tab: { id: 1 } });
  assert.deepEqual(f.chrome.storage.local.data.queue || [], []);
});

test("Netflix S:E is remembered and fills the next season-less episode", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await f.send({ type: "clues", site: "netflix", parsed: { show: "Dark", season: 2, episode: 5, episodeTitle: "A", year: null } }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.local.data.seasonMemory.dark.season, 2);
  await f.send({ type: "clues", site: "netflix", parsed: { show: "Dark", season: null, episode: 6, episodeTitle: "B", year: null } }, { tab: { id: 1 } });
  await watch(f, 1);
  const q = f.chrome.storage.local.data.queue;
  assert.equal(q.length, 1);
  assert.equal(q[0].season, 2);
  assert.equal(q[0].episode, 6);
  assert.equal(q[0].seasonFrom, "memory");
  assert.equal(q[0].confirmed, true);
  assert.equal(f.chrome.storage.local.data.seasonMemory.dark.lastEpisode, 6);
});

test("manualLog: queued, then already; site naming; Netflix remembers the season", async () => {
  const f = await boot({ tabs: { 1: NETFLIX, 2: { id: 2, url: "https://video.example.com/x" }, 3: { id: 3, url: "chrome://extensions" } } });
  const det = { kind: "episode", show: " Dark ", season: 2, episode: 4, year: null };
  const first = await f.send({ type: "manualLog", tabId: 1, detection: det });
  assert.equal(first.result, "queued");
  assert.deepEqual(await f.send({ type: "manualLog", tabId: 1, detection: det }), { result: "already" });
  const q = f.chrome.storage.local.data.queue;
  assert.equal(first.id, q[0].id); // the reply names the queued item, for Undo
  assert.equal(q.length, 1);
  assert.equal(q[0].site, "netflix");
  assert.equal(q[0].show, "Dark");
  assert.equal(q[0].source, "manual");
  assert.equal(q[0].confirmed, true);
  assert.equal(f.chrome.storage.local.data.seasonMemory.dark.season, 2);

  await f.send({ type: "manualLog", tabId: 2, detection: { kind: "movie", show: "Heat" } });
  await f.send({ type: "manualLog", tabId: 3, detection: { kind: "movie", show: "Heat" } });
  await f.send({ type: "manualLog", tabId: 99, detection: { kind: "movie", show: "Alien" } });
  await f.send({ type: "manualLog", detection: { kind: "movie", show: "Up" } });
  const sites = f.chrome.storage.local.data.queue.map((d) => d.site);
  assert.deepEqual(sites, ["netflix", "video.example.com", "manual", "manual", "manual"]);
  // only Netflix episodes write season memory
  assert.deepEqual(Object.keys(f.chrome.storage.local.data.seasonMemory), ["dark"]);
});

test("manualLog: invalid input is not queued", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: null, episode: 4 } });
  assert.equal(r.result, "invalid");
  assert.ok(r.error);
  assert.equal((await f.send({ type: "manualLog", tabId: 1, detection: { kind: "movie", show: "  " } })).result, "invalid");
  assert.deepEqual(f.chrome.storage.local.data.queue || [], []);
});

async function withClues(f, tabId, parsed, site = "netflix") {
  await f.send({ type: "clues", site, parsed }, { tab: { id: tabId } });
}

test("log-now: complete Netflix clues ask now, without waiting for 85%", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, active: 1 });
  await withClues(f, 1, { show: "Dark", season: 2, episode: 3, episodeTitle: null, year: null });
  await f.on.command("log-now");
  assert.equal(asks(f).length, 1);
  assert.equal(asks(f)[0].msg.type, "ask");
  assert.equal(asks(f)[0].msg.detection.show, "Dark");
  assert.equal(f.calls.openPopup, 0);
  await f.on.command("something-else");
  assert.equal(asks(f).length, 1);
});

test("log-now: season-less, untracked site or no clues opens the popup", async () => {
  const tabs = { 1: NETFLIX, 2: { id: 2, url: "https://a.com/v" } };
  let f = await boot({ tabs, active: 1 });
  await withClues(f, 1, { show: "Dark", season: null, episode: 3, episodeTitle: "X", year: null });
  await f.on.command("log-now");
  assert.equal(asks(f).length, 0);
  assert.equal(f.calls.openPopup, 1);

  f = await boot({ tabs, active: 2 });
  await withClues(f, 2, { show: "Dark", season: 2, episode: 3, year: null }, "a.com");
  await f.on.command("log-now");
  assert.equal(asks(f).length, 0);
  assert.equal(f.calls.openPopup, 1);

  // the same site switched on asks
  f = await boot({ tabs, active: 2 });
  await f.chrome.storage.local.set({ sites: { "https://a.com": { players: [] } } });
  await withClues(f, 2, { show: "Dark", season: 2, episode: 3, year: null }, "a.com");
  await f.on.command("log-now");
  assert.equal(asks(f).length, 1);
  assert.equal(f.calls.openPopup, 0);
});

test("log-now: already logged or card not delivered falls back to popup; both failing is quiet", async () => {
  let f = await boot({ tabs: { 1: NETFLIX }, active: 1, sendMessage: () => { throw new Error("no receiver"); } });
  await withClues(f, 1, { show: "Dark", season: 2, episode: 3, year: null });
  await f.on.command("log-now");
  assert.equal(f.calls.openPopup, 1);

  f = await boot({ tabs: { 1: NETFLIX }, active: 1 });
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } });
  await withClues(f, 1, { show: "Dark", season: 2, episode: 3, year: null });
  await f.on.command("log-now");
  assert.equal(asks(f).length, 0);
  assert.equal(f.calls.openPopup, 1);

  f = await boot({ tabs: {}, active: null, openPopup: () => { throw new Error("needs Chrome 127"); } });
  await f.on.command("log-now"); // must not throw
  assert.equal(f.calls.openPopup, 1);
});

test("context menu: created on install/startup; click stores prefill and opens the popup", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  f.on.installed();
  f.on.startup();
  assert.equal(f.calls.menus.length, 2);
  assert.equal(f.calls.menus[0].title, "Log to Watchwise");
  assert.equal(f.calls.menus[1].id, "add-to-watchlist");
  assert.equal(f.calls.menus[1].title, "Add to Watchwise watchlist");
  assert.deepEqual(f.calls.menus[1].contexts, ["page", "link", "selection"]);
  assert.deepEqual(f.calls.menus[0].contexts, ["page", "selection", "video", "link"]);

  await f.on.menu({ menuItemId: f.calls.menus[0].id, selectionText: "Heat" }, NETFLIX);
  const p = f.chrome.storage.session.data.manualPrefill;
  assert.equal(p.title, "Heat");
  assert.equal(p.from, "selection");
  assert.equal(p.tabId, 1);
  assert.ok(Math.abs(p.at - Date.now()) < 5000);
  assert.equal(f.calls.openPopup, 1);
  assert.equal(f.calls.windows.length, 0);
});

test("context menu: detected show is used; openPopup failing opens a popup window for the tab", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, openPopup: () => { throw new Error("no"); } });
  await withClues(f, 1, { show: "Dark", season: 2, episode: 3, year: null });
  await f.on.menu({ menuItemId: "log-to-watchwise" }, NETFLIX);
  assert.equal(f.chrome.storage.session.data.manualPrefill.title, "Dark");
  assert.equal(f.chrome.storage.session.data.manualPrefill.from, "detected");
  assert.deepEqual(f.calls.windows, [{ url: "chrome-extension://id/popup.html?tab=1", type: "popup", width: 380, height: 600 }]);
});

// Fix round
test("No on the card stops the Netflix 85% auto-queue for that episode", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, active: 1 });
  await withClues(f, 1, { show: "Dark", season: 2, episode: 3, episodeTitle: null, year: null });
  await f.on.command("log-now");
  const asked = asks(f)[0].msg.detection;
  await f.send({ type: "confirm", answer: "no", detection: asked }, { tab: { id: 1 } });
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue || [], []);
  // a different episode on the same tab still auto-queues
  await withClues(f, 1, { show: "Dark", season: 2, episode: 4, episodeTitle: null, year: null });
  await f.send({ type: "progress", key: "w", currentTime: 0, duration: 200 }, { tab: { id: 1 } });
  for (let t = 0; t <= 200; t += 5) {
    await f.send({ type: "progress", key: "w", currentTime: t, duration: 200 }, { tab: { id: 1 } });
  }
  assert.equal(f.chrome.storage.local.data.queue.length, 1);
  assert.equal(f.chrome.storage.local.data.queue[0].episode, 4);
});

test("manualLog on Netflix keys season memory by the tab's detected show", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, { show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null });
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Mentalist", season: 1, episode: 6 } });
  assert.equal(r.result, "queued");
  assert.deepEqual(Object.keys(f.chrome.storage.local.data.seasonMemory), ["the mentalist"]);
  // a typed title for a different show keeps its own name
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Breaking Bad", season: 3, episode: 4 } });
  assert.deepEqual(Object.keys(f.chrome.storage.local.data.seasonMemory).sort(), ["breaking bad", "the mentalist"]);
  // without Netflix episode clues the typed title is used
  const g = await boot({ tabs: { 1: NETFLIX } });
  await g.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 1, episode: 2 } });
  assert.deepEqual(Object.keys(g.chrome.storage.local.data.seasonMemory), ["dark"]);
});

test("startup drops queued episodes without a season left by an earlier build", async () => {
  const at = new Date().toISOString();
  const local = { queue: [
    { id: "a", site: "netflix", kind: "episode", show: "X", season: null, episode: 6, episodeTitle: "Y", watchedAt: at },
    { id: "b", site: "netflix", kind: "episode", show: "X", season: 1, episode: 7, watchedAt: at },
    { id: "c", site: "a.com", kind: "movie", show: "Heat", watchedAt: at },
  ] };
  const f = await boot({ local });
  await f.send({ type: "getTab", tabId: 5 }); // runs after the startup job
  assert.deepEqual(f.chrome.storage.local.data.queue.map((d) => d.id), ["b", "c"]);
});

// Feedback: badge and toasts
const DARK3 = { show: "Dark", season: 2, episode: 3, episodeTitle: null, year: null };
// Per-tab badge calls only (the global badge calls carry no tabId).
const tabCalls = (f) => f.calls.badge.filter((b) => b.tabId != null);
const badgeTexts = (f, tabId) => f.calls.badge.filter((b) => b.api === "text" && b.tabId === tabId).map((b) => b.text);
const lastBadge = (f, tabId) => {
  const pick = (api) => f.calls.badge.filter((b) => b.api === api && b.tabId === tabId).at(-1);
  return { text: pick("text")?.text, color: pick("color")?.color, title: pick("title")?.title };
};

test("badge: set per tab after each save, and only when it changes", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  assert.deepEqual(lastBadge(f, 1), { text: "0%", color: "#3B82F6", title: "Tracking Dark · S2 E3 — 0%" });
  const before = tabCalls(f).length;
  assert.equal(before, 3);
  // 5 progress messages at the same rounded percent (10% of 85% of 1000 s = 85 s)
  for (const t of [85, 85.5, 86, 86.2, 86.4]) {
    await f.send({ type: "progress", key: "v", currentTime: t, duration: 1000 }, { tab: { id: 1 } });
  }
  assert.equal(tabCalls(f).length, before + 3);
  assert.deepEqual(lastBadge(f, 1), { text: "10%", color: "#3B82F6", title: "Tracking Dark · S2 E3 — 10%" });
  assert.ok(tabCalls(f).every((b) => b.tabId === 1));
  assert.deepEqual(f.chrome.storage.session.data["tab:1"].badge, { text: "10%", color: "#3B82F6", title: "Tracking Dark · S2 E3 — 10%" });
});

test("badge: season-less episode needs a season", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, { show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null });
  assert.deepEqual(lastBadge(f, 1), { text: "?", color: "#F59E0B", title: "The Mentalist · E6 — set the season" });
});

test("toast: recognised once per detection; not after a worker restart; again for the next episode", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  assert.equal(toasts(f).length, 1);
  const t = toasts(f)[0];
  assert.equal(t.id, 1);
  assert.deepEqual(t.opts, { frameId: 0 });
  assert.equal(t.msg.kind, "recognised");
  assert.equal(t.msg.needsSeason, false);
  assert.equal(t.msg.detection.show, "Dark");
  assert.equal(t.msg.detection.episode, 3);
  await withClues(f, 1, DARK3);
  await f.send({ type: "progress", key: "v", currentTime: 10, duration: 1000 }, { tab: { id: 1 } });
  assert.equal(toasts(f).length, 1);

  // worker restart: new module, same session storage
  const g = await boot({ tabs: { 1: NETFLIX }, session: f.chrome.storage.session });
  await withClues(g, 1, DARK3);
  await g.send({ type: "progress", key: "v", currentTime: 12, duration: 1000 }, { tab: { id: 1 } });
  assert.equal(toasts(g).length, 0);

  // autoplay: clues -> null -> next episode
  await g.send({ type: "clues", site: "netflix", parsed: null }, { tab: { id: 1 } });
  assert.equal(lastBadge(g, 1).text, null); // cleared, so the global badge shows
  assert.equal(lastBadge(g, 1).title, "Watchwise");
  await withClues(g, 1, { ...DARK3, episode: 4 });
  assert.equal(toasts(g).length, 1);
  assert.equal(toasts(g)[0].msg.detection.episode, 4);
  // no stale percent from the previous episode, before any progress
  assert.deepEqual(lastBadge(g, 1), { text: "0%", color: "#3B82F6", title: "Tracking Dark · S2 E4 — 0%" });
  await g.send({ type: "progress", key: "next", currentTime: 30, duration: 1000 }, { tab: { id: 1 } });
  assert.equal(lastBadge(g, 1).text, "4%");
});

test("toast: a direct clue change to the next episode gets its own recognised toast", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await withClues(f, 1, { ...DARK3, episode: 4 });
  assert.deepEqual(toasts(f).map((t) => t.msg.detection.episode), [3, 4]);
  await withClues(f, 1, { ...DARK3, episode: 4 });
  assert.equal(toasts(f).length, 2);
});

test("toast: toasts off or not a card page skips the tab lookup after the first message", async () => {
  for (const opts of [
    { tabs: { 1: NETFLIX }, local: { settings: { toasts: false } } },
    { tabs: { 2: { id: 2, url: "https://a.com/v" } } },
  ]) {
    const f = await boot(opts);
    const id = Number(Object.keys(opts.tabs)[0]);
    let gets = 0;
    const get = f.chrome.tabs.get;
    f.chrome.tabs.get = (t) => { gets++; return get(t); };
    await withClues(f, id, DARK3, id === 1 ? "netflix" : "a.com");
    const first = gets;
    for (let t = 0; t < 5; t++) {
      await f.send({ type: "progress", key: "v", currentTime: t, duration: 1000 }, { tab: { id } });
    }
    assert.equal(gets, first);
    assert.ok(first <= 1);
    assert.equal(toasts(f).length, 0);
  }
});

test("toast: season-less recognised toast says needsSeason", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, { show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null });
  assert.equal(toasts(f).length, 1);
  assert.equal(toasts(f)[0].msg.kind, "recognised");
  assert.equal(toasts(f)[0].msg.needsSeason, true);
});

test("toast: none on a site that isn't switched on, or with toasts off; badge still set", async () => {
  const tabs = { 1: NETFLIX, 2: { id: 2, url: "https://a.com/v" } };
  let f = await boot({ tabs });
  await withClues(f, 2, DARK3, "a.com");
  assert.equal(toasts(f).length, 0);
  assert.equal(lastBadge(f, 2).text, "0%");

  f = await boot({ tabs, local: { settings: { toasts: false } } });
  await withClues(f, 1, DARK3);
  await watch(f, 1); // auto-queues at 85%
  assert.equal(f.chrome.storage.local.data.queue.length, 1);
  assert.equal(toasts(f).length, 0);
  assert.equal(lastBadge(f, 1).text, "✓");

  // switched-on site toasts
  f = await boot({ tabs, local: { sites: { "https://a.com": { players: [] } } } });
  await withClues(f, 2, DARK3, "a.com");
  assert.equal(toasts(f).length, 1);
});

test("queued from a tab: logged state, logged badge and toast (auto-queue, card, manualLog)", async () => {
  // Netflix auto-queue at 85%
  let f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  const q = f.chrome.storage.local.data.queue;
  assert.equal(q.length, 1);
  assert.equal(f.chrome.storage.session.data["tab:1"].logged.id, q[0].id);
  assert.deepEqual(lastBadge(f, 1), { text: "✓", color: "#22C55E", title: "Logged Dark · S2 E3 — saves when Watchwise is open" });
  const logged = toasts(f).filter((t) => t.msg.kind === "logged");
  assert.equal(logged.length, 1);
  assert.equal(logged[0].msg.detection.id, q[0].id);

  // card confirm (after Alt+Shift+W ask)
  f = await boot({ tabs: { 1: NETFLIX }, active: 1 });
  await withClues(f, 1, DARK3);
  await f.on.command("log-now");
  const asked = asks(f)[0].msg.detection;
  await f.send({ type: "confirm", answer: "yes", detection: asked }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.session.data["tab:1"].logged.id, asked.id);
  assert.equal(toasts(f).filter((t) => t.msg.kind === "logged").length, 1);
  assert.equal(lastBadge(f, 1).text, "✓");

  // manualLog from the popup with a tabId
  f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  assert.equal((await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } })).result, "queued");
  const id = f.chrome.storage.local.data.queue[0].id;
  assert.equal(f.chrome.storage.session.data["tab:1"].logged.id, id);
  assert.equal(toasts(f).filter((t) => t.msg.kind === "logged").length, 1);
  assert.equal(lastBadge(f, 1).text, "✓");
  // "already" is not logged again
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } });
  assert.equal(toasts(f).filter((t) => t.msg.kind === "logged").length, 1);
});

test("ack saved: logged tabs get the saved badge; a closed tab is skipped", async () => {
  const tabs = { 1: NETFLIX, 2: { ...NETFLIX, id: 2 } };
  const f = await boot({ tabs });
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  const id1 = f.chrome.storage.local.data.queue[0].id;
  await withClues(f, 2, { ...DARK3, episode: 5 });
  await watch(f, 2);
  const id2 = f.chrome.storage.local.data.queue[1].id;
  // tab 2 closes
  delete tabs[2];
  await f.on.removed(2);
  const n = tabCalls(f).length;
  assert.deepEqual(await f.send({ type: "ack", id: id2, result: "saved" }), { ok: true });
  assert.equal(tabCalls(f).length, n); // nothing for the closed tab
  assert.deepEqual(await f.send({ type: "ack", id: id1, result: "saved" }), { ok: true });
  assert.deepEqual(lastBadge(f, 1), { text: "✓", color: "#22C55E", title: "Saved to Watchwise" });
  assert.ok(tabCalls(f).slice(n).every((b) => b.tabId === 1));
});

test("openForm from the page opens the popup, else a popup window for the tab", async () => {
  let f = await boot({ tabs: { 1: NETFLIX } });
  assert.deepEqual(await f.send({ type: "openForm" }, { tab: { id: 1 } }), { ok: true });
  assert.equal(f.calls.openPopup, 1);
  assert.equal(f.calls.windows.length, 0);

  f = await boot({ tabs: { 1: NETFLIX }, openPopup: () => { throw new Error("no"); } });
  await f.send({ type: "openForm" }, { tab: { id: 1 } });
  assert.deepEqual(f.calls.windows, [{ url: "chrome-extension://id/popup.html?tab=1", type: "popup", width: 380, height: 600 }]);
});

// Final review fixes
const MENTALIST = { show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null };
const tabState = (f, id) => f.chrome.storage.session.data[`tab:${id}`];

test("I1: Set season on a season-less episode leaves the tab logged, not stuck on ?", async () => {
  for (const typed of ["The Mentalist", "Mentalist"]) {
    const f = await boot({ tabs: { 1: NETFLIX } });
    await withClues(f, 1, MENTALIST);
    assert.equal(lastBadge(f, 1).text, "?");
    const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: typed, season: 3, episode: 6 } });
    assert.equal(r.result, "queued");
    assert.deepEqual(lastBadge(f, 1), { text: "✓", color: "#22C55E", title: "Logged The Mentalist · S3 E6 — saves when Watchwise is open" });
    const s = tabState(f, 1);
    assert.equal(s.clues.season, 3);
    assert.equal(s.clues.seasonFrom, "memory");
    assert.equal(s.toasted, s.logged.key);
    // the page reader repeats the season-less clues: memory fills them, still logged, no new toast
    const before = toasts(f).length;
    await withClues(f, 1, MENTALIST);
    assert.equal(lastBadge(f, 1).text, "✓");
    assert.equal(toasts(f).length, before);
    // 85% doesn't queue it a second time
    await watch(f, 1);
    assert.equal(f.chrome.storage.local.data.queue.length, 1, typed);
  }
});

test("I1: a manual log for another episode leaves season-less clues alone", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, MENTALIST);
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "The Mentalist", season: 3, episode: 7 } });
  assert.equal(tabState(f, 1).clues.season, null);
  assert.equal(lastBadge(f, 1).text, "?");
});

test("I2: Wrong? then a corrected log declines the wrong detection and follows the typed episode", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  assert.deepEqual(await f.send({ type: "openForm", correcting: true }, { tab: { id: 1 } }), { ok: true });
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 4 } });
  assert.equal(r.result, "queued");
  assert.equal(tabState(f, 1).clues.episode, 4);
  assert.equal(tabState(f, 1).correctingKey, null);
  assert.deepEqual(lastBadge(f, 1), { text: "✓", color: "#22C55E", title: "Logged Dark · S2 E4 — saves when Watchwise is open" });
  await watch(f, 1);
  assert.equal(f.chrome.storage.local.data.queue.length, 1);
  // the reader still says E3: declined, so 85% doesn't save it
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue.map((d) => d.episode), [4]);
});

test("I2: correcting to a different show declines the old one; clues stay", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await f.send({ type: "openForm", correcting: true }, { tab: { id: 1 } });
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Breaking Bad", season: 1, episode: 1 } });
  assert.equal(tabState(f, 1).clues.show, "Dark");
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue.map((d) => d.show), ["Breaking Bad"]);
});

test("I2: a plain toolbar log (no correcting flag) declines nothing", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await f.send({ type: "openForm" }, { tab: { id: 1 } });
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Breaking Bad", season: 1, episode: 1 } });
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue.map((d) => d.show), ["Breaking Bad", "Dark"]);
});

test("I3: toast reply {shown:false} (card up) counts as toasted; a failed send retries", async () => {
  let f = await boot({ tabs: { 1: NETFLIX }, sendMessage: () => ({ shown: false }) });
  await withClues(f, 1, DARK3);
  await f.send({ type: "progress", key: "v", currentTime: 10, duration: 1000 }, { tab: { id: 1 } });
  assert.equal(toasts(f).length, 1);
  assert.equal(tabState(f, 1).toasted, "netflix|dark|2|3|");

  let fail = true;
  f = await boot({ tabs: { 1: NETFLIX }, sendMessage: () => { if (fail) throw new Error("no receiver"); return { shown: true }; } });
  await withClues(f, 1, DARK3);
  assert.equal(tabState(f, 1).toasted, null);
  fail = false;
  await f.send({ type: "progress", key: "v", currentTime: 10, duration: 1000 }, { tab: { id: 1 } });
  assert.equal(toasts(f).length, 2);
  assert.equal(tabState(f, 1).toasted, "netflix|dark|2|3|");
});

test("I4: a full page load clears the cached badge; a new origin clears the detection", async () => {
  const tabs = { 1: NETFLIX };
  const f = await boot({ tabs });
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  assert.equal(lastBadge(f, 1).text, "✓");
  // subframe commits are ignored
  await f.on.committed({ tabId: 1, frameId: 2, url: "https://ads.example/x" });
  await f.send({ type: "getTab", tabId: 1 });
  assert.ok(tabState(f, 1).badge);
  // reload on the same origin: badge redrawn on the next message, detection kept
  await f.on.committed({ tabId: 1, frameId: 0, url: "https://www.netflix.com/watch/1" });
  assert.equal(tabState(f, 1).badge, null);
  assert.equal(tabState(f, 1).clues.show, "Dark");
  const n = tabCalls(f).length;
  await withClues(f, 1, DARK3);
  assert.equal(tabCalls(f).length, n + 3);
  assert.equal(lastBadge(f, 1).text, "✓");
  // another origin: detection, logged and toasted cleared
  tabs[1] = { id: 1, url: "https://a.com/v" };
  await f.on.committed({ tabId: 1, frameId: 0, url: "https://a.com/v" });
  const s = tabState(f, 1);
  assert.equal(s.badge, null);
  assert.equal(s.clues, null);
  assert.equal(s.logged, null);
  assert.equal(s.toasted, null);
  // a tab with no state yet is fine
  await f.on.committed({ tabId: 7, frameId: 0, url: "https://a.com/v" });
});

test("M5: a dedupe hit at 85% marks the tab logged with the queued item", async () => {
  const at = new Date().toISOString();
  const item = { id: "q1", site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, year: null, confirmed: true, watchedAt: at };
  let f = await boot({ tabs: { 1: NETFLIX }, local: { queue: [item] } });
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  assert.equal(f.chrome.storage.local.data.queue.length, 1);
  assert.equal(tabState(f, 1).logged.id, "q1");
  assert.equal(lastBadge(f, 1).text, "✓");

  f = await boot({ tabs: { 1: NETFLIX }, local: { recent: [{ ...item, result: "saved", ackedAt: at }] } });
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  assert.deepEqual(lastBadge(f, 1), { text: "✓", color: "#22C55E", title: "Saved to Watchwise" });
});

test("M6: Set season opens the form asking to focus the season", async () => {
  let f = await boot({ tabs: { 1: NETFLIX } });
  await f.send({ type: "openForm", correcting: true, focus: "season" }, { tab: { id: 1 } });
  const flag = f.chrome.storage.session.data.formFocus;
  assert.equal(flag.field, "season");
  assert.equal(flag.tabId, 1);
  assert.ok(Math.abs(flag.at - Date.now()) < 5000);

  f = await boot({ tabs: { 1: NETFLIX }, openPopup: () => { throw new Error("no"); } });
  await f.send({ type: "openForm", focus: "season" }, { tab: { id: 1 } });
  assert.equal(f.calls.windows[0].url, "chrome-extension://id/popup.html?tab=1&focus=season");
  // no hint: no flag
  f = await boot({ tabs: { 1: NETFLIX } });
  await f.send({ type: "openForm" }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.session.data.formFocus, undefined);
});

const WW = (id) => ({ id, url: "http://localhost:3010/#/x" });

test("appRequest: no Watchwise tab -> no-app", async () => {
  const f = await boot({});
  let q;
  f.chrome.tabs.query = async (o) => { q = o; return []; };
  assert.deepEqual(await f.send({ type: "appRequest", op: "search", query: "x" }), { ok: false, error: "no-app" });
  assert.deepEqual(q, { url: "http://localhost:3010/*", discarded: false });
});

test("appRequest: asks only the first tab and returns its answer", async () => {
  const f = await boot({ sendMessage: () => ({ ok: true, data: [{ id: 1 }] }) });
  f.chrome.tabs.query = async () => [WW(7), WW(8)];
  const r = await f.send({ type: "appRequest", op: "search", query: "dark" });
  assert.deepEqual(r, { ok: true, data: [{ id: 1 }] });
  const reqs = f.calls.sent.filter((s) => s.msg.type === "appRequest");
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].id, 7);
  assert.deepEqual(reqs[0].opts, { frameId: 0 });
  assert.equal(reqs[0].msg.op, "search");
  assert.equal(reqs[0].msg.query, "dark");
  assert.ok(reqs[0].msg.reqId);
});

test("appRequest: search with no answer in 5000 ms -> timeout", async (t) => {
  const f = await boot({ sendMessage: () => new Promise(() => {}) });
  f.chrome.tabs.query = async () => [WW(7)];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const p = f.send({ type: "appRequest", op: "search", query: "dark" });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  t.mock.timers.tick(4999);
  await Promise.resolve();
  t.mock.timers.tick(1);
  assert.deepEqual(await p, { ok: false, error: "timeout" });
});

test("appRequest: seasons get 15000 ms before timeout", async (t) => {
  const f = await boot({ sendMessage: () => new Promise(() => {}) });
  f.chrome.tabs.query = async () => [WW(7)];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let done = false;
  const p = f.send({ type: "appRequest", op: "seasons", tvId: 3 }).then((r) => { done = true; return r; });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  t.mock.timers.tick(14999);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(done, false);
  t.mock.timers.tick(1);
  assert.deepEqual(await p, { ok: false, error: "timeout" });
});

test("appRequest: tries tabs newest first, falls through a dead one", async () => {
  const f = await boot({
    sendMessage: (id) => {
      if (id === 7) throw new Error("no receiver");
      return { ok: true, data: [{ id: 2 }] };
    },
  });
  f.chrome.tabs.query = async () => [{ ...WW(7), lastAccessed: 100 }, { ...WW(8), lastAccessed: 900 }, { ...WW(9), lastAccessed: 500 }];
  f.chrome.tabs.sendMessage = ((orig) => async (id, msg, o) => {
    if (id === 8) { f.calls.sent.push({ id, msg, opts: o }); throw new Error("orphaned"); }
    return orig(id, msg, o);
  })(f.chrome.tabs.sendMessage);
  const r = await f.send({ type: "appRequest", op: "search", query: "dark" });
  assert.deepEqual(r, { ok: true, data: [{ id: 2 }] });
  assert.deepEqual(f.calls.sent.filter((s) => s.msg.type === "appRequest").map((s) => s.id), [8, 9]);
});

test("appRequest: tabs exist but none answer -> reload-app", async () => {
  const f = await boot({ sendMessage: () => { throw new Error("no receiver"); } });
  f.chrome.tabs.query = async () => [WW(7), WW(8)];
  assert.deepEqual(await f.send({ type: "appRequest", op: "search", query: "dark" }), { ok: false, error: "reload-app" });
  assert.equal(f.calls.sent.filter((s) => s.msg.type === "appRequest").length, 2);
});

test("appRequest: not queued behind serial work; closed popup does not throw", async () => {
  const f = await boot({ sendMessage: () => ({ ok: true, data: [] }) });
  f.chrome.tabs.query = async () => [WW(7)];
  await new Promise((r) => setTimeout(r, 20)); // let boot-time serial jobs finish first
  let release;
  f.chrome.storage.local.get = () => new Promise((r) => { release = r; });
  f.send({ type: "ack", id: "x", result: "saved" }); // stalls the serial chain
  const r = await f.send({ type: "appRequest", op: "search", query: "ab" });
  assert.equal(r.ok, true);
  release({});
  let threw = false;
  const ret = f.on.message({ type: "appRequest", op: "search", query: "ab" }, {}, () => { threw = true; throw new Error("port closed"); });
  assert.equal(ret, true);
  await new Promise((r2) => setTimeout(r2, 20));
  assert.equal(threw, true);
});

test("undoLog: a queued item is removed, the tab forgets it and won't auto-log it again", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } });
  assert.equal(r.result, "queued");
  assert.equal(f.chrome.storage.session.data["tab:1"].logged.id, r.id);
  assert.deepEqual(await f.send({ type: "undoLog", id: r.id, tabId: 1 }), { result: "undone" });
  assert.deepEqual(f.chrome.storage.local.data.queue, []);
  const st = f.chrome.storage.session.data["tab:1"];
  assert.equal(st.logged, null);
  assert.equal(st.declined.length, 1);
  assert.notEqual(lastBadge(f, 1).text, "✓");
  // reaching 85% afterwards does not queue it again
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue, []);
});

test("undoLog: already synced is gone; unknown tab or id doesn't throw", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } });
  await f.send({ type: "ack", id: r.id, result: "saved" });
  assert.deepEqual(await f.send({ type: "undoLog", id: r.id, tabId: 1 }), { result: "gone" });
  assert.equal(f.chrome.storage.session.data["tab:1"].logged.id, r.id); // left as saved
  // neither queued nor synced (e.g. removed already)
  assert.deepEqual(await f.send({ type: "undoLog", id: "nope", tabId: 42 }), { result: "missing" });
  const g = await boot({ tabs: { 1: NETFLIX } });
  const m = await g.send({ type: "manualLog", tabId: 1, detection: { kind: "movie", show: "Heat" } });
  // the tab closed before Undo: the item still comes out of the queue
  delete g.chrome.storage.session.data["tab:1"];
  assert.deepEqual(await g.send({ type: "undoLog", id: m.id, tabId: 77 }), { result: "undone" });
  assert.deepEqual(g.chrome.storage.local.data.queue, []);
});

test("manualLog correcting (popup Not right?): the wrong detection is declined, 85% skips it", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  const r = await f.send({ type: "manualLog", tabId: 1, correcting: true, detection: { kind: "movie", show: "Heat" } });
  assert.equal(r.result, "queued");
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue.map((d) => d.show), ["Heat"]);
  // without the flag, a different title leaves the detection to auto-log
  const g = await boot({ tabs: { 1: NETFLIX } });
  await withClues(g, 1, DARK3);
  await g.send({ type: "manualLog", tabId: 1, detection: { kind: "movie", show: "Heat" } });
  await watch(g, 1);
  assert.deepEqual(g.chrome.storage.local.data.queue.map((d) => d.show).sort(), ["Dark", "Heat"]);
});

test("undoLog: a different title logged while X plays doesn't decline X", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "movie", show: "Heat" } });
  assert.deepEqual(await f.send({ type: "undoLog", id: r.id, tabId: 1 }), { result: "undone" });
  assert.equal(tabState(f, 1).logged, null);
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue.map((d) => d.show), ["Dark"]);
});

test("undoLog from another tab (queue Remove) clears the tab that logged it", async () => {
  const f = await boot({ tabs: { 1: NETFLIX, 2: { id: 2, url: "https://a.com/x" } } });
  await withClues(f, 1, DARK3);
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } });
  assert.deepEqual(await f.send({ type: "undoLog", id: r.id, tabId: 2 }), { result: "undone" });
  assert.equal(tabState(f, 1).logged, null);
  assert.notEqual(lastBadge(f, 1).text, "✓");
  await watch(f, 1);
  assert.deepEqual(f.chrome.storage.local.data.queue, []);
});

test("manualLog correcting: already/invalid leave no correctingKey behind", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await f.send({ type: "manualLog", tabId: 1, detection: { kind: "movie", show: "Heat" } });
  assert.equal((await f.send({ type: "manualLog", tabId: 1, correcting: true, detection: { kind: "movie", show: "Heat" } })).result, "already");
  assert.ok(!tabState(f, 1).correctingKey);
  assert.equal((await f.send({ type: "manualLog", tabId: 1, correcting: true, detection: { kind: "movie", show: " " } })).result, "invalid");
  assert.ok(!tabState(f, 1).correctingKey);
});

test("openForm correcting (Wrong?) asks the form to focus Title", async () => {
  let f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await f.send({ type: "openForm", correcting: true }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.session.data.formFocus.field, "title");
  f = await boot({ tabs: { 1: NETFLIX }, openPopup: () => { throw new Error("no"); } });
  await f.send({ type: "openForm", correcting: true }, { tab: { id: 1 } });
  assert.equal(f.calls.windows[0].url, "chrome-extension://id/popup.html?tab=1&focus=title");
});

test("global badge: queueing shows the count without a tabId", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  const d = { id: "g1", site: "a.com", kind: "movie", title: "Heat", watchedAt: new Date().toISOString() };
  await f.send({ type: "confirm", answer: "yes", detection: d }, { tab: { id: 1 } });
  const text = f.calls.badge.filter((b) => b.api === "text" && b.tabId === undefined).at(-1);
  assert.equal(text.text, "1");
  const title = f.calls.badge.filter((b) => b.api === "title" && b.tabId === undefined).at(-1);
  assert.equal(title.title, "1 waiting to sync");
  assert.equal(f.calls.badge.filter((b) => b.api === "color" && b.tabId === undefined).at(-1).color, "#7c3aed");
});

test("global badge: a tab with no status clears its own text and shows the global title", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, local: { queue: [{ id: "q", site: "a.com", kind: "movie", title: "X", watchedAt: new Date().toISOString() }] } });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(f.calls.badge.filter((b) => b.api === "text" && b.tabId === undefined).at(-1).text, "1");
  await f.send({ type: "clues", site: "netflix", parsed: { show: "Dark", season: 2, episode: 3, episodeTitle: "A", year: null } }, { tab: { id: 1 } });
  await f.send({ type: "clues", site: "netflix", parsed: null }, { tab: { id: 1 } });
  const last = (api) => f.calls.badge.filter((b) => b.api === api && b.tabId === 1).at(-1);
  assert.equal(last("text").text, null);
  assert.equal(last("title").title, "1 waiting to sync");
  assert.equal(last("color").color, "#7c3aed"); // tab colour must not override the global violet
  // queue grows: the none tab's hover title follows
  await f.chrome.storage.local.set({ queue: [...f.chrome.storage.local.data.queue, { id: "q2", site: "a.com", kind: "movie", title: "Y", watchedAt: new Date().toISOString() }] });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(last("title").title, "2 waiting to sync");
  assert.equal(f.chrome.storage.session.data["tab:1"].badge.title, "2 waiting to sync");
});

const settle = () => new Promise((r) => setTimeout(r, 20));
const queueItem = (id) => ({ id, site: "a.com", kind: "movie", title: "Heat", watchedAt: new Date().toISOString() });

test("background sync: queue grows with no app tab -> alarm opens an inactive sync tab, acks close it", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await f.send({ type: "confirm", answer: "yes", detection: queueItem("s1") }, { tab: { id: 1 } });
  await settle();
  const alarm = f.calls.alarms.at(-1);
  assert.equal(alarm.name, "sync");
  assert.ok(alarm.when >= Date.now() + 14000);
  assert.equal(f.calls.created.length, 0); // debounced
  await f.on.alarm({ name: "sync", scheduledTime: alarm.when });
  // the alarm fired early in real time: re-armed, not opened
  assert.equal(f.calls.created.length, 0);
  const st = f.chrome.storage.session.data.syncTab;
  f.chrome.storage.session.data.syncTab = { ...st, pendingAt: Date.now() - 1 };
  await f.on.alarm({ name: "sync" });
  assert.deepEqual(f.calls.created, [{ url: "http://localhost:3010/#/shelf?sync=1", active: false, windowId: 42 }]);
  const tabId = f.chrome.storage.session.data.syncTab.tabId;
  assert.equal(tabId, 501);
  // the bridge reports ready, the app acks the item, the tab closes
  await f.send({ type: "appReady" }, { tab: { id: tabId } });
  assert.ok(f.chrome.storage.session.data.syncTab.readyAt > 0);
  await f.send({ type: "ack", id: "s1", result: "saved" }, { tab: { id: tabId } });
  assert.deepEqual(f.calls.removed, [tabId]);
  assert.equal(f.chrome.storage.session.data.syncTab.tabId, null);
});

test("background sync: an app tab is live or bgSync is off -> no sync tab", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, local: { settings: { bgSync: false } } });
  await f.chrome.storage.local.set({ queue: [queueItem("s2")] });
  await settle();
  assert.equal(f.calls.alarms.length, 0);
  const g = await boot({ tabs: { 1: NETFLIX, 9: { id: 9, url: "http://localhost:3010/#/shelf" } }, active: 9 });
  await g.chrome.storage.local.set({ queue: [queueItem("s3")] });
  await settle();
  assert.ok(g.calls.alarms.at(-1).when >= Date.now() + 110000); // only the 2 min stale check
});

test("background sync: a failed load backs off with the waiting title; the user's own app tab clears it", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await f.chrome.storage.local.set({ queue: [queueItem("s4")] });
  await settle();
  f.chrome.storage.session.data.syncTab = { ...f.chrome.storage.session.data.syncTab, pendingAt: Date.now() - 1 };
  await f.on.alarm({ name: "sync" });
  const tabId = f.chrome.storage.session.data.syncTab.tabId;
  await f.on.navError({ tabId, frameId: 0, error: "net::ERR_CONNECTION_REFUSED" });
  await settle();
  assert.deepEqual(f.calls.removed, [tabId]);
  assert.ok(f.chrome.storage.session.data.syncTab.backoffUntil > Date.now() + 1700000);
  const title = () => f.calls.badge.filter((b) => b.api === "title" && b.tabId === undefined).at(-1).title;
  assert.equal(title(), "Waiting \u2014 start Watchwise to sync");
  f.chrome.tabs.get = async (id) => ({ id, url: "http://localhost:3010/" });
  await f.send({ type: "appReady" }, { tab: { id: 77 } });
  await settle();
  assert.equal(f.chrome.storage.session.data.syncTab.backoffUntil, 0);
  assert.equal(title(), "1 waiting to sync");
});

test("background sync: an activated sync tab is adopted and never closed", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await f.chrome.storage.local.set({ queue: [queueItem("s5")] });
  await settle();
  f.chrome.storage.session.data.syncTab = { ...f.chrome.storage.session.data.syncTab, pendingAt: Date.now() - 1 };
  await f.on.alarm({ name: "sync" });
  const tabId = f.chrome.storage.session.data.syncTab.tabId;
  await f.on.activated({ tabId, windowId: 42 });
  await f.send({ type: "ack", id: "s5", result: "saved" }, { tab: { id: tabId } });
  assert.deepEqual(f.calls.removed, []);
  assert.equal(f.chrome.storage.session.data.syncTab.tabId, null);
});

test("background sync: a failing sync step doesn't skip the saved badge on ack", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  await watch(f, 1);
  await settle();
  const id = f.chrome.storage.local.data.queue[0].id;
  const warn = console.warn;
  const warned = [];
  console.warn = (...a) => warned.push(a);
  const get = f.chrome.storage.session.get;
  f.chrome.storage.session.get = async (k) => { if (k === "syncTab") throw new Error("boom"); return get(k); };
  try {
    await f.send({ type: "ack", id, result: "saved" }, { tab: { id: 9 } });
  } finally {
    console.warn = warn;
  }
  assert.equal(f.chrome.storage.session.data["tab:1"].badge.title, "Saved to Watchwise");
  assert.equal(warned.length, 1);
});

test("rate: sets rating while queued, queues a rate item after ack, bypasses dedupe", async () => {
  const at = new Date().toISOString();
  const item = { id: "q1", site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, year: null, confirmed: true, watchedAt: at };
  const f = await boot({ tabs: { 1: NETFLIX }, local: { queue: [item] } });
  await f.send({ type: "rate", id: "q1", rating: 4 }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.local.data.queue[0].rating, 4);
  await f.send({ type: "ack", id: "q1", result: "saved" }, {});
  assert.deepEqual(f.chrome.storage.local.data.queue, []);
  await f.send({ type: "rate", id: "q1", rating: 5 }, { tab: { id: 1 } });
  const q = f.chrome.storage.local.data.queue;
  assert.equal(q.length, 1);
  assert.equal(q[0].action, "rate");
  assert.equal(q[0].ref, "q1");
  assert.equal(q[0].rating, 5);
  assert.equal(q[0].season, 2);
  await f.send({ type: "rate", id: "nope", rating: 5 }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.local.data.queue.length, 1);
});

test("rate: a deduped Yes rates the already-tracked item (queued, then acked)", async () => {
  const at = new Date().toISOString();
  const first = { id: "q1", site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, year: null, confirmed: true, watchedAt: at };
  const card = { ...first, id: "card1" };
  const f = await boot({ tabs: { 1: NETFLIX }, local: { queue: [first] } });
  await f.send({ type: "confirm", answer: "yes", detection: card }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.local.data.queue.length, 1); // deduped
  await f.send({ type: "rate", id: "card1", rating: 4, detection: card }, { tab: { id: 1 } });
  assert.equal(f.chrome.storage.local.data.queue[0].rating, 4);
  await f.send({ type: "ack", id: "q1", result: "saved" }, {});
  await f.send({ type: "rate", id: "card1", rating: 2, detection: card }, { tab: { id: 1 } });
  const q = f.chrome.storage.local.data.queue;
  assert.equal(q.length, 1);
  assert.equal(q[0].ref, "q1");
  assert.equal(q[0].rating, 2);
});

test("rate: ignored for an undone item", async () => {
  const at = new Date().toISOString();
  const rec = { id: "q1", site: "netflix", kind: "episode", show: "Dark", season: 2, episode: 3, watchedAt: at, result: "undone" };
  const f = await boot({ tabs: { 1: NETFLIX }, local: { recent: [rec] } });
  await f.send({ type: "rate", id: "card1", rating: 5, detection: { ...rec, id: "card1" } }, { tab: { id: 1 } });
  assert.deepEqual(f.chrome.storage.local.data.queue || [], []);
});

test("watchlist menu: queues a want once, notifies; null target falls back to the form", async () => {
  const TMDB = { id: 7, url: "https://www.themoviedb.org/movie/27205-inception", title: "Inception (2010) — The Movie Database (TMDB)" };
  const f = await boot({ tabs: { 7: TMDB, 1: NETFLIX } });
  const info = { menuItemId: "add-to-watchlist", pageUrl: TMDB.url };
  await f.on.menu(info, TMDB);
  let q = f.chrome.storage.local.data.queue;
  assert.equal(q.length, 1);
  assert.equal(q[0].action, "want");
  assert.equal(q[0].tmdbId, 27205);
  assert.equal(q[0].mediaType, "movie");
  assert.equal(q[0].kind, "movie");
  assert.equal(q[0].show, "Inception");
  assert.equal(q[0].site, "watchlist");
  assert.equal(q[0].confirmed, true);
  assert.ok(q[0].id && q[0].watchedAt);
  assert.equal(f.calls.notes.length, 1);
  assert.equal(f.calls.notes[0].title, "Added to your watchlist");
  assert.equal(f.calls.notes[0].iconUrl, "icons/icon128.png");
  await f.on.menu(info, TMDB);
  assert.equal(f.chrome.storage.local.data.queue.length, 1);
  assert.equal(f.calls.notes.length, 1);
  // a TV want has no season and survives a restart purge
  const TV = { id: 8, url: "https://www.themoviedb.org/tv/1396", title: "Breaking Bad - TMDB" };
  f.chrome.storage.local.data.queue = [];
  await f.on.menu({ menuItemId: "add-to-watchlist" }, TV);

  // nothing recognisable: the prefill form opens instead
  await f.on.menu({ menuItemId: "add-to-watchlist" }, NETFLIX);
  assert.equal(f.calls.openPopup, 1);
  const f2 = await boot({ local: { queue: structuredClone(f.chrome.storage.local.data.queue) } });
  await f2.send({ type: "noop" });
  assert.equal(f2.chrome.storage.local.data.queue.length, 1);
});

test("history: queued log is recorded, undo clears it", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await withClues(f, 1, DARK3);
  const r = await f.send({ type: "manualLog", tabId: 1, detection: { kind: "episode", show: "Dark", season: 2, episode: 3 } });
  assert.equal(r.result, "queued");
  assert.deepEqual(f.chrome.storage.local.data.history.map((h) => h.id), [r.id]);
  assert.deepEqual(await f.send({ type: "undoLog", id: r.id, tabId: 1 }), { result: "undone" });
  assert.deepEqual(f.chrome.storage.local.data.history, []);
});

const localToday = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const UP = () => [{ tmdbId: 7, show: "Dark", season: 2, episode: 6, name: "N", airDate: localToday() }];

test("episode alerts: due item notifies once, not again", async () => {
  const f = await boot({ local: { upcoming: UP() } });
  f.on.startup();
  await settle();
  const eps = () => f.calls.notes.filter((n) => String(n.id).startsWith("ep:"));
  assert.equal(eps().length, 1);
  assert.equal(eps()[0].id, "ep:7:2:6");
  assert.equal(eps()[0].title, "New episode");
  assert.equal(eps()[0].message, "Dark S2 E6 is out");
  assert.equal(eps()[0].iconUrl, "icons/icon128.png");
  assert.ok(f.calls.alarms.some((a) => a.name === "episodes" && a.periodInMinutes === 1440));
  f.on.startup();
  await settle();
  assert.equal(eps().length, 1);
  // second worker run with the stored state also stays quiet
  const f2 = await boot({ local: structuredClone(f.chrome.storage.local.data) });
  f2.on.startup();
  await settle();
  assert.equal(f2.calls.notes.filter((n) => String(n.id).startsWith("ep:")).length, 0);
});

test("episode alerts: off with settings.episodeAlerts false", async () => {
  const f = await boot({ local: { upcoming: UP(), settings: { episodeAlerts: false } } });
  f.on.startup();
  await settle();
  assert.equal(f.calls.notes.length, 0);
});

test("episode alerts: an upcoming message stores the list and checks", async () => {
  const f = await boot();
  const r = await f.send({ type: "upcoming", items: UP() }, { tab: { id: 3 } });
  assert.deepEqual(r, { ok: true });
  await settle();
  assert.equal(f.chrome.storage.local.data.upcoming.length, 1);
  assert.equal(f.calls.notes.filter((n) => String(n.id).startsWith("ep:")).length, 1);
});

test("episode alerts: clicking opens the title page", async () => {
  const f = await boot();
  await f.on.noteClick("ep:7:2:6");
  assert.equal(f.calls.created.at(-1).url, "http://localhost:3010/#/title/tv/7");
  const n = f.calls.created.length;
  await f.on.noteClick("other");
  assert.equal(f.calls.created.length, n);
});

test("startup with items already queued schedules a sync", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, local: { queue: [queueItem("w1")] } });
  await settle();
  const before = f.calls.alarms.filter((a) => a.name === "sync").length;
  await f.on.startup();
  await settle();
  assert.ok(f.calls.alarms.filter((a) => a.name === "sync").length > before);
});

test("switching bgSync back on schedules a sync for waiting items", async () => {
  const f = await boot({ tabs: { 1: NETFLIX }, local: { queue: [queueItem("w2")], settings: { bgSync: false } } });
  await settle();
  assert.equal(f.calls.alarms.filter((a) => a.name === "sync").length, 0);
  await f.chrome.storage.local.set({ settings: { bgSync: true } });
  await settle();
  assert.ok(f.calls.alarms.some((a) => a.name === "sync"));
});

test("confirm yes replies with the queue result", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  const d = { id: "c1", site: "netflix", kind: "movie", show: "Heat", watchedAt: new Date().toISOString() };
  assert.deepEqual(await f.send({ type: "confirm", answer: "yes", detection: d }, { tab: { id: 1 } }), { ok: true, result: "queued" });
  assert.deepEqual(await f.send({ type: "confirm", answer: "yes", detection: { ...d, id: "c2" } }, { tab: { id: 1 } }), { ok: true, result: "already" });
  const bad = { id: "c3", site: "netflix", kind: "episode", show: "Dark", watchedAt: new Date().toISOString() };
  assert.deepEqual(await f.send({ type: "confirm", answer: "yes", detection: bad }, { tab: { id: 1 } }), { ok: true, result: "invalid" });
});

test("watchlist notification without a show name has no leading title", async () => {
  const f = await boot({ tabs: { 1: NETFLIX } });
  await f.on.menu({ menuItemId: "add-to-watchlist", linkUrl: "https://www.themoviedb.org/movie/27205", linkText: "" }, NETFLIX);
  await settle();
  assert.equal(f.calls.notes.length, 1);
  assert.equal(f.calls.notes[0].message, "Saved once Watchwise syncs");
});
