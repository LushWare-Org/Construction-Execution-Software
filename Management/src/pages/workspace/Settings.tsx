import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { KeyRound, Mail, Settings as SettingsIcon, ShieldCheck, UserRound } from "lucide-react";
import { api, type CompanyRole, type CompanySettings, type CompanyUser, type ProjectMembership, type ProjectRole, type ProjectSettings } from "../../lib/api";
import { changePassword } from "../../lib/auth";
import { cache } from "../../lib/cache";
import { ModuleFrame, Pagination, Panel, TabBar, primaryButtonClass, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const tabs = ["Profile", "Company", "Users", "Project team", "Roles & permissions", "Project configuration"];
const roles: ProjectRole[] = ["owner", "manager", "contributor", "viewer"];
const roleLabel: Record<ProjectRole, string> = { owner: "Owner", manager: "Manager", contributor: "Contributor", viewer: "Viewer" };
const permissions: Array<{ role: ProjectRole; view: boolean; edit: boolean; manage: boolean; scope: string }> = [
  { role: "owner", view: true, edit: true, manage: true, scope: "Full control of the project, settings and members. A project always keeps at least one owner" },
  { role: "manager", view: true, edit: true, manage: true, scope: "Same access as owner: runs the project, manages members and settings" },
  { role: "contributor", view: true, edit: true, manage: false, scope: "Adds and updates records, cannot delete key records or manage members" },
  { role: "viewer", view: true, edit: false, manage: false, scope: "Read-only access to every module" }
];

const inputClass = "rounded border border-slate-300 bg-white px-3 py-2 text-sm font-normal disabled:bg-slate-50 disabled:text-slate-500";
const labelClass = "grid gap-1 text-xs font-semibold text-slate-700";
const thClass = "bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500";
const empty = (text: string) => <p className="p-8 text-center text-xs text-slate-500">{text}</p>;

export function Settings({ projectLabel, selectedProjectId, settingsTab, settingsRequest, user }: ModulePageProps) {
  const [tab, setTab] = useState(settingsTab && tabs.includes(settingsTab) ? settingsTab : "Profile");
  const [settings, setSettings] = useState<ProjectSettings | null>(null);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [memberships, setMemberships] = useState<ProjectMembership[]>([]);
  const [companyUsers, setCompanyUsers] = useState<CompanyUser[]>([]);
  const [companyRoles, setCompanyRoles] = useState<CompanyRole[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canManageCompany, setCanManageCompany] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (settingsTab && tabs.includes(settingsTab)) setTab(settingsTab);
  }, [settingsTab, settingsRequest]);

  useEffect(() => {
    let cancelled = false;
    api.getCompanySettings()
      .then((value) => { if (!cancelled) { setCompanySettings(value); setCanManageCompany(true); } })
      .catch(() => { if (!cancelled) setCanManageCompany(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `settings:${selectedProjectId}`;
    const cached = cache.get<{ settings: ProjectSettings | null; memberships: ProjectMembership[] | null }>(cacheKey);
    setSettings(cached?.settings ?? null); setMemberships(cached?.memberships ?? []); setCanManage(Boolean(cached?.memberships)); setError(null); setNotice(null);
    if (!selectedProjectId) return;
    setLoading(!cached);
    Promise.allSettled([api.getProjectSettings(selectedProjectId), api.listProjectMemberships(selectedProjectId)])
      .then(([projectSettings, projectMemberships]) => {
        if (cancelled) return;
        if (projectSettings.status === "fulfilled") setSettings(projectSettings.value);
        else setError(projectSettings.reason.message);
        if (projectMemberships.status === "fulfilled") { setMemberships(projectMemberships.value); setCanManage(true); }
        cache.set(cacheKey, {
          settings: projectSettings.status === "fulfilled" ? projectSettings.value : null,
          memberships: projectMemberships.status === "fulfilled" ? projectMemberships.value : null
        });
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedProjectId]);

  function selectTab(next: string) {
    setTab(next); setError(null); setNotice(null);
  }

  async function run(action: () => Promise<void>, success: string) {
    try { await action(); cache.dropPrefix("settings:"); setError(null); setNotice(success); return true; }
    catch (reason) { setNotice(null); setError((reason as Error).message); return false; }
  }

  const myMembership = memberships.find((membership) => membership.user.email === user?.email);
  const needsProject = (content: ReactNode) => !selectedProjectId ? empty("Select a project first.") : loading ? empty("Loading…") : content;

  return <ModuleFrame title="Settings" description="Profile, users, roles and project configuration." projectLabel={projectLabel}>
    {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
    <Panel title="System Configuration" icon={SettingsIcon}>
      <TabBar tabs={tabs} active={tab} onChange={selectTab} />
      {tab === "Profile" && <ProfileTab user={user} projectLabel={projectLabel} projectRole={!selectedProjectId ? "—" : myMembership ? roleLabel[myMembership.role] : "Member"}
        onChangePassword={(current, next) => run(() => changePassword(current, next), "Password changed. Other devices have been signed out.")} />}
      {tab === "Company" && (companySettings
        ? <CompanyTab key={companySettings.updated_at} settings={companySettings} readOnly={!canManageCompany}
          onSave={(input) => run(async () => {
            setCompanySettings(await api.saveCompanySettings(input));
            window.dispatchEvent(new Event("branding-updated"));
          }, "Company settings saved")} />
        : empty("Company settings are available to company administrators."))}
      {tab === "Users" && (!canManageCompany
        ? empty("Only company administrators can view and manage users.")
        : <CompanyUsersTab
            users={companyUsers}
            roles={companyRoles}
            onLoad={() => run(async () => {
              const [roles, users] = await Promise.all([api.listCompanyRoles(), api.listCompanyUsers()]);
              setCompanyRoles(roles); setCompanyUsers(users);
            }, "")}
            onCreate={(input) => run(async () => {
              const created = await api.createCompanyUser(input);
              setCompanyUsers((current) => [...current, created].sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email)));
            }, `${input.email} created`)}
            onUpdate={(id, input, success) => run(async () => {
              const updated = await api.updateCompanyUser(id, input);
              setCompanyUsers((current) => current.map((item) => item.id === updated.id ? updated : item));
            }, success)}
            onResetPassword={(id, password) => run(async () => {
              await api.resetCompanyUserPassword(id, password);
            }, "Password reset. Other sessions have been signed out.")} />)}
      {tab === "Project team" && needsProject(!canManage ? empty("Only project owners and managers can view and manage project members.") : <UsersTab memberships={memberships}
        onAdd={(email, role) => run(async () => {
          const created = await api.addProjectMembership(selectedProjectId, { email, role });
          setMemberships((current) => [...current, created]);
        }, `${email} added to ${projectLabel}`)}
        onChangeRole={(membership, role) => run(async () => {
          const updated = await api.updateProjectMembership(selectedProjectId, membership.id, role);
          setMemberships((current) => current.map((item) => item.id === updated.id ? updated : item));
        }, `${membership.user.email} is now ${roleLabel[role]}`)}
        onRemove={(membership) => { if (window.confirm(`Remove ${membership.user.email} from ${projectLabel}?`)) void run(async () => {
          await api.deleteProjectMembership(selectedProjectId, membership.id);
          setMemberships((current) => current.filter((item) => item.id !== membership.id));
        }, `${membership.user.email} removed`); }} />)}
      {tab === "Roles & permissions" && <RolesTab memberships={memberships} showCounts={canManage} />}
      {tab === "Project configuration" && needsProject(settings && <ConfigurationTab key={settings.project_id} settings={settings} readOnly={!canManage}
        onSave={(input) => run(async () => { setSettings(await api.saveProjectSettings(selectedProjectId, input)); }, "Project settings saved")} />)}
    </Panel>
  </ModuleFrame>;
}

function CompanyTab({ settings, readOnly, onSave }: {
  settings: CompanySettings;
  readOnly: boolean;
  onSave: (input: Pick<CompanySettings, "name" | "currency" | "timezone" | "week_start" | "report_header">) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    name: settings.name,
    currency: settings.currency,
    timezone: settings.timezone,
    week_start: settings.week_start,
    report_header: settings.report_header
  });
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    await onSave(form);
    setSaving(false);
  }

  return <form onSubmit={submit} className="grid max-w-3xl gap-4 p-5"><fieldset disabled={readOnly || saving} className="contents">
    {readOnly && <p className="text-xs text-slate-500">Only company administrators can change company settings.</p>}
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Company name<input required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Currency<input required value={form.currency} onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Timezone<input required value={form.timezone} onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}>Week starts on<select value={form.week_start} onChange={(event) => setForm((current) => ({ ...current, week_start: event.target.value as CompanySettings["week_start"] }))} className={inputClass}>{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => <option key={day}>{day}</option>)}</select></label>
    </div>
    <label className={labelClass}>Report header<textarea rows={3} value={form.report_header} onChange={(event) => setForm((current) => ({ ...current, report_header: event.target.value }))} className={inputClass} /></label>
    {!readOnly && <div><button type="submit" disabled={saving} className={`${primaryButtonClass} disabled:opacity-60`}>{saving ? "Saving…" : "Save company settings"}</button></div>}
  </fieldset></form>;
}

