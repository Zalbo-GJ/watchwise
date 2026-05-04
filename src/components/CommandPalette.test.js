import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import CommandPalette from "./CommandPalette";

jest.mock("../api/tmdb", () => ({
  img: () => null,
  searchMulti: jest.fn(() => Promise.resolve([])),
}));

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const setup = () =>
  render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes><Route path="*" element={<Where />} /></Routes>
      <CommandPalette />
    </MemoryRouter>,
  );

test("Ctrl+K opens the palette and Enter goes to the filtered page", () => {
  setup();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const input = screen.getByRole("combobox");
  fireEvent.change(input, { target: { value: "stats" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByTestId("where")).toHaveTextContent("/stats");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("Escape closes the palette", () => {
  setup();
  fireEvent.keyDown(window, { key: "k", metaKey: true });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("single-key shortcuts navigate, but not while typing", () => {
  setup();
  fireEvent.keyDown(window, { key: "s" });
  expect(screen.getByTestId("where")).toHaveTextContent("/shelf");
  const field = document.createElement("input");
  document.body.appendChild(field);
  fireEvent.keyDown(field, { key: "p" });
  expect(screen.getByTestId("where")).toHaveTextContent("/shelf");
  field.remove();
});
