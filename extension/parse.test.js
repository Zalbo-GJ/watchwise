import { test } from "node:test";
import assert from "node:assert/strict";

await import("./parse.js");
const { parseCandidates } = globalThis.Watchwise;

const episode = (show, season, episode) => ({ show, season, episode, year: null });

const cases = [
  ["Watch Breaking Bad Season 2 Episode 3 Online Free", episode("Breaking Bad", 2, 3)],
  ["Breaking Bad S02E03 | SomeSite", episode("Breaking Bad", 2, 3)],
  ["Breaking Bad 2x03", episode("Breaking Bad", 2, 3)],
  ["/tv/breaking-bad-season-2-episode-3", episode("Breaking Bad", 2, 3)],
  ["Breaking Bad - Season 2 - Ep 3 - HD", episode("Breaking Bad", 2, 3)],
  ["Inception (2010) - Watch in HD", { show: "Inception", season: null, episode: null, year: 2010 }],
  ["Home", null],
  ["", null],
  ["Watch Free Movies Online", null],
  // noise words that are real title words stay
  ["Sword Art Online", { show: "Sword Art Online", season: null, episode: null, year: null }],
  ["Born Free", { show: "Born Free", season: null, episode: null, year: null }],
  ["Watch Dogs", { show: "Watch Dogs", season: null, episode: null, year: null }],
  ["The Night Watch", { show: "The Night Watch", season: null, episode: null, year: null }],
  ["Watch Inception Online Free", { show: "Inception", season: null, episode: null, year: null }],
  ["Born Free - HD", { show: "Born Free", season: null, episode: null, year: null }],
  // URL paths as a whole
  ["/tv/breaking-bad/season-2/episode-3", episode("Breaking Bad", 2, 3)],
  ["/tv/breaking-bad/s2e3", episode("Breaking Bad", 2, 3)],
  ["/watch/12345", null],
  ["/watch/ab", null],
  ["/embed/movie", null],
  // years
  ["Blade Runner 2049", { show: "Blade Runner 2049", season: null, episode: null, year: null }],
  ["Wonder Woman 1984", { show: "Wonder Woman 1984", season: null, episode: null, year: null }],
  ["Inception - 2010", { show: "Inception", season: null, episode: null, year: 2010 }],
  // colon between season and episode
  ["Dark S1:E2", episode("Dark", 1, 2)],
  // leading brand
  ["Netflix - Stranger Things", { show: "Stranger Things", season: null, episode: null, year: null }],
  ["Netflix - Stranger Things S01E02", episode("Stranger Things", 1, 2)],
  ["example.com - Dark S1E2", episode("Dark", 1, 2)],
];

for (const [input, expected] of cases) {
  test(`parseCandidates([${JSON.stringify(input)}])`, () => {
    assert.deepEqual(parseCandidates([input]), expected);
  });
}

test("a candidate with season and episode beats an earlier one without", () => {
  assert.deepEqual(
    parseCandidates(["Breaking Bad", "Breaking Bad S01E02 | Site"]),
    episode("Breaking Bad", 1, 2)
  );
});

test("first candidate with a show wins when none has an episode", () => {
  assert.deepEqual(parseCandidates(["", "Inception (2010)", "Other Film"]), {
    show: "Inception", season: null, episode: null, year: 2010,
  });
});

test("bare trailing number stays in the title", () => {
  assert.deepEqual(parseCandidates(["Dune 2021"]), {
    show: "Dune 2021", season: null, episode: null, year: null,
  });
});

test("handles empty and non-string input", () => {
  assert.equal(parseCandidates([]), null);
  assert.equal(parseCandidates([null, undefined, 5]), null);
  assert.equal(parseCandidates(undefined), null);
});

test("slug with year and no episode", () => {
  assert.deepEqual(parseCandidates(["/movie/the-dark-knight-2008"]), {
    show: "The Dark Knight 2008", season: null, episode: null, year: null,
  });
});

// General sites: a film only with a clear signal (spec: otherwise stay quiet).
const { parseGeneral } = globalThis.Watchwise;

test("parseGeneral: a plain title without a film signal is null", () => {
  assert.equal(parseGeneral(["Some Video Title"]), null);
  assert.equal(parseGeneral(["Dune 2021", "/watch/dune"]), null);
});

test("parseGeneral: episodes still parse without any hint", () => {
  assert.deepEqual(parseGeneral(["Breaking Bad S02E03 - Site"]), {
    show: "Breaking Bad", season: 2, episode: 3, year: null,
  });
});

test("parseGeneral: a (YYYY) year in the title makes it a film", () => {
  assert.deepEqual(parseGeneral(["Inception (2010)"]), {
    show: "Inception", season: null, episode: null, year: 2010,
  });
});

test("parseGeneral: the movie hint (og:type or media session) makes it a film", () => {
  assert.deepEqual(parseGeneral(["Heat"], { movie: true }), {
    show: "Heat", season: null, episode: null, year: null,
  });
});

test("parseGeneral: Episode N or Season N without the other is never a film", () => {
  assert.equal(parseGeneral(["Show Episode 5"], { movie: true }), null);
  assert.equal(parseGeneral(["Show Episode 5 (2019)"]), null);
  assert.equal(parseGeneral(["Show", "/show/ep-5"], { movie: true }), null);
  assert.equal(parseGeneral(["Show Season 2"], { movie: true }), null);
});
