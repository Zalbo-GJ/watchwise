import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import PickForMe from "./PickForMe";
import { buildPool, takePicks } from "../recommend/pipeline";
import { getDetails, getProviderList, searchMulti } from "../api/tmdb";

jest.mock("../recommend/pipeline", () => ({
  buildPool: jest.fn(),
  takePicks: jest.fn(),
}));
jest.mock("../api/tmdb", () => ({
  ...jest.requireActual("../api/tmdb"),
  searchMulti: jest.fn(),
  getDetails: jest.fn(),
  getProviderList: jest.fn(),
}));

const matrix = { title: "The Matrix", poster_path: "/m.jpg", release_date: "1999-03-31" };
const rawFor = (id) => ({ id, ...matrix });

const matrixTitle = {
  mediaType: "movie", id: 603, title: "The Matrix", year: "1999",
  posterPath: null, backdropPath: null, voteAverage: 8, voteCount: 9000,
  genreIds: [28], overview: "",
};

const mkPick = (id, name) => ({
  mediaType: "movie", id, title: name, year: "2000", posterPath: null,
  backdropPath: null, voteAverage: 7.5, voteCount: 1000, genreIds: [28],
  overview: "", score: 10, reason: { kind: "seed", seed: matrixTitle },
  providers: [], trailerKey: null, runtime: 100,
});

const renderAt = (url) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <PickForMe />
    </MemoryRouter>
  );

beforeEach(() => {
  searchMulti.mockResolvedValue([]);
  getProviderList.mockResolvedValue([]);
  getDetails.mockImplementation(async (type, id) => rawFor(id));
  buildPool.mockResolvedValue([{ id: 1 }]);
  takePicks.mockResolvedValue({
    picks: [mkPick(11, "Alpha"), mkPick(12, "Beta")],
    used: new Set(["movie_11", "movie_12"]),
  });
});

test("shared URL runs the search on load", async () => {
  renderAt("/recommend?seeds=movie:603&mood=edge");
  expect(
    (await screen.findAllByText("Because you liked The Matrix")).length
  ).toBeGreaterThan(0);
  expect(buildPool).toHaveBeenCalledTimes(1);
  expect(buildPool.mock.calls[0][0].moodIds).toEqual(["edge"]);
});

test("Not this removes the card and fetches one replacement", async () => {
  renderAt("/recommend?seeds=movie:603&mood=edge");
  await screen.findByText("Alpha");
  takePicks.mockResolvedValueOnce({
    picks: [mkPick(13, "Gamma")],
    used: new Set(["movie_13"]),
  });
  const card = screen.getByText("Alpha").closest("article");
  userEvent.click(within(card).getByRole("button", { name: /not this/i }));
  expect(await screen.findByText("Gamma")).toBeInTheDocument();
  expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
  const last = takePicks.mock.calls[takePicks.mock.calls.length - 1][1];
  expect(last.count).toBe(1);
  expect(last.skip.has("movie_11")).toBe(true);
  expect(last.skip.has("movie_12")).toBe(true);
});

test("shows loosen-filters hint when no picks", async () => {
  takePicks.mockResolvedValue({ picks: [], used: new Set() });
  renderAt("/recommend?seeds=movie:603&mood=edge");
  expect(
    await screen.findByText(/No picks left — try loosening the time or services filter/)
  ).toBeInTheDocument();
});

test("cannot add a 6th seed or 3rd mood", async () => {
  const seeds = [603, 604, 605, 606, 607].map((i) => `movie:${i}`).join(",");
  renderAt(`/recommend?seeds=${seeds}&mood=edge,laugh`);
  await waitFor(() => expect(screen.getAllByTestId("seed-chip")).toHaveLength(5));
  expect(screen.getByRole("searchbox")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cry" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Laugh" })).not.toBeDisabled();
});

test("shows retry message when the pool fails", async () => {
  buildPool.mockRejectedValueOnce(new Error("x"));
  renderAt("/recommend?seeds=movie:603&mood=edge");
  expect(
    await screen.findByText("Couldn't reach the movie database — try again")
  ).toBeInTheDocument();
  userEvent.click(screen.getByRole("button", { name: /retry/i }));
  expect(await screen.findByText("Alpha")).toBeInTheDocument();
});

