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
