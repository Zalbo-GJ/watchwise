import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Browse from "./Browse";
import * as tmdb from "../api/tmdb";
import { useShelf } from "../shelf/ShelfContext";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));

const title = (id, name) => ({ mediaType: "movie", id, title: name, year: "2000", posterPath: null, voteAverage: 7, voteCount: 900, genreIds: [], overview: "" });
let search;
function Where() {
  search = useLocation().search;
  return null;
}
const at = (url) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/movie" element={<><Browse mediaType="movie" heading="Movies" blurb="" /><Where /></>} /></Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  useShelf.mockReturnValue({
    entries: new Map([["movie_2", { mediaType: "movie", tmdbId: 2, status: "watched" }]]),
    profile: { region: "US", providers: [] },
  });
  jest.spyOn(tmdb, "getGenres").mockResolvedValue([{ id: 28, name: "Action" }, { id: 18, name: "Drama" }]);
  jest.spyOn(tmdb, "getPopular").mockResolvedValue([title(1, "Popular One")]);
  jest.spyOn(tmdb, "discoverPage").mockResolvedValue({ results: [title(1, "Alpha"), title(2, "Seen It")], totalPages: 3, totalResults: 42 });
});
afterEach(() => jest.restoreAllMocks());

test("without filters it shows the popular list", async () => {
  at("/movie");
  expect(await screen.findByText("Popular One")).toBeInTheDocument();
  expect(tmdb.discoverPage).not.toHaveBeenCalled();
});

test("picking a genre and rating queries discover and updates the URL", async () => {
  at("/movie");
  fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Action" }));
  await waitFor(() => expect(search).toBe("?genres=28"));
  fireEvent.click(screen.getByRole("radio", { name: "7+ ★" }));
  await waitFor(() => expect(search).toBe("?genres=28&rating=7"));
  await waitFor(() =>
    expect(tmdb.discoverPage).toHaveBeenLastCalledWith("movie", expect.objectContaining({ with_genres: "28", "vote_average.gte": 7 })),
  );
  expect(await screen.findByText("42 titles")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Remove filter: Action" })).toBeInTheDocument();
});

test("hide watched removes titles you've watched; clear all resets", async () => {
  at("/movie?genres=18&hide=watched");
  expect(await screen.findByText("Alpha")).toBeInTheDocument();
  expect(screen.queryByText("Seen It")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  await waitFor(() => expect(search).toBe(""));
});
