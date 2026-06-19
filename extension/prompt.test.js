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

test("film question", () => {
  assert.equal(promptText({ kind: "movie", show: "Inception" }), "Mark Inception as watched?");
});

test("detection key", () => {
  assert.equal(detectionKey({ show: "Breaking Bad", season: 2, episode: 3 }), "breaking bad|2|3");
  assert.equal(detectionKey({ show: "Inception" }), "inception||");
});

test("candidates order, album, dedupe", () => {
  assert.deepEqual(
    buildCandidates({
      mediaMetadata: { title: "Pilot", album: "Lost" },
      title: "Watch Lost S1E1",
      ogTitle: "Watch Lost S1E1",
      pathname: "/watch/lost",
    }),
    ["Lost Pilot", "Pilot", "Watch Lost S1E1", "/watch/lost"]
  );
  assert.deepEqual(buildCandidates({ mediaMetadata: null, title: "", ogTitle: null, pathname: "/x" }), ["/x"]);
});

test("season-less episode question uses the episode name", () => {
  assert.equal(
    promptText({ kind: "episode", show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed" }),
    "Mark The Mentalist E6 · Red Handed as watched?"
  );
  assert.equal(
    detectionKey({ show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed" }),
    "the mentalist||6|red handed"
  );
});

test("toast text", () => {
  const ep = { kind: "episode", show: "The Mentalist", season: 3, episode: 6 };
  const noSeason = { kind: "episode", show: "The Mentalist", season: null, episode: 6 };
  assert.deepEqual(toastText("recognised", ep, false), {
    text: "▶ Watchwise is tracking — The Mentalist · S3 E6",
    button: "Wrong?",
  });
  assert.deepEqual(toastText("recognised", noSeason, true), {
    text: "Watchwise sees The Mentalist · E6 — ",
    button: "Set season",
  });
  assert.deepEqual(toastText("logged", ep, false), { text: "✓ Logged — The Mentalist · S3 E6", button: null });
  assert.deepEqual(toastText("recognised", { kind: "movie", show: "Inception" }, false), {
    text: "▶ Watchwise is tracking — Inception",
    button: "Wrong?",
  });
});
