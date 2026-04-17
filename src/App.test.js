import { act, render, screen } from "@testing-library/react";
import App from "./App";

jest.mock("./firebase", () => ({
  auth: null,
  db: null,
  googleProvider: null,
  firebaseConfigured: false,
}));
jest.mock("firebase/auth", () => ({}));
jest.mock("firebase/firestore", () => ({}));

beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ results: [] }),
  });
});

test("renders nav with hash links and TMDB credit", async () => {
  await act(async () => {
    render(<App />);
  });
  expect(screen.getByText("Movies").closest("a")).toHaveAttribute(
    "href",
    "#/movie"
  );
  expect(
    screen.getByText(
      /This product uses the TMDB API but is not endorsed or certified by TMDB/i
    )
  ).toBeInTheDocument();
});
