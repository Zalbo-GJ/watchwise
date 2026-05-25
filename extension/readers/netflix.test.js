import test from "node:test";
import assert from "node:assert/strict";

await import("./netflix-dom.js");
const { fromTitleParts } = globalThis.Watchwise;

test("S2:E3 marker with episode name", () => {
  assert.deepEqual(fromTitleParts(["Breaking Bad", "S2:E3", "Bit by a Dead Bee"]), {
    kind: "episode", show: "Breaking Bad", season: 2, episode: 3, episodeTitle: "Bit by a Dead Bee", year: null,
  });
});

test("episode number without a season keeps the episode name", () => {
  assert.deepEqual(fromTitleParts(["The Mentalist", "E6", "Red Handed"]), {
    kind: "episode", show: "The Mentalist", season: null, episode: 6, episodeTitle: "Red Handed", year: null,
  });
  assert.equal(fromTitleParts(["The Mentalist", "E6"]), null);
});

test("S:E without an episode name has a null episodeTitle", () => {
  assert.equal(fromTitleParts(["Dark", "S1:E1"]).episodeTitle, null);
});

test("long form marker", () => {
  const r = fromTitleParts(["Breaking Bad", "Season 2: Episode 3"]);
  assert.equal(r.kind, "episode");
  assert.equal(r.show, "Breaking Bad");
  assert.equal(r.season, 2);
  assert.equal(r.episode, 3);
});

test("other marker shapes", () => {
  for (const marker of ["S2 E3", "Season 2 Episode 3", "s2:e3"]) {
    const r = fromTitleParts(["Dark", marker]);
    assert.equal(r.season, 2, marker);
    assert.equal(r.episode, 3, marker);
  }
  const r = fromTitleParts(["Dark", "Season 2", "Ep. 3", "Name"]);
  assert.equal(r.season, 2);
  assert.equal(r.episode, 3);
  assert.equal(r.show, "Dark");
});

test("single part is a movie", () => {
  assert.deepEqual(fromTitleParts(["Inception"]), {
    kind: "movie", show: "Inception", season: null, episode: null, year: null,
  });
});

test("year only when a part is exactly a year", () => {
  assert.equal(fromTitleParts(["Inception", "2010"]).year, 2010);
  assert.equal(fromTitleParts(["Blade Runner 2049"]).year, null);
});

test("empty input is null", () => {
  assert.equal(fromTitleParts([]), null);
  assert.equal(fromTitleParts(["", "  "]), null);
  assert.equal(fromTitleParts(null), null);
});

test("ambiguous parts are null, never a movie", () => {
  assert.equal(fromTitleParts(["Show", "Some Name"]), null);
  assert.equal(fromTitleParts(["Show", "T2:E3", "Name"]), null);
  assert.equal(fromTitleParts(["Show", "S2"]), null);
  assert.equal(fromTitleParts(["Show", "E3"]), null);
});

test("movie with year part", () => {
  assert.deepEqual(fromTitleParts(["Inception", "2010"]), {
    kind: "movie", show: "Inception", season: null, episode: null, year: 2010,
  });
});
