import test from "node:test";
import assert from "node:assert/strict";

await import("./readers/general.js");
await import("./prompt.js");
const { promptText, detectionKey, buildCandidates, toastText } = globalThis.Watchwise;

test("episode question", () => {
  assert.equal(
    promptText({ kind: "episode", show: "Breaking Bad", season: 2, episode: 3 }),
    "Mark Breaking Bad S2·E3 as watched?"
  );
});
