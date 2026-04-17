import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { saveEntry, validateEntry, toDoc, fromDoc } from "./shelfStore";

jest.mock("../firebase", () => ({
  db: { fake: true },
  firebaseConfigured: true,
}));
jest.mock("firebase/firestore", () => ({
  doc: jest.fn(),
  collection: jest.fn(),
  onSnapshot: jest.fn(),
  setDoc: jest.fn(),
  getDoc: jest.fn(),
  deleteDoc: jest.fn(),
  serverTimestamp: jest.fn(),
  Timestamp: { fromDate: jest.fn() },
}));

// CRA resets mocks between tests, so implementations are set here.
beforeEach(() => {
  doc.mockImplementation((...args) => ({ path: args.slice(1).join("/") }));
  setDoc.mockResolvedValue(undefined);
  serverTimestamp.mockReturnValue("SERVER_TS");
});

const base = {
  mediaType: "movie",
  tmdbId: 5,
  title: "T",
  posterPath: null,
  status: "want",
  rating: null,
  watchedAt: null,
  progress: null,
};

test("validateEntry rejects rating 6 and status 'seen'", () => {
  expect(() => validateEntry({ ...base, rating: 6 })).toThrow();
  expect(() => validateEntry({ ...base, status: "seen" })).toThrow();
  expect(() => validateEntry({ ...base, mediaType: "book" })).toThrow();
  expect(validateEntry({ ...base, rating: 4 }).rating).toBe(4);
});

test("saveEntry writes to users/{uid}/titles/{mediaType}_{id}", async () => {
  await saveEntry("u1", base);
  expect(doc).toHaveBeenCalledWith(
    { fake: true },
    "users",
    "u1",
    "titles",
    "movie_5",
  );
  expect(setDoc).toHaveBeenCalledWith(
    { path: "users/u1/titles/movie_5" },
    expect.objectContaining({
      mediaType: "movie",
      tmdbId: 5,
      updatedAt: "SERVER_TS",
    }),
    { merge: true },
  );
});

test("validateEntry rejects a bad rewatches field", () => {
  expect(() => validateEntry({ ...base, rewatches: "x" })).toThrow("Invalid rewatches");
  expect(() => validateEntry({ ...base, rewatches: [1] })).toThrow("Invalid rewatches");
  expect(validateEntry({ ...base, rewatches: ["2026-11-20T20:00:00.000Z"] }).rewatches).toHaveLength(1);
});

test("shelfStore round-trips rewatches", () => {
  const rw = ["2026-11-20T20:00:00.000Z"];
  expect(toDoc({ ...base, rewatches: rw }).rewatches).toEqual(rw);
  expect(fromDoc({ ...base }).rewatches).toEqual([]);
  expect(fromDoc({ ...base, rewatches: rw }).rewatches).toEqual(rw);
});
