// Drives readers/netflix.js with a fake page to check SPA navigation (autoplay).
import test from "node:test";
import assert from "node:assert/strict";

const sent = [];
let parts = ["Dark", "S1:E1", "Secrets"];
let observer = null;
globalThis.window = globalThis;
globalThis.top = globalThis;
globalThis.location = { pathname: "/watch/1" };
const area = {
  querySelectorAll: () => parts.map((t) => ({ textContent: t })),
  textContent: "",
};
globalThis.document = { title: "Netflix", body: {}, querySelector: () => area };
globalThis.MutationObserver = class {
  constructor(cb) {
    observer = cb;
  }
  observe() {}
};
globalThis.chrome = { runtime: { id: "test", sendMessage: (m) => (sent.push(m), Promise.resolve()) } };

await import("../parse.js");
await import("./netflix-dom.js");
await import("./netflix.js");

const until = async (pred, ms = 5000) => {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("timed out; sent=" + JSON.stringify(sent));
    await new Promise((r) => setTimeout(r, 50));
  }
};

test("autoplay to the next episode clears clues, then sends the new episode", async () => {
  await until(() => sent.length === 1);
  assert.equal(sent[0].parsed.episode, 1);

  // Next episode autoplays: new /watch/ path, overlay hidden (no title parts yet).
  location.pathname = "/watch/2";
  parts = [];
  observer();
  await until(() => sent.length === 2);
  assert.deepEqual(sent[1], { type: "clues", site: "netflix", parsed: null });

  parts = ["Dark", "S1:E2", "Lies"];
  observer();
  await until(() => sent.length === 3);
  assert.equal(sent[2].parsed.episode, 2);
});
