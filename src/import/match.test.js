import { matchAll, pickLetterboxdMatch, toEntry, toEntries } from "./match";
import * as tmdb from "../api/tmdb";

const t = (id, title, year, mediaType = "movie") => ({ id, title, year, mediaType, posterPath: null });

test("pickLetterboxdMatch prefers an exact name within a year", () => {
  const c = { name: "Amélie", year: "2001" };
  const results = [t(1, "Amelie from Montmartre", "2001"), t(2, "Amélie", "2001"), t(3, "Amélie", "1990")];
  expect(pickLetterboxdMatch(c, results).id).toBe(2);
});

test("pickLetterboxdMatch rejects results from the wrong year", () => {
  expect(pickLetterboxdMatch({ name: "Dune", year: "2021" }, [t(1, "Dune", "1984")])).toBeNull();
});
