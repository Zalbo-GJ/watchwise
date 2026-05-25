import test from "node:test";
import assert from "node:assert/strict";

await import("./general.js");
const { buildClueMessage } = globalThis.Watchwise;

test("clue message carries og:type", () => {
  const m = buildClueMessage({ title: "Heat", ogTitle: "", pathname: "/", ogType: "video.movie", mediaMetadata: null }, "a.com");
  assert.deepEqual(m, { type: "clues", site: "a.com", candidates: ["Heat", "/"], ogType: "video.movie" });
  const md = buildClueMessage({ title: "Page", pathname: "/x", mediaMetadata: { title: "Heat" } }, "a.com");
  assert.equal("media" in md, false);
  assert.equal(md.ogType, "");
  assert.deepEqual(md.candidates.slice(0, 2), ["Heat", "Page"]);
});

test("no candidates gives no message", () => {
  assert.equal(buildClueMessage({ title: "", pathname: "" }, "a.com"), null);
});
