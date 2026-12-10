import { useEffect, useState } from "react";
import { getSession, logout, onSessionExpired, type AuthUser } from "./lib/auth";
import { Login } from "./pages/Login";
import { WorkspaceShell } from "./pages/WorkspaceShell";

export function App() {
  const [session, setSession] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void getSession()
      .catch(() => null)
      .then((user) => {
        setSession(user);
        setReady(true);
      });
    return onSessionExpired(() => setSession(null));
  }, []);

  if (!ready) return null;
  if (!session) return <Login onLogin={setSession} />;

  return <WorkspaceShell session={session} onSignOut={() => { void logout().finally(() => setSession(null)); }} />;
}