const clickNotThis = (name) => {
  const card = screen.getByText(name).closest("article");
  userEvent.click(within(card).getByRole("button", { name: /not this/i }));
};
const shownTitles = () =>
  [...document.querySelectorAll("article h3")].map((h) => h.firstChild.textContent.trim());

// takePicks stand-in that hands out unseen titles from a list, honouring skip
const handOut = (names, calls = []) =>
  (pool, opts) => {
    calls.push({ count: opts.count, skip: new Set(opts.skip) });
    const picks = [];
    const used = new Set();
    for (const [id, name] of names) {
      if (picks.length >= opts.count) break;
      if (opts.skip.has(`movie_${id}`)) continue;
      used.add(`movie_${id}`);
      picks.push(mkPick(id, name));
    }
    return Promise.resolve({ picks, used });
  };

test("two rapid rejects never return the same title", async () => {
  renderAt("/recommend?seeds=movie:603&mood=edge");
  await screen.findByText("Alpha");
  takePicks.mockImplementation(handOut([[13, "Gamma"], [14, "Delta"], [15, "Eps"]]));
  clickNotThis("Alpha");
  clickNotThis("Beta");
  await screen.findByText("Gamma");
  await screen.findByText("Delta");
  expect(shownTitles().sort()).toEqual(["Delta", "Gamma"]);
});

test("shuffle after a pending reject shows exactly the shuffled set", async () => {
  renderAt("/recommend?seeds=movie:603&mood=edge");
  await screen.findByText("Alpha");
  let resolveReplacement;
  takePicks.mockReturnValueOnce(
    new Promise((r) => {
      resolveReplacement = r;
    })
  );
  clickNotThis("Alpha");
  await waitFor(() => expect(takePicks).toHaveBeenCalledTimes(2));
  takePicks.mockResolvedValueOnce({
    picks: [mkPick(21, "S1"), mkPick(22, "S2")],
    used: new Set(["movie_21", "movie_22"]),
  });
  userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  resolveReplacement({ picks: [mkPick(13, "Gamma")], used: new Set(["movie_13"]) });
  await screen.findByText("S1");
  await waitFor(() => expect(shownTitles().sort()).toEqual(["S1", "S2"]));
});

test("shuffle passes every key used so far as skip", async () => {
  renderAt("/recommend?seeds=movie:603&mood=edge");
  await screen.findByText("Alpha");
  const calls = [];
  takePicks.mockImplementation(handOut([[31, "New"]], calls));
  userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  await screen.findByText("New");
  expect(calls[0].count).toBe(10);
  expect([...calls[0].skip].sort()).toEqual(["movie_11", "movie_12"]);
});

test("three same-genre rejections rebuild the pool with the genre blocked and reset skip", async () => {
  takePicks.mockResolvedValueOnce({
    picks: [mkPick(11, "Alpha"), mkPick(12, "Beta"), mkPick(13, "Gamma")],
    used: new Set(["movie_11", "movie_12", "movie_13"]),
  });
  renderAt("/recommend?seeds=movie:603&mood=edge");
  await screen.findByText("Alpha");
  const calls = [];
  takePicks.mockImplementation(
    handOut([[14, "Delta"], [15, "Eps"], [16, "Zeta"]], calls)
  );
  clickNotThis("Alpha");
  await screen.findByText("Delta");
  clickNotThis("Beta");
  await screen.findByText("Eps");
  expect(buildPool).toHaveBeenCalledTimes(1);
  clickNotThis("Gamma");
  await screen.findByText("Zeta");
  expect(buildPool).toHaveBeenCalledTimes(2);
  expect(buildPool.mock.calls[1][0].extraBlockedGenres).toContain(28);
  expect([...calls[2].skip].sort()).toEqual(
    ["movie_11", "movie_12", "movie_13", "movie_14", "movie_15"]
  );
});
