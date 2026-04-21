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
