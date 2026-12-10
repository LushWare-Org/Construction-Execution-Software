import { useEffect, useState, type FormEvent } from "react";
import { Settings as SettingsIcon, UsersRound } from "lucide-react";
import { api, type ProjectMembership, type ProjectRole, type ProjectSettings } from "../../lib/api";
import { ModuleFrame, Panel, primaryButtonClass } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

export function Settings({ projectLabel, selectedProjectId }: ModulePageProps) {
  const [settings, setSettings] = useState<ProjectSettings | null>(null);
  const [memberships, setMemberships] = useState<ProjectMembership[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] = useState<ProjectRole>("viewer");

  useEffect(() => {
    let cancelled = false;
    setSettings(null); setMemberships([]); setError(null); setSaved(false);
    if (!selectedProjectId) return;
    setLoading(true);
    Promise.all([api.getProjectSettings(selectedProjectId), api.listProjectMemberships(selectedProjectId)])
      .then(([projectSettings, projectMemberships]) => { if (!cancelled) { setSettings(projectSettings); setMemberships(projectMemberships); } })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedProjectId]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selectedProjectId || !settings) return;
    try {
      const updated = await api.saveProjectSettings(selectedProjectId, {
        name: settings.name,
        timezone: settings.timezone,
        currency: settings.currency,
        notes: settings.notes
      });
      setSettings(updated); setError(null); setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (reason) { setError((reason as Error).message); }
  }

  async function addMember(event: FormEvent) {
    event.preventDefault();
    if (!selectedProjectId) return;
    try {
      const membership = await api.addProjectMembership(selectedProjectId, { email: memberEmail, role: memberRole });
      setMemberships((current) => [...current, membership]); setMemberEmail(""); setMemberRole("viewer"); setError(null);
    } catch (reason) { setError((reason as Error).message); }
  }

  async function changeRole(id: string, role: ProjectRole) {
    if (!selectedProjectId) return;
    try {
      const updated = await api.updateProjectMembership(selectedProjectId, id, role);
      setMemberships((current) => current.map((membership) => membership.id === id ? updated : membership)); setError(null);
    } catch (reason) { setError((reason as Error).message); }
  }

  async function removeMember(id: string) {
    if (!selectedProjectId) return;
    try {
      await api.deleteProjectMembership(selectedProjectId, id);
      setMemberships((current) => current.filter((membership) => membership.id !== id)); setError(null);
    } catch (reason) { setError((reason as Error).message); }
  }

  return <ModuleFrame title="Settings" description="Project configuration and workspace administration." projectLabel={projectLabel}>
    {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    <Panel title="Project settings" icon={SettingsIcon}>
      {loading ? <p className="p-8 text-center text-xs text-slate-500">Loading project settings…</p> : !selectedProjectId ? <p className="p-8 text-center text-xs text-slate-500">Select a project to configure it.</p> : settings && <form onSubmit={save} className="grid max-w-2xl gap-4 p-5">
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Project name<input required value={settings.name} onChange={(event) => setSettings({ ...settings, name: event.target.value })} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label>
        <div className="grid gap-4 sm:grid-cols-2"><label className="grid gap-1 text-xs font-semibold text-slate-700">Timezone<input required value={settings.timezone} onChange={(event) => setSettings({ ...settings, timezone: event.target.value })} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Currency<input required value={settings.currency} onChange={(event) => setSettings({ ...settings, currency: event.target.value.toUpperCase() })} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label></div>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Notes<textarea rows={5} value={settings.notes} onChange={(event) => setSettings({ ...settings, notes: event.target.value })} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label>
        <div className="flex items-center gap-3"><button type="submit" className={primaryButtonClass}>Save settings</button>{saved && <span role="status" className="text-xs font-semibold text-emerald-700">Saved to database</span>}</div>
      </form>}
    </Panel>
    <Panel title="Project members" icon={UsersRound}>
      {!selectedProjectId ? <p className="p-8 text-center text-xs text-slate-500">Select a project to manage members.</p> : <>
        <form onSubmit={addMember} className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-4">
          <label className="grid min-w-56 flex-1 gap-1 text-xs font-semibold text-slate-700">User email<input type="email" required value={memberEmail} onChange={(event) => setMemberEmail(event.target.value)} className="rounded border border-slate-300 px-3 py-2 text-sm font-normal" /></label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">Role<select value={memberRole} onChange={(event) => setMemberRole(event.target.value as ProjectRole)} className="h-10 rounded border border-slate-300 bg-white px-3 text-sm font-normal"><option value="owner">Owner</option><option value="manager">Manager</option><option value="contributor">Contributor</option><option value="viewer">Viewer</option></select></label>
          <button type="submit" className={primaryButtonClass}>Add member</button>
        </form>
        <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left"><thead><tr>{["Member", "Email", "Role", "Actions"].map((heading) => <th key={heading} className="bg-slate-50 px-4 py-3 text-xs font-bold uppercase text-slate-500">{heading}</th>)}</tr></thead><tbody>{memberships.map((membership) => <tr key={membership.id} className="border-t border-slate-100"><td className="px-4 py-3 text-sm text-slate-700">{membership.user.full_name || "Unnamed user"}</td><td className="px-4 py-3 text-sm text-slate-600">{membership.user.email}</td><td className="px-4 py-3"><select value={membership.role} onChange={(event) => void changeRole(membership.id, event.target.value as ProjectRole)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"><option value="owner">Owner</option><option value="manager">Manager</option><option value="contributor">Contributor</option><option value="viewer">Viewer</option></select></td><td className="px-4 py-3"><button type="button" onClick={() => void removeMember(membership.id)} className="text-xs font-bold text-red-600 hover:text-red-800">Remove</button></td></tr>)}</tbody></table>{memberships.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No project members found.</p>}</div>
      </>}
    </Panel>
  </ModuleFrame>;
}
