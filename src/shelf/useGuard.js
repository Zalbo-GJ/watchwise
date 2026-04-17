import { useCallback, useState } from "react";
import { useAuth } from "../auth/AuthContext";

export const SIGNIN_NOTE = "Sign-in isn't set up yet";

// Runs a shelf mutation. Signed-out users write to the guest shelf in this
// browser; a signin-required rejection opens sign-in. Nothing here rejects.
export function useGuard() {
  const { signIn } = useAuth();
  const [note, setNote] = useState("");

  const askSignIn = useCallback(async () => {
    try {
      await signIn();
    } catch (e) {
      if (e && e.message === "firebase-not-configured") setNote(SIGNIN_NOTE);
      else console.warn("Sign-in failed", e);
    }
  }, [signIn]);

  const guard = useCallback(
    async (fn) => {
      try {
        await fn();
      } catch (e) {
        if (e && e.message === "signin-required") return askSignIn();
        console.warn("Shelf update failed", e);
      }
      return undefined;
    },
    [askSignIn],
  );

  return { guard, note, askSignIn };
}
