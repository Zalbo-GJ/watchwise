import { act, render, screen } from "@testing-library/react";
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { AuthProvider, useAuth } from "./AuthContext";

jest.mock("../firebase", () => ({
  auth: {},
  db: {},
  googleProvider: {},
  firebaseConfigured: true,
}));
jest.mock("firebase/auth", () => ({
  getRedirectResult: jest.fn(),
  onAuthStateChanged: jest.fn(),
  signInWithPopup: jest.fn(),
  signInWithRedirect: jest.fn(),
  signOut: jest.fn(),
}));

let ctx;
function Probe() {
  ctx = useAuth();
  return (
    <div>{ctx.loading ? "loading" : ctx.user ? ctx.user.uid : "anon"}</div>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  getRedirectResult.mockResolvedValue(null);
  onAuthStateChanged.mockReturnValue(() => {});
});

test("exposes user after auth state change", async () => {
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(screen.getByText("loading")).toBeInTheDocument();
  const cb = onAuthStateChanged.mock.calls[0][1];
  await act(async () => {
    cb({ uid: "u1", displayName: "Ann", photoURL: null, email: "x@y.z" });
  });
  expect(screen.getByText("u1")).toBeInTheDocument();
  expect(ctx.user).toEqual({ uid: "u1", displayName: "Ann", photoURL: null });
});

test("falls back to redirect when popup is blocked", async () => {
  signInWithPopup.mockRejectedValue({ code: "auth/popup-blocked" });
  signInWithRedirect.mockResolvedValue();
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await act(async () => {
    await ctx.signIn();
  });
  expect(signInWithRedirect).toHaveBeenCalledTimes(1);
});

test("rethrows other sign-in errors", async () => {
  const err = { code: "auth/popup-closed-by-user" };
  signInWithPopup.mockRejectedValue(err);
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await expect(ctx.signIn()).rejects.toBe(err);
  expect(signInWithRedirect).not.toHaveBeenCalled();
});
