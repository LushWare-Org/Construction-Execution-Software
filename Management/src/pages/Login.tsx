import { useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { PublicBranding } from "../lib/api";
import { login } from "../lib/auth";

export function Login({ branding, onLogin }: { branding: PublicBranding; onLogin: (user: import("../lib/auth").AuthUser) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const user = await login(email, password);
      onLogin(user);
    } catch (loginError) {
      setError(loginError instanceof Error && loginError.message ? loginError.message : "Unable to sign in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-100 px-4 py-8">
      <form className="grid w-full max-w-sm gap-4 rounded-lg border border-slate-200 bg-white p-8 shadow-xl shadow-slate-900/5" onSubmit={handleSubmit}>
        <div className="mb-1 flex items-center gap-3"><span className="grid size-11 place-items-center overflow-hidden rounded-md bg-[#173b63] text-white">{branding.logo_url ? <img src={branding.logo_url} alt="" className="size-full object-contain" /> : <span className="text-lg font-extrabold">{branding.name.slice(0, 1).toUpperCase()}</span>}</span><div><h1 className="font-display text-2xl font-extrabold text-[#173b63]">{branding.name}</h1><p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Construction Execution</p></div></div>
        <p className="text-sm text-slate-600">Sign in to your construction operations workspace.</p>

        <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
          Email address
          <input className="rounded border border-slate-300 px-3 py-2.5 text-sm font-normal text-slate-900" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus />
        </label>
        <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
          Password
          <span className="relative">
            <input className="w-full rounded border border-slate-300 px-3 py-2.5 pr-11 text-sm font-normal text-slate-900" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            <button
              className="absolute inset-y-0 right-0 grid w-11 place-items-center text-slate-500 hover:text-[#173b63]"
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </span>
        </label>

        {error && <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <button className="mt-1 rounded bg-[#176fc7] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#125ba4] disabled:cursor-not-allowed disabled:opacity-60" type="submit" disabled={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
