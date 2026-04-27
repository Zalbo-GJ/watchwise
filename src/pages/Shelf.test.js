import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import Shelf from "./Shelf";
import { useShelf } from "../shelf/ShelfContext";
import { useAuth } from "../auth/AuthContext";
import { getDetails } from "../api/tmdb";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../auth/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../api/tmdb", () => ({
  ...jest.requireActual("../api/tmdb"),
  getDetails: jest.fn(),
}));

const entry = (id, over = {}) => ({
  mediaType: "tv", tmdbId: id, title: `Show ${id}`, posterPath: null,
  status: "watching", rating: null, watchedAt: null, progress: null,
  updatedAt: new Date(2024, 0, id), ...over,
});

const base = {
  dismissed: new Set(), profile: null, ready: true,
  advanceEpisode: jest.fn(), setStatus: jest.fn(), dismissTitle: jest.fn(),
  updateProfile: jest.fn(),
};

const renderShelf = () =>
  render(
    <MemoryRouter>
      <Shelf />
    </MemoryRouter>,
  );

beforeEach(() => {
  useAuth.mockReturnValue({ user: { uid: "u" }, loading: false, signIn: jest.fn() });
});

test("Shelf shows New season badge", async () => {
  useShelf.mockReturnValue({
    ...base,
    entries: new Map([["tv_1", entry(1, { progress: { season: 2, episode: 4 } })]]),
  });
  getDetails.mockResolvedValue({
    id: 1, seasons: [], last_episode_to_air: { season_number: 3, episode_number: 1 },
  });
  renderShelf();
  expect(await screen.findByText("New season")).toBeInTheDocument();
});
