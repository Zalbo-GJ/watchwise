import test from "node:test";
import assert from "node:assert/strict";
import { planGrant, removeSite, addSite, siteKind, originPattern } from "./sites.js";

test("planGrant: page first, deduped, skips non-web frames", () => {
  assert.deepEqual(
    planGrant("https://a.com", ["https://a.com", "https://player.io", "about:blank", "https://player.io", "chrome://x"]),
    ["https://a.com/*", "https://player.io/*"],
  );
});

test("planGrant: page first even if frames list it later; http kept", () => {
  assert.deepEqual(
    planGrant("http://a.com", ["https://p.io", "http://a.com"]),
    ["http://a.com/*", "https://p.io/*"],
  );
});

test("planGrant: ignores bad urls and non-web page origin", () => {
  assert.deepEqual(planGrant("chrome://extensions", ["https://p.io"]), []);
  assert.deepEqual(planGrant("https://a.com", ["not a url", ""]), ["https://a.com/*"]);
});

test("planGrant: accepts full frame urls", () => {
  assert.deepEqual(planGrant("https://a.com", ["https://p.io/embed/1?x=2"]), ["https://a.com/*", "https://p.io/*"]);
});

test("removeSite keeps a player another site still uses", () => {
  const sites = {
    "https://a.com": { players: ["https://player.io/*"] },
    "https://b.com": { players: ["https://player.io/*", "https://other.tv/*"] },
  };
  const r = removeSite(sites, "https://a.com");
  assert.deepEqual(r.sites, { "https://b.com": sites["https://b.com"] });
  assert.deepEqual(r.revoke, ["https://a.com/*"]);
  const r2 = removeSite(r.sites, "https://b.com");
  assert.deepEqual(r2.sites, {});
  assert.deepEqual(r2.revoke.sort(), ["https://b.com/*", "https://other.tv/*", "https://player.io/*"]);
});

test("removeSite never revokes netflix or the watchwise host; doesn't mutate", () => {
  const sites = { "https://a.com": { players: ["https://www.netflix.com/*", "http://localhost:3010/*"] } };
  const copy = JSON.parse(JSON.stringify(sites));
  const r = removeSite(sites, "https://a.com");
  assert.deepEqual(r.revoke, ["https://a.com/*"]);
  assert.deepEqual(sites, copy);
});

test("removeSite keeps a page origin that another site uses as a player", () => {
  const sites = { "https://a.com": { players: [] }, "https://b.com": { players: ["https://a.com/*"] } };
  assert.deepEqual(removeSite(sites, "https://a.com").revoke, []);
});

test("removeSite on unknown site is a no-op", () => {
  assert.deepEqual(removeSite({}, "https://x.com"), { sites: {}, revoke: [] });
});

test("addSite stores players without the page pattern", () => {
  const s = addSite({}, "https://a.com", ["https://a.com/*", "https://p.io/*"]);
  assert.deepEqual(s, { "https://a.com": { players: ["https://p.io/*"] } });
});

test("siteKind", () => {
  assert.equal(siteKind("https://www.netflix.com/watch/1"), "netflix");
  assert.equal(siteKind("http://localhost:3010/#/shelf"), "watchwise");
  assert.equal(siteKind("chrome://extensions"), "unsupported");
  assert.equal(siteKind("edge://settings"), "unsupported");
  assert.equal(siteKind("https://chromewebstore.google.com/detail/x"), "unsupported");
  assert.equal(siteKind("https://chrome.google.com/webstore/x"), "unsupported");
  assert.equal(siteKind("about:blank"), "unsupported");
  assert.equal(siteKind(undefined), "unsupported");
  assert.equal(siteKind("https://example.com/a"), "other");
});

test("originPattern", () => {
  assert.equal(originPattern("https://a.com/x?y"), "https://a.com/*");
  assert.equal(originPattern("about:blank"), null);
});
