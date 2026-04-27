import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ListPage from "./ListPage";
import { useShelf } from "../shelf/ShelfContext";
import { getList } from "../social/socialStore";
import { useAuth } from "../auth/AuthContext";

jest.mock("../firebase", () => ({ firebaseConfigured: true }));
jest.mock("../shelf/ShelfContext", () => ({ useShelf: jest.fn() }));
jest.mock("../shelf/useGuard", () => ({ useGuard: () => ({ guard: (fn) => fn(), askSignIn: jest.fn() }) }));
jest.mock("../social/socialStore", () => ({ getList: jest.fn() }));
jest.mock("../auth/AuthContext", () => ({ useAuth: jest.fn(() => ({ user: null })) }));

const at = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/list/:id" element={<ListPage />} /></Routes>
    </MemoryRouter>,
  );

beforeEach(() => useAuth.mockReturnValue({ user: null }));

const items = [{ mediaType: "movie", tmdbId: 1, title: "Alien", posterPath: null, year: "1979" }];

test("the owner can remove a title", () => {
  const updateList = jest.fn(() => Promise.resolve());
  useShelf.mockReturnValue({
    lists: [{ id: "L1", name: "Horror", description: "", public: false, items }],
    ready: true,
    guest: false,
    updateList,
    deleteList: jest.fn(),
  });
  at("/list/L1");
  expect(screen.getByDisplayValue("Horror")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove Alien" }));
  expect(updateList).toHaveBeenCalledWith("L1", { items: [] });
});

test("someone else's public list is read-only", async () => {
  useShelf.mockReturnValue({ lists: [], ready: true, guest: true, updateList: jest.fn() });
  getList.mockResolvedValue({ id: "X", ownerUid: "u1", ownerName: "Sam", name: "Sam's picks", description: "", public: true, items });
  at("/list/X");
  expect(await screen.findByRole("heading", { name: "Sam's picks" })).toBeInTheDocument();
  expect(screen.getByText("Sam")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
});

test("a private or missing list says so", async () => {
  useShelf.mockReturnValue({ lists: [], ready: true, guest: true, updateList: jest.fn() });
  getList.mockResolvedValue(null);
  at("/list/nope");
  expect(await screen.findByText("List not found")).toBeInTheDocument();
});

test("your own list opens in edit mode before the live lists arrive", async () => {
  useAuth.mockReturnValue({ user: { uid: "me" } });
  useShelf.mockReturnValue({ lists: [], ready: true, guest: false, updateList: jest.fn(), deleteList: jest.fn() });
  getList.mockResolvedValue({ id: "N", ownerUid: "me", ownerName: "Z", name: "Fresh", description: "", public: false, items: [] });
  at("/list/N");
  expect(await screen.findByDisplayValue("Fresh")).toBeInTheDocument();
});
