import test from "node:test";
import assert from "node:assert/strict";
import { planGrant, removeSite, addSite, siteKind, originPattern } from "./sites.js";

test("planGrant: page first, deduped, skips non-web frames", () => {
  assert.deepEqual(
    planGrant("https://a.com", ["https://a.com", "https://player.io", "about:blank", "https://player.io", "chrome://x"]),
    ["https://a.com/*", "https://player.io/*"],
  );
});
