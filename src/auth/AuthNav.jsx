import { useState } from "react";
import { Link } from "react-router-dom";
import { firebaseConfigured } from "../firebase";
import { useAuth } from "./AuthContext";

function AuthNav({ onNavigate }) {
  const { user, loading, signIn, signOut } = useAuth();
  const [open, setOpen] = useState(false);

  if (!firebaseConfigured || loading) return null;

  if (!user) {
    return (
      <div className="auth-nav">
        <button
          type="button"
          className="auth-btn"
          onClick={() =>
            signIn().catch((e) => console.warn("Sign-in failed", e))
          }
        >
          Sign in
        </button>
      </div>
    );
  }

  const name = user.displayName || "Account";
  const close = () => {
    setOpen(false);
    if (onNavigate) onNavigate();
  };

  return (
    <div className="auth-nav">
      <button
        type="button"
        className="auth-avatar"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {user.photoURL ? (
          <img src={user.photoURL} alt={user.displayName || ""} />
        ) : (
          name.charAt(0).toUpperCase()
        )}
      </button>
      {open && (
        <div className="auth-menu" role="menu">
          <Link to="/settings" role="menuitem" onClick={close}>
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              signOut().catch((e) => console.warn("Sign-out failed", e));
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default AuthNav;
