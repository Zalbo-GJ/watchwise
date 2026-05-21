import test from "node:test";
import assert from "node:assert/strict";

await import("./netflix-dom.js");
const { fromTitleParts } = globalThis.Watchwise;

test("S2:E3 marker with episode name", () => {
  assert.deepEqual(fromTitleParts(["Breaking Bad", "S2:E3", "Bit by a Dead Bee"]), {
    kind: "episode", show: "Breaking Bad", season: 2, episode: 3, episodeTitle: "Bit by a Dead Bee", year: null,
  });
});
