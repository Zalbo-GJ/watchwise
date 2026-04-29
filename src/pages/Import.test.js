import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Import from "./Import";
import { useShelf } from "../shelf/ShelfContext";
import * as tmdb from "../api/tmdb";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));

const LB =
  "Date,Name,Year,Letterboxd URI,Rating\n" +
  "2024-02-03,Parasite,2019,https://boxd.it/a,4.5\n" +
  "2024-02-04,Alien,1979,https://boxd.it/b,4\n" +
  "2024-02-05,Nowhere Film,2001,https://boxd.it/c,3\n";

const file = (name, text) => {
  const f = new File([text], name, { type: "text/csv" });
  f.text = () => Promise.resolve(text);
  return f;
};

test("reads a Letterboxd export, matches it and adds only new titles", async () => {
  const importEntries = jest.fn(() => Promise.resolve());
  useShelf.mockReturnValue({
    entries: new Map([["movie_2", { mediaType: "movie", tmdbId: 2 }]]),
    importEntries,
    guest: false,
  });
  jest.spyOn(tmdb, "searchMovie").mockImplementation(async (q) => {
    if (q === "Parasite") return [{ mediaType: "movie", id: 1, title: "Parasite", year: "2019", posterPath: null }];
    if (q === "Alien") return [{ mediaType: "movie", id: 2, title: "Alien", year: "1979", posterPath: null }];
    return [];
  });

  const { container } = render(<MemoryRouter><Import /></MemoryRouter>);
  fireEvent.change(container.querySelector('input[type="file"]'), {
    target: { files: [file("ratings.csv", LB)] },
  });
  expect(await screen.findByText(/Letterboxd · 3 titles/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Match 3 titles/ }));
  const add = await screen.findByRole("button", { name: /Add 1 title to my shelf/ });
  expect(screen.getByText("Already on your shelf").nextSibling).toHaveTextContent("1");
  expect(screen.getByText(/Show the 1 title we couldn't match/)).toBeInTheDocument();

  fireEvent.click(add);
  await waitFor(() => expect(importEntries).toHaveBeenCalledTimes(1));
  expect(importEntries.mock.calls[0][0]).toEqual([
    expect.objectContaining({ tmdbId: 1, status: "watched", rating: 5 }),
  ]);
  expect(await screen.findByText(/Added 1 title to your shelf/)).toBeInTheDocument();
  jest.restoreAllMocks();
});

test("files that aren't exports are listed as skipped", async () => {
  useShelf.mockReturnValue({ entries: new Map(), importEntries: jest.fn(), guest: true });
  const { container } = render(<MemoryRouter><Import /></MemoryRouter>);
  fireEvent.change(container.querySelector('input[type="file"]'), {
    target: { files: [file("profile.csv", "Username,Email\nz,z\n")] },
  });
  expect(await screen.findByText(/Not a Letterboxd, IMDb, Netflix or Trakt list/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Match titles/ })).toBeDisabled();
});

test("accepts a Trakt .json file and names the source", async () => {
  useShelf.mockReturnValue({ entries: new Map(), importEntries: jest.fn(), guest: true });
  const { container } = render(<MemoryRouter><Import /></MemoryRouter>);
  const input = container.querySelector('input[type="file"]');
  expect(input.getAttribute("accept")).toMatch(/\.json/);
  const body = JSON.stringify([{ movie: { title: "Alien", year: 1979, ids: { tmdb: 348 } } }]);
  fireEvent.change(input, { target: { files: [file("watchlist-movies.json", body)] } });
  expect(await screen.findByText(/Trakt · 1 title/)).toBeInTheDocument();
});
