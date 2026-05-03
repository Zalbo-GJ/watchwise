import { render, screen } from "@testing-library/react";
import FiltersBar from "./FiltersBar";
import { getProviderList } from "../../api/tmdb";

jest.mock("../../api/tmdb", () => ({
  ...jest.requireActual("../../api/tmdb"),
  getProviderList: jest.fn(),
}));

const many = Array.from({ length: 15 }, (_, i) => ({
  id: i + 1,
  name: `P${i + 1}`,
  logoPath: null,
  priority: i + 1,
}));

test("a selected provider outside the top 12 still shows as a chip", async () => {
  getProviderList.mockResolvedValue(many);
  render(
    <FiltersBar type="movie" time="any" providers={[14]} region="US" onChange={() => {}} />,
  );
  expect(await screen.findByRole("button", { name: "P1" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "P13" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "P14" })).toHaveAttribute("aria-pressed", "true");
});
