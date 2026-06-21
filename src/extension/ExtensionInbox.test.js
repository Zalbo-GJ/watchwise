import { render, screen, within, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ExtensionInbox from "./ExtensionInbox";
import { addItem, markSeen, readInbox, _reset } from "./inboxStore";
import { confirmMatch, fixEpisode, undoItem } from "./apply";
import { useShelf } from "../shelf/ShelfContext";
import { getDetails, searchMulti } from "../api/tmdb";

jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../shelf/useGuard", () => ({
  useGuard: () => ({ guard: (fn) => fn(), note: "", askSignIn: jest.fn() }),
}));
jest.mock("./apply", () => ({ confirmMatch: jest.fn(), fixEpisode: jest.fn(), undoItem: jest.fn() }));
jest.mock("../api/tmdb", () => ({
  titleKey: (t) => `${t.mediaType}_${t.id}`,
  img: (p, s) => (p ? `https://img/${s}${p}` : null),
  searchMulti: jest.fn(),
  getDetails: jest.fn(),
}));

const show = { mediaType: "tv", id: 7, title: "Severance", posterPath: "/p.jpg" };
const detection = (over = {}) => ({ id: "d", site: "netflix", kind: "episode", show: "Severance", season: 2, episode: 3, ...over });
const saved = (over = {}) => ({
  id: "a", detection: detection(), state: "saved", titleKey: "tv_7", title: show,
  saved: { status: "watching", progress: { season: 2, episode: 3 } }, before: null, at: Date.now() - 5 * 60000, ...over,
});
const entry = { status: "watching", progress: { season: 2, episode: 3 }, rating: null, watchedAt: null };
const shelf = { restoreEntry: jest.fn(), removeTitle: jest.fn() };

beforeEach(() => {
  window.localStorage.clear();
  _reset();
  shelf.entries = new Map([["tv_7", entry]]);
  useShelf.mockReturnValue(shelf);
  undoItem.mockResolvedValue({ ok: true });
  confirmMatch.mockResolvedValue({ result: "saved" });
  fixEpisode.mockResolvedValue({ result: "saved" });
  searchMulti.mockResolvedValue([]);
  getDetails.mockResolvedValue({
    status: "Returning Series",
    seasons: [{ season_number: 1, episode_count: 10 }, { season_number: 2, episode_count: 10 }],
    last_episode_to_air: { season_number: 2, episode_number: 10 },
  });
});

test("renders nothing when never seen and no items", () => {
  const { container } = render(<ExtensionInbox />);
  expect(container).toBeEmptyDOMElement();
});

