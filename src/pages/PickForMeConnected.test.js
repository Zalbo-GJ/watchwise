import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import PickForMeConnected from "./PickForMeConnected";
import { useShelf } from "../shelf/ShelfContext";
import { useAuth } from "../auth/AuthContext";
import { buildPool, takePicks } from "../recommend/pipeline";
import { getDetails, getProviderList } from "../api/tmdb";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../auth/AuthContext", () => ({ useAuth: jest.fn() }));
jest.mock("../recommend/pipeline", () => ({ buildPool: jest.fn(), takePicks: jest.fn() }));
jest.mock("../api/tmdb", () => ({
  ...jest.requireActual("../api/tmdb"),
  searchMulti: jest.fn().mockResolvedValue([]),
  getDetails: jest.fn(),
  getProviderList: jest.fn(),
}));

const URL = "/recommend?seeds=movie:603&mood=edge";
const pick = {
  mediaType: "movie", id: 11, title: "Alpha", year: "2000", posterPath: null,
  backdropPath: null, voteAverage: 7.5, voteCount: 1000, genreIds: [28],
  overview: "", score: 10, providers: [], trailerKey: null, runtime: 100,
  reason: { kind: "mood" },
};
const watched = {
  mediaType: "movie", tmdbId: 1, title: "W", posterPath: null, status: "watched",
  rating: null, watchedAt: new Date(2024, 0, 1), progress: null, updatedAt: new Date(),
};

let shelf;
let signIn;
const mkShelf = (over = {}) => ({
  entries: new Map([["movie_1", watched]]),
  dismissed: new Set(["movie_9"]),
  profile: { region: "DE", providers: [8] },
  ready: true,
  setStatus: jest.fn().mockResolvedValue(),
  dismissTitle: jest.fn().mockResolvedValue(),
  updateProfile: jest.fn().mockResolvedValue(),
  ...over,
});
const renderIt = () =>
  render(
    <MemoryRouter initialEntries={[URL]}>
      <PickForMeConnected />
    </MemoryRouter>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  signIn = jest.fn().mockResolvedValue();
  shelf = mkShelf();
  useShelf.mockImplementation(() => shelf);
  useAuth.mockReturnValue({ user: { uid: "u" }, loading: false, signIn });
  getDetails.mockResolvedValue({ id: 603, title: "The Matrix", release_date: "1999-03-31" });
  getProviderList.mockResolvedValue([{ id: 8, name: "Netflix", logoPath: null, priority: 1 }]);
  buildPool.mockResolvedValue([{ id: 1 }]);
  takePicks.mockResolvedValue({ picks: [pick], used: new Set(["movie_11"]) });
});

test("waits for the shelf, then searches once with exclude and profile providers", async () => {
  shelf = mkShelf({ ready: false, entries: new Map(), dismissed: new Set(), profile: null });
  const { rerender } = renderIt();
  expect(buildPool).not.toHaveBeenCalled();
  shelf = mkShelf();
  rerender(
    <MemoryRouter initialEntries={[URL]}>
      <PickForMeConnected />
    </MemoryRouter>,
  );
  await screen.findByText("Alpha", { exact: false });
  expect(buildPool).toHaveBeenCalledTimes(1);
  expect([...buildPool.mock.calls[0][0].exclude].sort()).toEqual(["movie_1", "movie_9"]);
  expect(takePicks.mock.calls[0][1].providers).toEqual([8]);
  expect(takePicks.mock.calls[0][1].region).toBe("DE");
});

test("＋ Shelf sets status want", async () => {
  renderIt();
  await userEvent.click(await screen.findByRole("button", { name: "＋ Shelf" }));
  expect(shelf.setStatus).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), "want");
});

test("signed out, ＋ Shelf saves to the guest shelf", async () => {
  useAuth.mockReturnValue({ user: null, loading: false, signIn });
  shelf = mkShelf({ entries: new Map(), dismissed: new Set(), profile: null });
  renderIt();
  await userEvent.click(await screen.findByRole("button", { name: "＋ Shelf" }));
  expect(shelf.setStatus).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }), "want");
  expect(signIn).not.toHaveBeenCalled();
});

test("Not this dismisses when signed in", async () => {
  renderIt();
  await userEvent.click(await screen.findByRole("button", { name: /Not this/ }));
  expect(shelf.dismissTitle).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }));
});

test("changing a provider updates the profile", async () => {
  renderIt();
  await screen.findByText("Alpha", { exact: false });
  await userEvent.click(await screen.findByRole("button", { name: "Netflix" }));
  await waitFor(() => expect(shelf.updateProfile).toHaveBeenCalledWith({ providers: [] }));
});

test("toggling a provider from a shared link does not overwrite the profile", async () => {
  render(
    <MemoryRouter initialEntries={[`${URL}&providers=8`]}>
      <PickForMeConnected />
    </MemoryRouter>,
  );
  await screen.findByText("Alpha", { exact: false });
  await userEvent.click(await screen.findByRole("button", { name: "Netflix" }));
  expect(screen.getByRole("button", { name: "Netflix" })).toHaveAttribute("aria-pressed", "false");
  expect(shelf.updateProfile).not.toHaveBeenCalled();
});
