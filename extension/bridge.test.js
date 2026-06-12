import { test } from "node:test";
import assert from "node:assert/strict";
import "./bridge.js";

function setup(queue = []) {
  const posted = [];
  const sent = [];
  const listeners = {};
  let changed;
  const win = {
    location: { origin: "http://localhost:3010" },
    postMessage: (m, o) => posted.push([m, o]),
    addEventListener: (t, f) => (listeners[t] = f),
  };
  const chromeApi = {
    storage: {
      local: { get: async () => ({ queue }) },
      onChanged: { addListener: (f) => (changed = f) },
    },
    runtime: { sendMessage: async (m) => sent.push(m) },
  };
  const b = globalThis.Watchwise.createBridge(win, chromeApi);
  return { win, posted, sent, listeners, changed: () => changed, b };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("posts hello on load to the page origin", () => {
  const { posted } = setup();
  assert.deepEqual(posted[0], [{ source: "watchwise-ext", type: "hello" }, "http://localhost:3010"]);
});

test("ready posts the current queue", async () => {
  const { win, posted, listeners } = setup([{ id: "a" }]);
  listeners.message({ source: win, data: { source: "watchwise-app", type: "ready" } });
  await tick();
  assert.deepEqual(posted[1][0], { source: "watchwise-ext", type: "queue", items: [{ id: "a" }] });
});

test("ready tells the worker the app is up", async () => {
  const { win, sent, listeners } = setup();
  listeners.message({ source: win, data: { source: "watchwise-app", type: "ready" } });
  await tick();
  assert.deepEqual(sent, [{ type: "appReady" }]);
});

test("upcoming from the page is relayed to the worker", async () => {
  const { win, sent, listeners } = setup();
  const items = [{ tmdbId: 1, show: "X", season: 2, episode: 6, name: "N", airDate: "2026-11-23" }];
  listeners.message({ source: win, data: { source: "watchwise-app", type: "upcoming", items } });
  await tick();
  assert.deepEqual(sent, [{ type: "upcoming", items }]);
  listeners.message({ source: win, data: { source: "watchwise-app", type: "upcoming", items: "bad" } });
  await tick();
  assert.equal(sent.length, 1);
});

test("queue storage change re-posts, other changes do not", async () => {
  const { posted, changed } = setup([{ id: "a" }]);
  changed()({ recent: {} }, "local");
  changed()({ queue: {} }, "sync");
  await tick();
  assert.equal(posted.length, 1);
  changed()({ queue: {} }, "local");
  await tick();
  assert.equal(posted.length, 2);
});

test("forwards acks to the worker", () => {
  const { win, sent, listeners } = setup();
  listeners.message({ source: win, data: { source: "watchwise-app", type: "ack", id: "x", result: "saved" } });
  assert.deepEqual(sent, [{ type: "ack", id: "x", result: "saved" }]);
});

test("ignores foreign sources and other senders", async () => {
  const { win, posted, sent, listeners } = setup();
  listeners.message({ source: {}, data: { source: "watchwise-app", type: "ack", id: "x" } });
  listeners.message({ source: win, data: { source: "other", type: "ack", id: "x" } });
  listeners.message({ source: win, data: { source: "watchwise-ext", type: "ready" } });
  listeners.message({ source: win, data: null });
  await tick();
  assert.equal(sent.length, 0);
  assert.equal(posted.length, 1);
});

function withRuntime() {
  const s = setup();
  const sent = [];
  s.respond = (m) => sent.push(m);
  s.sent2 = sent;
  s.relay = (msg) => s.b.onRuntimeMessage(msg, {}, s.respond);
  return s;
}

test("appRequest posts the request and answers with the matching response", () => {
  const s = withRuntime();
  const ret = s.relay({ type: "appRequest", reqId: "r1", op: "search", query: "dark" });
  assert.equal(ret, true);
  assert.deepEqual(s.posted[1], [{ source: "watchwise-ext", type: "request", reqId: "r1", op: "search", query: "dark" }, "http://localhost:3010"]);
  s.listeners.message({ source: s.win, data: { source: "watchwise-app", type: "response", reqId: "other", ok: true, data: [] } });
  assert.equal(s.sent2.length, 0);
  s.listeners.message({ source: {}, data: { source: "watchwise-app", type: "response", reqId: "r1", ok: true, data: [] } });
  assert.equal(s.sent2.length, 0);
  s.listeners.message({ source: s.win, data: { source: "watchwise-app", type: "response", reqId: "r1", ok: true, data: [{ id: 1 }] } });
  assert.deepEqual(s.sent2, [{ ok: true, data: [{ id: 1 }] }]);
  s.listeners.message({ source: s.win, data: { source: "watchwise-app", type: "response", reqId: "r1", ok: true, data: [] } });
  assert.equal(s.sent2.length, 1);
});

test("appRequest relays seasons and errors; ignores other messages", () => {
  const s = withRuntime();
  assert.equal(s.relay({ type: "ack" }), false);
  s.relay({ type: "appRequest", reqId: "r2", op: "seasons", tvId: 5 });
  assert.deepEqual(s.posted[1][0], { source: "watchwise-ext", type: "request", reqId: "r2", op: "seasons", tvId: 5 });
  s.listeners.message({ source: s.win, data: { source: "watchwise-app", type: "response", reqId: "r2", ok: false, error: "boom" } });
  assert.deepEqual(s.sent2, [{ ok: false, error: "boom" }]);
});