function InfoBox({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
  return <div className="rounded-md border border-slate-200 p-4">
    <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400"><Icon size={14} />{label}</span>
    <strong className="mt-2 block break-all text-sm text-slate-700">{value}</strong>
  </div>;
}

function ProfileTab({ user, projectLabel, projectRole, onChangePassword }: {
  user?: ModulePageProps["user"];
  projectLabel: string;
  projectRole: string;
  onChangePassword: (current: string, next: string) => Promise<boolean>;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const mismatch = confirm.length > 0 && next !== confirm;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next !== confirm) return;
    setSaving(true);
    const changed = await onChangePassword(current, next);
    setSaving(false);
    if (changed) { setCurrent(""); setNext(""); setConfirm(""); }
  }

  const initials = (user?.full_name || user?.email || "?").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return <div className="grid gap-4 p-4 lg:grid-cols-[220px_minmax(0,1fr)]">
    <div className="flex flex-col items-center rounded-md border border-slate-200 p-5 text-center">
      <span className="grid size-20 place-items-center rounded-full bg-blue-600 text-xl font-bold text-white">{initials}</span>
      <strong className="mt-3 text-sm text-slate-800">{user?.full_name || user?.email || "Signed-in user"}</strong>
      <small className="mt-1 text-xs capitalize text-slate-500">{user?.role ?? "member"}</small>
    </div>
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <InfoBox icon={Mail} label="Email" value={user?.email ?? "—"} />
        <InfoBox icon={ShieldCheck} label="Project role" value={projectRole} />
        <InfoBox icon={UserRound} label="Account status" value="Active" />
        <InfoBox icon={SettingsIcon} label="Active project" value={projectLabel} />
      </div>
      <form onSubmit={submit} className="grid gap-3 rounded-md border border-slate-200 p-4">
        <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400"><KeyRound size={14} />Change password</span>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>Current password<input type="password" required autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} className={inputClass} /></label>
          <label className={labelClass}>New password<input type="password" required minLength={10} maxLength={200} autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Confirm new password<input type="password" required autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} className={inputClass} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || mismatch} className={`${primaryButtonClass} disabled:opacity-60`}>{saving ? "Saving…" : "Change password"}</button>
          <small className={`text-xs ${mismatch ? "text-red-700" : "text-slate-500"}`}>{mismatch ? "The new passwords do not match." : "At least 10 characters."}</small>
        </div>
      </form>
    </div>
  </div>;
}