test("saved item shows title, S·E, time and Undo", async () => {
  addItem(saved());
  render(<ExtensionInbox />);
  expect(screen.getByText("Added by the extension")).toBeInTheDocument();
  expect(screen.getByText("Severance")).toBeInTheDocument();
  expect(screen.getByText("S2 · E3")).toBeInTheDocument();
  expect(screen.getByText("5 min ago")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(undoItem).toHaveBeenCalledWith("a", expect.objectContaining({ restoreEntry: shelf.restoreEntry, removeTitle: shelf.removeTitle }));
});

test("older saved item for the same title has a disabled Undo with a hint", () => {
  addItem(saved({ id: "old", at: Date.now() - 3600000 }));
  addItem(saved({ id: "new", at: Date.now() - 60000 }));
  render(<ExtensionInbox />);
  expect(screen.getByText("Only the latest can be undone")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Undo" })[1]).toBeDisabled();
});

test("changed entry shows the changed hint", () => {
  shelf.entries = new Map([["tv_7", { ...entry, status: "watched" }]]);
  addItem(saved());
  render(<ExtensionInbox />);
  expect(screen.getByText("You've changed this since")).toBeInTheDocument();
});

test("ambiguous item lists candidates and confirms one", async () => {
  const other = { mediaType: "movie", id: 8, title: "Severance Film", posterPath: null };
  addItem({ id: "b", detection: detection(), state: "ambiguous", candidates: [show, other], at: Date.now() });
  render(<ExtensionInbox />);
  expect(screen.getByText("Is this the right show?")).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole("button", { name: "This one" })[1]);
  expect(confirmMatch).toHaveBeenCalledWith("b", other, expect.objectContaining({ restoreEntry: shelf.restoreEntry }));
});

test("Fix episode shows the picker and saves the pick", async () => {
  addItem(saved());
  render(<ExtensionInbox />);
  // act around the click so the details promise resolves inside act
  await act(async () => {
    userEvent.click(screen.getByRole("button", { name: "Fix episode" }));
  });
  expect(getDetails).toHaveBeenCalledWith("tv", 7);
  expect(screen.queryByRole("button", { name: "Next episode" })).not.toBeInTheDocument();
  userEvent.selectOptions(screen.getByLabelText("Season"), "1");
  await act(async () => {
    userEvent.selectOptions(screen.getByLabelText("Episode"), "9");
  });
  expect(fixEpisode).toHaveBeenCalledWith("a", { season: 1, episode: 9 }, expect.objectContaining({ restoreEntry: shelf.restoreEntry }));
});

test("unmatched item can be searched, picked or dismissed", async () => {
  const found = { mediaType: "tv", id: 5, title: "Found", posterPath: null };
  searchMulti.mockResolvedValue([found]);
  addItem({ id: "u", detection: detection(), state: "unmatched", at: Date.now() });
  render(<ExtensionInbox />);
  expect(screen.getByText("Couldn't find this one")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Find the right title"), "Found{enter}");
  expect(searchMulti).toHaveBeenCalledWith("Found");
  await userEvent.click(await screen.findByRole("button", { name: "This one" }));
  expect(confirmMatch).toHaveBeenCalledWith("u", found, expect.any(Object));
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(readInbox().items.find((i) => i.id === "u").state).toBe("dismissed");
});

test("search only offers titles of the detection's kind", async () => {
  const tv = { mediaType: "tv", id: 5, title: "Found Show", posterPath: null };
  const movie = { mediaType: "movie", id: 6, title: "Found Film", posterPath: null };
  searchMulti.mockResolvedValue([movie, tv]);
  addItem({ id: "u", detection: detection(), state: "unmatched", at: Date.now() });
  addItem({ id: "m", detection: detection({ id: "m", kind: "movie", show: "Film", season: undefined, episode: undefined }), state: "unmatched", at: Date.now() - 1000 });
  render(<ExtensionInbox />);
  const inputs = screen.getAllByLabelText("Find the right title");
  await userEvent.type(inputs[0], "Found{enter}");
  expect(await screen.findByText("Found Show")).toBeInTheDocument();
  expect(screen.queryByText("Found Film")).not.toBeInTheDocument();
  await userEvent.type(inputs[1], "Found{enter}");
  expect(await screen.findByText("Found Film")).toBeInTheDocument();
});

test("undone items show Undone; dismissed items are hidden", () => {
  addItem(saved({ id: "x", state: "undone" }));
  addItem({ id: "y", detection: detection({ show: "Hidden Thing" }), state: "dismissed", at: Date.now() });
  render(<ExtensionInbox />);
  expect(screen.getByText("Undone")).toBeInTheDocument();
  expect(screen.queryByText("Hidden Thing")).not.toBeInTheDocument();
});

test("shows 8 newest with Show all when more", async () => {
  for (let i = 0; i < 10; i++) {
    addItem({ id: `i${i}`, detection: detection({ show: `Item ${i}` }), state: "unmatched", at: Date.now() - i * 1000 });
  }
  render(<ExtensionInbox />);
  expect(screen.getAllByRole("listitem")).toHaveLength(8);
  expect(screen.getByText("Item 0")).toBeInTheDocument();
  expect(screen.queryByText("Item 9")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Show all" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(10);
});

test("seen with no items still shows the panel", () => {
  markSeen();
  render(<ExtensionInbox />);
  expect(screen.getByText("Added by the extension")).toBeInTheDocument();
  expect(within(screen.getByRole("region")).getByText(/nothing/i)).toBeInTheDocument();
});

test("each unmatched row's search label maps to its own input", () => {
  addItem({ id: "u1", detection: detection({ show: "One" }), state: "unmatched", at: Date.now() });
  addItem({ id: "u2", detection: detection({ show: "Two" }), state: "unmatched", at: Date.now() - 1000 });
  render(<ExtensionInbox />);
  const inputs = screen.getAllByLabelText("Find the right title");
  expect(inputs).toHaveLength(2);
  expect(inputs[0]).not.toBe(inputs[1]);
  expect(inputs[0].id).not.toBe(inputs[1].id);
});

test("Fix episode shows an error when details fail to load", async () => {
  getDetails.mockRejectedValue(new Error("boom"));
  addItem(saved());
  render(<ExtensionInbox />);
  await act(async () => {
    userEvent.click(screen.getByRole("button", { name: "Fix episode" }));
  });
  expect(screen.getByText("Couldn't load episodes")).toBeInTheDocument();
  expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
});
