import { useEffect, useState } from "react";
import { api, type PublicBranding } from "./lib/api";
import { getSession, logout, onSessionExpired, type AuthUser } from "./lib/auth";
import { Login } from "./pages/Login";
import { WorkspaceShell } from "./pages/WorkspaceShell";
import { forgetRemembered } from "./pages/workspace/modules/components";

const fallbackBranding: PublicBranding = { name: "CEMS", logo_url: null };

export function App() {
  const [session, setSession] = useState<AuthUser | null>(null);
  const [branding, setBranding] = useState<PublicBranding>(fallbackBranding);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const loadBranding = () => void api.getPublicBranding().then(setBranding).catch(() => undefined);
    loadBranding();
    window.addEventListener("branding-updated", loadBranding);
    void getSession()
      .catch(() => null)
      .then((user) => {
        setSession(user);
        setReady(true);
      });
    const unsubscribe = onSessionExpired(() => setSession(null));
    return () => {
      window.removeEventListener("branding-updated", loadBranding);
      unsubscribe();
    };
  }, []);

  if (!ready) return <div className="flex min-h-screen flex-col items-center justify-center gap-3.5 bg-slate-100">
    <div className="size-8 animate-spin rounded-full border-[3px] border-slate-300 border-t-[#173b63]" />
    <span className="text-[13px] text-slate-500">Loading CEMS…</span>
  </div>;
  if (!session) return <Login branding={branding} onLogin={setSession} />;

  const signOut = () => {
    forgetRemembered();
    window.history.replaceState(null, "", "/");
    void logout().finally(() => setSession(null));
  };
  return <WorkspaceShell branding={branding} session={session} onSignOut={signOut} />;
}