function CompanyUsersTab({ users, roles, onLoad, onCreate, onUpdate, onResetPassword }: {
  users: CompanyUser[];
  roles: CompanyRole[];
  onLoad: () => Promise<boolean>;
  onCreate: (input: { email: string; full_name: string; password: string; role_key: string }) => Promise<boolean>;
  onUpdate: (id: string, input: { full_name?: string; is_active?: boolean; role_key?: string }, success: string) => Promise<boolean>;
  onResetPassword: (id: string, password: string) => Promise<boolean>;
}) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [roleKey, setRoleKey] = useState("member");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (users.length === 0) void onLoad();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    const created = await onCreate({ email: email.trim(), full_name: fullName.trim(), password, role_key: roleKey });
    setCreating(false);
    if (created) { setEmail(""); setFullName(""); setPassword(""); setRoleKey("member"); }
  }

  return <>
    <form onSubmit={submit} className="grid gap-3 border-b border-slate-100 p-4 lg:grid-cols-[minmax(180px,1fr)_minmax(220px,1fr)_minmax(180px,1fr)_minmax(180px,.7fr)_auto] lg:items-end">
      <label className={labelClass}>Full name<input required value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Email address<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Initial password<input type="password" required minLength={10} maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Company role
        <select value={roleKey} onChange={(event) => setRoleKey(event.target.value)} className={inputClass}>
          <option value="member">Member</option>
          {roles.map((role) => <option key={role.id} value={role.key}>{role.name}</option>)}
        </select>
      </label>
      <button type="submit" disabled={creating} className={`${primaryButtonClass} disabled:opacity-60`}><UserRound size={14} />Create user</button>
    </form>
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
      <thead><tr>{["User", "Email", "Company role", "Status", "Actions"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{users.map((user) => {
        const roleKeyValue = user.company_roles[0]?.key ?? "member";
        const locked = Boolean(user.locked_until && new Date(user.locked_until) > new Date());
        return <tr key={user.id} className="border-t border-slate-100 hover:bg-slate-50">
          <td className="px-3 py-2 text-sm font-semibold text-slate-800">{user.full_name || "Unnamed user"}</td>
          <td className="px-3 py-2 text-sm text-slate-600">{user.email}</td>
          <td className="px-3 py-2"><select aria-label={`Company role of ${user.email}`} value={roleKeyValue} onChange={(event) => void onUpdate(user.id, { role_key: event.target.value }, `${user.email} role updated`)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
            <option value="member">Member</option>
            {roles.map((role) => <option key={role.id} value={role.key}>{role.name}</option>)}
          </select></td>
          <td className="px-3 py-2"><span className={`inline-flex rounded px-2 py-1 text-xs font-bold ring-1 ring-inset ${user.is_active ? locked ? "bg-amber-50 text-amber-700 ring-amber-600/15" : "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-slate-100 text-slate-600 ring-slate-500/15"}`}>{user.is_active ? locked ? "Locked" : "Active" : "Inactive"}</span></td>
          <td className="px-3 py-2"><div className="flex justify-end gap-3">
            <button type="button" onClick={() => {
              const nextPassword = window.prompt(`Enter a new password for ${user.email}. It must be at least 10 characters.`);
              if (nextPassword !== null) {
                if (nextPassword.length < 10) window.alert("Password must be at least 10 characters.");
                else void onResetPassword(user.id, nextPassword);
              }
            }} className="text-xs font-bold text-blue-700 hover:text-blue-900">Reset password</button>
            <button type="button" onClick={() => {
              if (window.confirm(`${user.is_active ? "Deactivate" : "Activate"} ${user.email}?`)) void onUpdate(user.id, { is_active: !user.is_active }, `${user.email} ${user.is_active ? "deactivated" : "activated"}`);
            }} className={`text-xs font-bold ${user.is_active ? "text-red-600 hover:text-red-800" : "text-emerald-700 hover:text-emerald-900"}`}>{user.is_active ? "Deactivate" : "Activate"}</button>
          </div></td>
        </tr>;
      })}</tbody>
    </table>{users.length === 0 && empty("No company users found.")}</div>
  </>;
}

function UsersTab({ memberships, onAdd, onChangeRole, onRemove }: {
  memberships: ProjectMembership[];
  onAdd: (email: string, role: ProjectRole) => Promise<boolean>;
  onChangeRole: (membership: ProjectMembership, role: ProjectRole) => Promise<boolean>;
  onRemove: (membership: ProjectMembership) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ProjectRole>("viewer");
  const { rows, ...paging } = usePage(memberships);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await onAdd(email.trim(), role)) { setEmail(""); setRole("viewer"); }
  }

  return <>
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-3">
      <p className="mr-auto self-center text-xs text-slate-500">Project team access and role assignments</p>
      <label className={`${labelClass} min-w-56`}>User email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Role<select value={role} onChange={(event) => setRole(event.target.value as ProjectRole)} className={inputClass}>{roles.map((item) => <option key={item} value={item}>{roleLabel[item]}</option>)}</select></label>
      <button type="submit" className={primaryButtonClass}><UserRound size={14} />Add user</button>
    </form>
    <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left">
      <thead><tr>{["User", "Email", "Role", "Status", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((membership) => <tr key={membership.id} className="border-t border-slate-100 hover:bg-slate-50">
        <td className="px-3 py-2 text-sm font-semibold text-slate-800">{membership.user.full_name || "Unnamed user"}</td>
        <td className="px-3 py-2 text-sm text-slate-600">{membership.user.email}</td>
        <td className="px-3 py-2"><select aria-label={`Role of ${membership.user.email}`} value={membership.role} onChange={(event) => void onChangeRole(membership, event.target.value as ProjectRole)} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">{roles.map((item) => <option key={item} value={item}>{roleLabel[item]}</option>)}</select></td>
        <td className="px-3 py-2"><span className="inline-flex rounded bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">Active</span></td>
        <td className="px-3 py-2 text-right"><button type="button" onClick={() => onRemove(membership)} className="text-xs font-bold text-red-600 hover:text-red-800">Remove</button></td>
      </tr>)}</tbody>
    </table>{memberships.length === 0 && empty("No project members found.")}</div>
    <Pagination {...paging} />
  </>;
}

function RolesTab({ memberships, showCounts }: { memberships: ProjectMembership[]; showCounts: boolean }) {
  const mark = (allowed: boolean) => <span className={`text-xs font-bold ${allowed ? "text-emerald-700" : "text-slate-400"}`}>{allowed ? "Yes" : "No"}</span>;
  return <>
    <p className="border-b border-slate-100 p-3 text-xs text-slate-500">What each project role can do. Assign roles in the Users tab.</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
      <thead><tr>{["Role", "Members", "View", "Add & edit", "Delete & manage members", "Scope"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{permissions.map((item) => <tr key={item.role} className="border-t border-slate-100 hover:bg-slate-50">
        <td className="px-3 py-2 text-sm font-semibold text-slate-800">{roleLabel[item.role]}</td>
        <td className="px-3 py-2 text-sm text-slate-600">{showCounts ? memberships.filter((membership) => membership.role === item.role).length : "—"}</td>
        <td className="px-3 py-2">{mark(item.view)}</td>
        <td className="px-3 py-2">{mark(item.edit)}</td>
        <td className="px-3 py-2">{mark(item.manage)}</td>
        <td className="px-3 py-2 text-xs text-slate-600">{item.scope}</td>
      </tr>)}</tbody>
    </table></div>
  </>;
}

function ConfigurationTab({ settings, readOnly, onSave }: {
  settings: ProjectSettings;
  readOnly: boolean;
  onSave: (input: Pick<ProjectSettings, "name" | "timezone" | "currency" | "notes">) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ name: settings.name, timezone: settings.timezone, currency: settings.currency, notes: settings.notes });
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    await onSave(form);
    setSaving(false);
  }

  return <form onSubmit={submit} className="grid max-w-2xl gap-4 p-5"><fieldset disabled={readOnly} className="contents">
    {readOnly && <p className="text-xs text-slate-500">Only project owners and managers can change these settings.</p>}
    <label className={labelClass}>Project name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={inputClass} /></label>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Timezone<input required value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} className={inputClass} /></label>
      <label className={labelClass}>Currency<input required maxLength={3} value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} className={inputClass} /></label>
    </div>
    <label className={labelClass}>Notes<textarea rows={5} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className={inputClass} /></label>
    {!readOnly && <div><button type="submit" disabled={saving} className={`${primaryButtonClass} disabled:opacity-60`}>{saving ? "Saving…" : "Save settings"}</button></div>}
  </fieldset></form>;
}
