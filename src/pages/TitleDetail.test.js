import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import TitleDetail from "./TitleDetail";
import { getDetails } from "../api/tmdb";

jest.mock("../api/tmdb", () => ({
  ...jest.requireActual("../api/tmdb"),
  getDetails: jest.fn(),
}));

const details = {
  id: 603,
  title: "The Matrix",
  overview: "A hacker learns the truth.",
  genres: [{ id: 1, name: "Action" }],
  backdrop_path: "/b.jpg",
  poster_path: "/p.jpg",
  runtime: 136,
  credits: {
    cast: [
      { name: "Keanu", character: "Neo", profile_path: "/k.jpg" },
      { name: "NoPic", character: "X", profile_path: null },
    ],
  },
  similar: {
    results: [
      { id: 604, title: "Reloaded", release_date: "2003-05-15", vote_average: 7, poster_path: null },
    ],
  },
  videos: { results: [{ site: "YouTube", type: "Trailer", official: true, key: "o" }] },
  "watch/providers": {
    results: {
      US: { flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg", display_priority: 1 }] },
    },
  },
};

const renderAt = (region = "US") =>
  render(
    <MemoryRouter initialEntries={["/title/movie/603"]}>
      <Routes>
        <Route path="/title/:mediaType/:id" element={<TitleDetail region={region} />} />
      </Routes>
    </MemoryRouter>
  );

test("TitleDetail renders title, trailer iframe and providers", async () => {
  getDetails.mockResolvedValue(details);
  renderAt();
  expect(await screen.findByRole("heading", { name: "The Matrix" })).toBeInTheDocument();
  expect(getDetails).toHaveBeenCalledWith("movie", "603");
  expect(document.querySelector("iframe").src).toContain("youtube-nocookie.com/embed/o");
  expect(screen.getByAltText("Netflix")).toBeInTheDocument();
  expect(screen.getByText(/Keanu/)).toBeInTheDocument();
  expect(screen.queryByText(/NoPic/)).toBeNull();
  expect(screen.getByText("Reloaded")).toBeInTheDocument();
});

test("TitleDetail shows not-streaming line for empty region", async () => {
  getDetails.mockResolvedValue(details);
  renderAt("FR");
  expect(await screen.findByText("Not streaming in FR")).toBeInTheDocument();
});

test("TitleDetail shows error when fetch fails", async () => {
  getDetails.mockRejectedValue(new Error("boom"));
  renderAt();
  expect(await screen.findByText(/could not load/i)).toBeInTheDocument();
});
