import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TrackerControls, { EpisodePicker } from "./TrackerControls";
import { useShelf } from "./ShelfContext";
import { useAuth } from "../auth/AuthContext";

jest.mock("./ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../auth/AuthContext", () => ({ useAuth: jest.fn() }));

const title = { mediaType: "tv", id: 7, title: "Show", posterPath: null };
const details = { id: 7, seasons: [] };
let shelf;
let signIn;

beforeEach(() => {
  signIn = jest.fn().mockResolvedValue();
  shelf = {
    entries: new Map(),
    setStatus: jest.fn().mockResolvedValue(),
    rate: jest.fn().mockResolvedValue(),
    setWatchedAt: jest.fn().mockResolvedValue(),
    advanceEpisode: jest.fn().mockResolvedValue(),
    setEpisode: jest.fn().mockResolvedValue(),
  };
  useShelf.mockReturnValue(shelf);
  useAuth.mockReturnValue({ user: { uid: "u" }, signIn });
});

test("signed-out tracker click saves to the guest shelf", async () => {
  useAuth.mockReturnValue({ user: null, signIn });
  render(<TrackerControls title={title} details={details} />);
  await userEvent.click(screen.getByRole("button", { name: "Watched" }));
  expect(shelf.setStatus).toHaveBeenCalledWith(title, "watched");
  expect(signIn).not.toHaveBeenCalled();
});

test("a signin-required rejection opens sign-in; unset Firebase shows a note", async () => {
  shelf.setStatus.mockRejectedValue(new Error("signin-required"));
  signIn.mockRejectedValue(new Error("firebase-not-configured"));
  useAuth.mockReturnValue({ user: null, signIn });
  render(<TrackerControls title={title} details={details} />);
  await userEvent.click(screen.getByRole("button", { name: "Want" }));
  expect(await screen.findByText("Sign-in isn't set up yet")).toBeInTheDocument();
  expect(signIn).toHaveBeenCalledTimes(1);
});

test("Next episode calls advanceEpisode with details", async () => {
  shelf.entries = new Map([
    ["tv_7", { status: "watching", progress: { season: 2, episode: 5 }, rating: null, watchedAt: null }],
  ]);
  render(<TrackerControls title={title} details={details} />);
  expect(screen.getByText("S2 · E5")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Next episode" }));
  expect(shelf.advanceEpisode).toHaveBeenCalledWith(title, details);
});

test("watched shows date input and saves local-midnight date", async () => {
  shelf.entries = new Map([
    ["tv_7", { status: "watched", rating: 4, watchedAt: new Date(2024, 0, 5), progress: null }],
  ]);
  const { container } = render(<TrackerControls title={title} details={details} />);
  const input = container.querySelector('input[type="date"]');
  expect(input.value).toBe("2024-01-05");
  await userEvent.clear(input);
  await userEvent.type(input, "2024-02-10");
  expect(shelf.setWatchedAt).toHaveBeenLastCalledWith(title, new Date(2024, 1, 10));
});

test("clicking a star rates the title", async () => {
  render(<TrackerControls title={title} details={details} />);
  await userEvent.click(screen.getByRole("button", { name: "4 stars" }));
  expect(shelf.rate).toHaveBeenCalledWith(title, 4);
});

const show = {
  id: 7,
  status: "Returning Series",
  seasons: [
    { season_number: 1, episode_count: 8 },
    { season_number: 2, episode_count: 10 },
  ],
  last_episode_to_air: { season_number: 2, episode_number: 4 },
};

test("picking a season then an episode saves where you're up to", async () => {
  render(<TrackerControls title={title} details={show} />);
  await userEvent.selectOptions(screen.getByLabelText("Season"), "2");
  const ep = screen.getByLabelText("Episode");
  expect(screen.getAllByRole("option", { name: /^Episode \d/ })).toHaveLength(4);
  await userEvent.selectOptions(ep, "3");
  expect(shelf.setEpisode).toHaveBeenCalledWith(title, show, { season: 2, episode: 3 });
});

test("the picker shows the saved season and episode", () => {
  shelf.entries = new Map([["tv_7", { status: "watching", progress: { season: 1, episode: 5 } }]]);
  render(<TrackerControls title={title} details={show} />);
  expect(screen.getByLabelText("Season")).toHaveValue("1");
  expect(screen.getByLabelText("Episode")).toHaveValue("5");
});

test("two episode pickers use distinct control ids", () => {
  const d = { status: "Returning Series", seasons: [{ season_number: 1, episode_count: 3 }], last_episode_to_air: { season_number: 1, episode_number: 3 } };
  render(
    <>
      <EpisodePicker progress={null} details={d} onPick={() => {}} />
      <EpisodePicker progress={null} details={d} onPick={() => {}} />
    </>,
  );
  const seasons = screen.getAllByLabelText("Season");
  expect(seasons).toHaveLength(2);
  expect(seasons[0]).not.toBe(seasons[1]);
});

test("shows rewatch count and last date", () => {
  shelf.entries = new Map([
    ["tv_7", { status: "watched", progress: null, rating: null, watchedAt: new Date(2026, 0, 1), rewatches: [new Date(2026, 10, 20, 12).toISOString()] }],
  ]);
  render(<TrackerControls title={title} details={details} />);
  expect(screen.getByText(/Watched 2×/)).toBeInTheDocument();
  expect(screen.getByText(/last on/)).toHaveTextContent(new Date(2026, 10, 20, 12).toLocaleDateString());
});
