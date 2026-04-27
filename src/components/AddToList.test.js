import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AddToList from "./AddToList";
import { useShelf } from "../shelf/ShelfContext";
import { useGuard } from "../shelf/useGuard";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../shelf/useGuard", () => ({ useGuard: jest.fn() }));

const title = { mediaType: "movie", id: 5, title: "Alien", posterPath: "/a.jpg", year: "1979" };

test("ticks a list to add the title and creates a new list with it", () => {
  const toggleInList = jest.fn(() => Promise.resolve());
  const createList = jest.fn(() => Promise.resolve("L2"));
  useGuard.mockReturnValue({ guard: (fn) => fn() });
  useShelf.mockReturnValue({
    lists: [
      { id: "L1", name: "Horror", items: [] },
      { id: "L3", name: "Classics", items: [{ mediaType: "movie", tmdbId: 5 }] },
    ],
    toggleInList,
    createList,
  });
  render(<MemoryRouter><AddToList title={title} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /In 1 list/ }));
  expect(screen.getByLabelText(/Classics/)).toBeChecked();
  fireEvent.click(screen.getByLabelText(/Horror/));
  expect(toggleInList).toHaveBeenCalledWith("L1", title);
  fireEvent.change(screen.getByLabelText("New list name"), { target: { value: "Halloween" } });
  fireEvent.click(screen.getByRole("button", { name: "Create list" }));
  expect(createList).toHaveBeenCalledWith("Halloween", [
    { mediaType: "movie", tmdbId: 5, title: "Alien", posterPath: "/a.jpg", year: "1979" },
  ]);
});
