import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, KeyRound, Mail, Pencil, Plus, Settings as SettingsIcon, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { api, type CompanyRole, type CompanySettings, type CompanyUser, type ProgressMethod, type ProjectMembership, type ProjectSettings, type SequenceStep, type SequenceTemplate, type SequenceTemplateInput, PROGRESS_METHOD_LABELS } from "../../lib/api";
import { changePassword } from "../../lib/auth";
import { cache } from "../../lib/cache";
import { Dialog, ModuleFrame, Select, Pagination, Panel, TableToolbar, TabBar, primaryButtonClass, takeRemembered, usePage } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

const tabs = ["Profile", "Company", "Users", "Project team", "Roles & permissions", "Project configuration", "Work sequences"];
type JobRole = { id: string; key: string; name: string };
const jobDuties: Record<string, { does: string; approves: string }> = {
  company_admin: { does: "Sets up company lists (materials, workers, plant, suppliers), users and rates.", approves: "Everything, on every project." },
  project_manager: { does: "Runs the project: team, WBS, schedule, budget and work orders.", approves: "Requisitions, purchase orders, subcontract claims, reopening work orders." },
  planner: { does: "Builds the WBS and schedule, links activities and watches the critical path.", approves: "—" },
  site_engineer: { does: "Issues and tracks work orders, checks the foremen's daily logs.", approves: "Daily logs and timesheets." },
  foreman: { does: "Fills in the daily log for the crew: work done, hours, plant, materials, delays.", approves: "— (submits only)" },
  qa_qc: { does: "Raises inspections, punch items and NCRs.", approves: "Inspections." },
  procurement: { does: "Turns approved requisitions into purchase orders and follows up suppliers.", approves: "—" },
  storekeeper: { does: "Receives deliveries into the store, issues and transfers stock.", approves: "Posting goods receipts." },
  cost_controller: { does: "Keeps the budget, watches committed and actual cost and the cost report.", approves: "—" },
  viewer: { does: "Reads everything on the project.", approves: "—" }
};

const inputClass = "rounded border border-slate-300 bg-white px-3 py-2 text-sm font-normal disabled:bg-slate-50 disabled:text-slate-500";
const labelClass = "grid gap-1 text-xs font-semibold text-slate-700";
const thClass = "bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500";
const empty = (text: string) => <p className="p-8 text-center text-xs text-slate-500">{text}</p>;

export function Settings({ projectLabel, projects, selectedProjectId, settingsTab, settingsRequest, user, access }: ModulePageProps) {
  const [savedTab, setTab] = useState(() => takeRemembered("tab.settings") ?? "Profile");
  const tab = tabs.includes(savedTab) ? savedTab : "Profile";
  const [settings, setSettings] = useState<ProjectSettings | null>(null);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [memberships, setMemberships] = useState<ProjectMembership[]>([]);
  const [companyUsers, setCompanyUsers] = useState<CompanyUser[]>([]);
  const [companyRoles, setCompanyRoles] = useState<CompanyRole[]>([]);
  const [jobRoles, setJobRoles] = useState<JobRole[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canManageCompany, setCanManageCompany] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const seenRequest = useRef(settingsRequest);
  useEffect(() => {
    if (settingsRequest === seenRequest.current) return;
    seenRequest.current = settingsRequest;
    if (settingsTab && tabs.includes(settingsTab)) setTab(settingsTab);
  }, [settingsTab, settingsRequest, setTab]);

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
    api.listProjectRoles(selectedProjectId).then((value) => { if (!cancelled) setJobRoles(value); }).catch(() => { if (!cancelled) setJobRoles([]); });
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
      {tab === "Profile" && <ProfileTab user={user} projectLabel={projectLabel} projectRole={!selectedProjectId ? "—" : access?.role_name ?? myMembership?.role_name ?? myMembership?.role ?? "Member"}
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
            projects={projects}
            jobRoles={jobRoles}
            defaultProjectId={selectedProjectId}
            currentEmail={user?.email}
            onLoad={() => run(async () => {
              const [roles, users] = await Promise.all([api.listCompanyRoles(), api.listCompanyUsers()]);
              setCompanyRoles(roles); setCompanyUsers(users);
            }, "")}
            onCreate={(input) => run(async () => {
              const created = await api.createCompanyUser(input);
              setCompanyUsers((current) => [...current, created].sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email)));
              if (input.project_id && input.project_id === selectedProjectId) setMemberships(await api.listProjectMemberships(selectedProjectId));
            }, input.project_id ? `${input.email} created and added to ${projects.find((project) => project.id === input.project_id)?.name ?? "the project"}` : `${input.email} created`)}
            onUpdate={(id, input, success) => run(async () => {
              const updated = await api.updateCompanyUser(id, input);
              setCompanyUsers((current) => current.map((item) => item.id === updated.id ? updated : item));
            }, success)}
            onResetPassword={(id, password) => run(async () => {
              await api.resetCompanyUserPassword(id, password);
            }, "Password reset. Other sessions have been signed out.")} />)}
      {tab === "Project team" && needsProject(!canManage ? empty("Only the project manager can view and manage project members.") : <UsersTab projectId={selectedProjectId} memberships={memberships} roles={jobRoles} currentEmail={user?.email}
        onAdd={(email, role) => run(async () => {
          const created = await api.addProjectMembership(selectedProjectId, { email, role_key: role });
          setMemberships((current) => [...current, created]);
          setCompanyUsers([]);
        }, `${email} added to ${projectLabel}`)}
        onChangeRole={(membership, role) => run(async () => {
          const updated = await api.updateProjectMembership(selectedProjectId, membership.id, role);
          setMemberships((current) => current.map((item) => item.id === updated.id ? updated : item));
          setCompanyUsers([]);
        }, `${membership.user.email} is now ${jobRoles.find((item) => item.key === role)?.name ?? role}`)}
        onRemove={(membership) => { if (window.confirm(`Remove ${membership.user.email} from ${projectLabel}?`)) void run(async () => {
          await api.deleteProjectMembership(selectedProjectId, membership.id);
          setMemberships((current) => current.filter((item) => item.id !== membership.id));
          setCompanyUsers([]);
        }, `${membership.user.email} removed`); }} />)}
      {tab === "Roles & permissions" && <RolesTab roles={jobRoles} memberships={memberships} showCounts={canManage} />}
      {tab === "Project configuration" && needsProject(settings && <ConfigurationTab key={settings.project_id} settings={settings} readOnly={!canManage}
        onSave={(input) => run(async () => { setSettings(await api.saveProjectSettings(selectedProjectId, input)); }, "Project settings saved")} />)}
      {tab === "Work sequences" && <SequencesTab readOnly={!canManageCompany} run={run} />}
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

function CompanyUsersTab({ users, roles, projects, jobRoles, defaultProjectId, currentEmail, onLoad, onCreate, onUpdate, onResetPassword }: {
  users: CompanyUser[];
  currentEmail?: string;
  roles: CompanyRole[];
  projects: ModulePageProps["projects"];
  jobRoles: JobRole[];
  defaultProjectId: string;
  onLoad: () => Promise<boolean>;
  onCreate: (input: { email: string; full_name: string; password: string; role_key: string; project_id?: string; project_role_key?: string }) => Promise<boolean>;
  onUpdate: (id: string, input: { full_name?: string; is_active?: boolean; role_key?: string }, success: string) => Promise<boolean>;
  onResetPassword: (id: string, password: string) => Promise<boolean>;
}) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [roleKey, setRoleKey] = useState("member");
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [projectRoleKey, setProjectRoleKey] = useState("site_engineer");
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [editing, setEditing] = useState<CompanyUser | null>(null);
  const isMe = (value: string) => Boolean(currentEmail) && value.toLowerCase() === currentEmail?.toLowerCase();
  const roleOptions = jobRoles.length ? jobRoles : Object.keys(jobDuties).filter((key) => key !== "company_admin").map((key) => ({ id: key, key, name: key.replaceAll("_", " ") }));
  const filteredUsers = users.filter((user) => {
    const roleKeyValue = user.company_roles[0]?.key ?? "member";
    const locked = Boolean(user.locked_until && new Date(user.locked_until) > new Date());
    const status = !user.is_active ? "Inactive" : locked ? "Locked" : "Active";
    return (!roleFilter || roleKeyValue === roleFilter) && (!statusFilter || status === statusFilter) && `${user.full_name ?? ""} ${user.email}`.toLowerCase().includes(search.toLowerCase());
  });
  const { rows: pageUsers, ...paging } = usePage(filteredUsers, `${search}|${roleFilter}|${statusFilter}`);

  useEffect(() => {
    if (users.length === 0) void onLoad();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    const created = await onCreate({
      email: email.trim(), full_name: fullName.trim(), password, role_key: roleKey,
      ...(projectId ? { project_id: projectId, project_role_key: projectRoleKey } : {})
    });
    setCreating(false);
    if (created) { setShowCreate(false); setEmail(""); setFullName(""); setPassword(""); setRoleKey("member"); }
  }

  return <>
    <div className="grid gap-2 border-b border-slate-100 p-3 sm:flex sm:flex-wrap sm:items-center">
      <TableToolbar
        search={search}
        onSearch={setSearch}
        placeholder="Search name or email…"
        filterValue={roleFilter}
        onFilterChange={setRoleFilter}
        filterOptions={[{ value: "member", label: "Member" }, ...roles.map((role) => ({ value: role.key, label: role.name }))]}
        filterLabel="All company roles"
      />
      <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-9 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-600" aria-label="Filter user status">
        <option value="">All statuses</option><option>Active</option><option>Locked</option><option>Inactive</option>
      </select>
      <button type="button" onClick={() => setShowCreate(true)} className={`${primaryButtonClass} sm:ml-auto`}><UserRound size={14} />Create user</button>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[900px] border-collapse text-left">
      <thead><tr>{["User", "Email", "Company role", "Projects", "Status", "Actions"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{pageUsers.map((user) => {
        const roleKeyValue = user.company_roles[0]?.key ?? "member";
        const locked = Boolean(user.locked_until && new Date(user.locked_until) > new Date());
        return <tr key={user.id} className="border-t border-slate-100 hover:bg-slate-50">
          <td className="px-3 py-2 text-sm font-semibold text-slate-800">{user.full_name || "Unnamed user"}{isMe(user.email) && <YouTag />}</td>
          <td className="px-3 py-2 text-sm text-slate-600">{user.email}</td>
          <td className="px-3 py-2"><span className={`inline-flex rounded px-2 py-1 text-xs font-semibold ${roleKeyValue === "company_admin" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-700"}`}>{user.company_roles[0]?.name ?? "Member"}</span></td>
          <td className="px-3 py-2">{roleKeyValue === "company_admin"
            ? <span className="text-xs text-slate-500">All projects</span>
            : user.projects.length === 0
              ? <span className="text-xs text-slate-400">None</span>
              : <div className="flex flex-wrap gap-1">{user.projects.map((item) => <span key={item.project_id} className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"><strong className="font-semibold">{item.project_name}</strong> · {item.role_name ?? "Member"}</span>)}</div>}</td>
          <td className="px-3 py-2"><span className={`inline-flex rounded px-2 py-1 text-xs font-bold ring-1 ring-inset ${user.is_active ? locked ? "bg-amber-50 text-amber-700 ring-amber-600/15" : "bg-emerald-50 text-emerald-700 ring-emerald-600/15" : "bg-slate-100 text-slate-600 ring-slate-500/15"}`}>{user.is_active ? locked ? "Locked" : "Active" : "Inactive"}</span></td>
          <td className="px-3 py-2"><div className="flex justify-end gap-3">
            <button type="button" onClick={() => setEditing(user)} className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-blue-900"><Pencil size={12} />Edit</button>
            {!isMe(user.email) && <button type="button" onClick={() => {
              if (window.confirm(`${user.is_active ? "Deactivate" : "Activate"} ${user.email}?`)) void onUpdate(user.id, { is_active: !user.is_active }, `${user.email} ${user.is_active ? "deactivated" : "activated"}`);
            }} className={`text-xs font-bold ${user.is_active ? "text-red-600 hover:text-red-800" : "text-emerald-700 hover:text-emerald-900"}`}>{user.is_active ? "Deactivate" : "Activate"}</button>}
          </div></td>
        </tr>;
      })}</tbody>
    </table>{filteredUsers.length === 0 && empty(search || roleFilter || statusFilter ? "No users match your filters." : "No company users found.")}</div>
    <Pagination {...paging} />
    {showCreate && <Dialog title="Create company user" eyebrow="USER MANAGEMENT" onClose={() => setShowCreate(false)} onSubmit={submit} submitLabel="Create user" busy={creating}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Full name<input required value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Email address<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>Initial password<input type="password" required minLength={10} maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}>Company role<select value={roleKey} onChange={(event) => setRoleKey(event.target.value)} className={inputClass}><option value="member">Member</option>{roles.map((role) => <option key={role.id} value={role.key}>{role.name}</option>)}</select></label>
        <label className={labelClass}>Add to project<select value={projectId} onChange={(event) => setProjectId(event.target.value)} className={inputClass}><option value="">Not now</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
        <label className={`${labelClass} sm:col-span-2`}>Job role<select value={projectRoleKey} disabled={!projectId} onChange={(event) => setProjectRoleKey(event.target.value)} className={inputClass}>{roleOptions.map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}</select></label>
      </div>
    </Dialog>}
    {editing && <EditUserDialog user={editing} roles={roles} self={isMe(editing.email)} onClose={() => setEditing(null)} onUpdate={onUpdate} onResetPassword={onResetPassword} />}
  </>;
}

function YouTag() {
  return <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-700">You</span>;
}

function EditUserDialog({ user, roles, self, onClose, onUpdate, onResetPassword }: {
  user: CompanyUser;
  roles: CompanyRole[];
  self: boolean;
  onClose: () => void;
  onUpdate: (id: string, input: { full_name?: string; is_active?: boolean; role_key?: string }, success: string) => Promise<boolean>;
  onResetPassword: (id: string, password: string) => Promise<boolean>;
}) {
  const startRole = user.company_roles[0]?.key ?? "member";
  const [fullName, setFullName] = useState(user.full_name ?? "");
  const [roleKey, setRoleKey] = useState(startRole);
  const [active, setActive] = useState(user.is_active);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password && password.length < 10) { setError("The new password must be at least 10 characters."); return; }
    const changes: { full_name?: string; is_active?: boolean; role_key?: string } = {};
    if (fullName.trim() !== (user.full_name ?? "")) changes.full_name = fullName.trim();
    if (!self && roleKey !== startRole) changes.role_key = roleKey;
    if (!self && active !== user.is_active) changes.is_active = active;
    setBusy(true); setError(null);
    let ok = true;
    if (Object.keys(changes).length) ok = await onUpdate(user.id, changes, `${user.email} updated`);
    if (ok && password) ok = await onResetPassword(user.id, password);
    setBusy(false);
    if (ok) onClose();
  }

  return <Dialog title={`Edit ${user.full_name || user.email}`} eyebrow="USER MANAGEMENT" onClose={onClose} onSubmit={submit} submitLabel="Save changes" busy={busy} wide={false} error={error}>
    <div className="grid gap-3">
      {self && <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">This is your own login. You can change your name, but not your own role or status. Another company admin has to do that.</p>}
      <label className={labelClass}>Email address<input value={user.email} disabled className={inputClass} /></label>
      <label className={labelClass}>Full name<input required value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Company role<select value={roleKey} disabled={self} onChange={(event) => setRoleKey(event.target.value)} className={inputClass}><option value="member">Member</option>{roles.map((role) => <option key={role.id} value={role.key}>{role.name}</option>)}</select>
        <small className="font-normal text-slate-500">A company admin sees and manages every project. A member only sees the projects they are added to.</small></label>
      <label className={labelClass}>Status<select value={active ? "active" : "inactive"} disabled={self} onChange={(event) => setActive(event.target.value === "active")} className={inputClass}><option value="active">Active — can sign in</option><option value="inactive">Inactive — cannot sign in</option></select></label>
      <label className={labelClass}>New password (optional)<input type="password" autoComplete="new-password" maxLength={200} placeholder="Leave empty to keep the current password" value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} />
        <small className="font-normal text-slate-500">At least 10 characters. Their other sessions are signed out.</small></label>
    </div>
  </Dialog>;
}

function UsersTab({ projectId, memberships, roles, currentEmail, onAdd, onChangeRole, onRemove }: {
  projectId: string;
  currentEmail?: string;
  memberships: ProjectMembership[];
  roles: JobRole[];
  onAdd: (email: string, roleKey: string) => Promise<boolean>;
  onChangeRole: (membership: ProjectMembership, roleKey: string) => Promise<boolean>;
  onRemove: (membership: ProjectMembership) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("site_engineer");
  const [people, setPeople] = useState<Array<{ id: string; email: string; full_name: string }>>([]);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [editing, setEditing] = useState<ProjectMembership | null>(null);
  const isMe = (value: string) => Boolean(currentEmail) && value.toLowerCase() === currentEmail?.toLowerCase();
  const filtered = memberships.filter((membership) => (!roleFilter || membership.role_key === roleFilter) && `${membership.user.full_name ?? ""} ${membership.user.email} ${membership.role_name ?? membership.role ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const { rows, ...paging } = usePage(filtered, `${search}|${roleFilter}`);

  useEffect(() => {
    let cancelled = false;
    api.listProjectPeople(projectId).then((value) => { if (!cancelled) setPeople(value); }).catch(() => { if (!cancelled) setPeople([]); });
    return () => { cancelled = true; };
  }, [projectId, memberships.length]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await onAdd(email.trim(), role)) { setEmail(""); setAdding(false); }
  }

  return <>
    <div className="grid gap-2 border-b border-slate-100 p-3 sm:flex sm:flex-wrap sm:items-center">
      <TableToolbar
        search={search}
        onSearch={setSearch}
        placeholder="Search name or email…"
        filterValue={roleFilter}
        onFilterChange={setRoleFilter}
        filterOptions={roles.map((item) => ({ value: item.key, label: item.name }))}
        filterLabel="All job roles"
      />
      <button type="button" onClick={() => setAdding(true)} className={`${primaryButtonClass} sm:ml-auto`}><UserRound size={14} />Add to project</button>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left">
      <thead><tr>{["User", "Email", "Job role", "Status", ""].map((heading, index) => <th key={index} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((membership) => <tr key={membership.id} className="border-t border-slate-100 hover:bg-slate-50">
        <td className="px-3 py-2 text-sm font-semibold text-slate-800">{membership.user.full_name || "Unnamed user"}{isMe(membership.user.email) && <YouTag />}</td>
        <td className="px-3 py-2 text-sm text-slate-600">{membership.user.email}</td>
        <td className="px-3 py-2">{membership.role_key
          ? <span className="inline-flex rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{membership.role_name ?? membership.role_key}</span>
          : <span className="inline-flex rounded bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">{membership.role} — old role, pick a job role</span>}</td>
        <td className="px-3 py-2"><span className="inline-flex rounded bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">Active</span></td>
        <td className="px-3 py-2"><div className="flex justify-end gap-3">{isMe(membership.user.email)
          ? <span className="text-xs text-slate-400" title="Another manager or a company admin has to change your own project role.">Your own role</span>
          : <>
            <button type="button" onClick={() => setEditing(membership)} className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:text-blue-900"><Pencil size={12} />Edit</button>
            <button type="button" onClick={() => onRemove(membership)} className="text-xs font-bold text-red-600 hover:text-red-800">Remove</button>
          </>}</div></td>
      </tr>)}</tbody>
    </table>{filtered.length === 0 && empty(search || roleFilter ? "No project members match your filters." : "No project members found.")}</div>
    <Pagination {...paging} />
    {adding && <Dialog title="Add project member" eyebrow="PROJECT TEAM" onClose={() => setAdding(false)} onSubmit={submit} submitLabel="Add to project" wide={false}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${labelClass} sm:col-span-2`}>Person<input type="email" required list="project-people" placeholder="Type a name or email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /><datalist id="project-people">{people.map((person) => <option key={person.id} value={person.email}>{person.full_name || person.email}</option>)}</datalist></label>
        <label className={`${labelClass} sm:col-span-2`}>Job role<select value={role} onChange={(event) => setRole(event.target.value)} className={inputClass}>{roles.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}</select></label>
      </div>
    </Dialog>}
    {editing && <EditMemberDialog membership={editing} roles={roles} onClose={() => setEditing(null)} onSave={onChangeRole} />}
  </>;
}

function EditMemberDialog({ membership, roles, onClose, onSave }: {
  membership: ProjectMembership;
  roles: JobRole[];
  onClose: () => void;
  onSave: (membership: ProjectMembership, roleKey: string) => Promise<boolean>;
}) {
  const [role, setRole] = useState(membership.role_key ?? roles[0]?.key ?? "");
  const [busy, setBusy] = useState(false);
  const duties = jobDuties[role];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (role === membership.role_key) { onClose(); return; }
    setBusy(true);
    const ok = await onSave(membership, role);
    setBusy(false);
    if (ok) onClose();
  }

  return <Dialog title={`Edit ${membership.user.full_name || membership.user.email}`} eyebrow="PROJECT TEAM" onClose={onClose} onSubmit={submit} submitLabel="Save changes" busy={busy} wide={false}>
    <div className="grid gap-3">
      <label className={labelClass}>Person<input value={`${membership.user.full_name || "Unnamed user"} · ${membership.user.email}`} disabled className={inputClass} /></label>
      <label className={labelClass}>Job role on this project<select required value={role} onChange={(event) => setRole(event.target.value)} className={inputClass}>{!membership.role_key && <option value="">{membership.role} (old role — pick a job role)</option>}{roles.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}</select></label>
      {duties && <div className="grid gap-1 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span><strong className="text-slate-700">Does:</strong> {duties.does}</span>
        <span><strong className="text-slate-700">Approves:</strong> {duties.approves}</span>
      </div>}
    </div>
  </Dialog>;
}

function RolesTab({ roles, memberships, showCounts }: { roles: JobRole[]; memberships: ProjectMembership[]; showCounts: boolean }) {
  const list = roles.length ? roles : Object.keys(jobDuties).map((key) => ({ id: key, key, name: key.replaceAll("_", " ") }));
  const { rows, ...paging } = usePage(list);
  return <>
    <p className="border-b border-slate-100 p-3 text-xs text-slate-500">What each job role does and approves.</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
      <thead><tr>{["Job role", "People", "Does", "Approves"].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{rows.map((item) => <tr key={item.key} className="border-t border-slate-100 align-top hover:bg-slate-50">
        <td className="px-3 py-2 text-sm font-semibold capitalize text-slate-800">{item.name}</td>
        <td className="px-3 py-2 text-sm text-slate-600">{showCounts ? memberships.filter((membership) => membership.role_key === item.key).length : "—"}</td>
        <td className="px-3 py-2 text-xs text-slate-600">{jobDuties[item.key]?.does ?? "Custom role."}</td>
        <td className="px-3 py-2 text-xs text-slate-600">{jobDuties[item.key]?.approves ?? "—"}</td>
      </tr>)}</tbody>
    </table></div>
    <Pagination {...paging} />
  </>;
}

const blankStep = (): SequenceStep => ({ title: "", duration_days: 1, link_type: "FS", lag_days: 0, hold: "" });

function SequencesTab({ readOnly, run }: { readOnly: boolean; run: (action: () => Promise<void>, success: string) => Promise<boolean> }) {
  const [templates, setTemplates] = useState<SequenceTemplate[] | null>(null);
  const [editing, setEditing] = useState<SequenceTemplate | "new" | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.listSequenceTemplates().then((value) => { if (!cancelled) setTemplates(value); }).catch(() => { if (!cancelled) setTemplates([]); });
    return () => { cancelled = true; };
  }, []);
  const { rows, ...paging } = usePage(templates ?? []);

  async function save(input: SequenceTemplateInput) {
    const current = editing;
    return run(async () => {
      const saved = current && current !== "new" ? await api.updateSequenceTemplate(current.id, input) : await api.createSequenceTemplate(input);
      setTemplates((list) => [...(list ?? []).filter((item) => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setEditing(null);
    }, `Sequence "${input.name}" saved`);
  }

  function remove(template: SequenceTemplate) {
    if (!window.confirm(`Delete the sequence "${template.name}"? Activities already created from it are not changed.`)) return;
    void run(async () => {
      await api.deleteSequenceTemplate(template.id);
      setTemplates((list) => (list ?? []).filter((item) => item.id !== template.id));
    }, `Sequence "${template.name}" deleted`);
  }

  if (editing) return <SequenceDialog template={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSave={save} />;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-3">
      <p className="text-xs text-slate-500">Standard step orders (e.g. rebar → formwork → pour → cure → strip). Apply one to a work package from WBS or Planning & Schedule to create the activities and links in one go.</p>
      {!readOnly && <button type="button" className={primaryButtonClass} onClick={() => setEditing("new")}>New sequence</button>}
    </div>
    {templates === null ? empty("Loading…") : templates.length === 0 ? empty(readOnly ? "No sequences yet. A company administrator can add them here." : "No sequences yet. Add the first one.") : <>
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left">
        <thead><tr>{["Sequence", "Steps", "Updated", ""].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
        <tbody>{rows.map((template) => <tr key={template.id} className="border-t border-slate-100 align-top hover:bg-slate-50">
          <td className="px-3 py-2 text-sm font-semibold text-slate-800">{template.name}{template.description && <small className="block font-normal text-slate-500">{template.description}</small>}</td>
          <td className="px-3 py-2 text-xs text-slate-600">{template.steps.map((step, index) => <span key={index}>{index > 0 && <span className="px-1 text-slate-400" title={step.link_type === "SS" ? "Starts after the previous step starts" : "Starts after the previous step finishes"}>{step.link_type === "SS" ? "⇉" : "→"}{step.lag_days > 0 ? ` wait ${step.lag_days}d →` : ""}</span>}{step.title}</span>)}</td>
          <td className="px-3 py-2 text-xs text-slate-500">{new Date(template.updated_at).toLocaleDateString()}{template.updated_by_name && <small className="block">{template.updated_by_name}</small>}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right">{!readOnly && <span className="inline-flex gap-1">
            <button type="button" title="Edit" onClick={() => setEditing(template)} className="rounded p-1 text-slate-500 hover:bg-slate-100"><Pencil size={14} /></button>
            <button type="button" title="Delete" onClick={() => remove(template)} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 size={14} /></button>
          </span>}</td>
        </tr>)}</tbody>
      </table></div>
      <Pagination {...paging} />
    </>}
  </>;
}

function SequenceDialog({ template, onClose, onSave }: { template: SequenceTemplate | null; onClose: () => void; onSave: (input: SequenceTemplateInput) => Promise<boolean> }) {
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [steps, setSteps] = useState<SequenceStep[]>(template?.steps.map((step) => ({ ...step, hold: step.hold ?? "" })) ?? [blankStep(), blankStep()]);
  const [busy, setBusy] = useState(false);
  const change = (index: number, patch: Partial<SequenceStep>) => setSteps((list) => list.map((step, at) => at === index ? { ...step, ...patch } : step));
  const move = (index: number, by: number) => setSteps((list) => {
    const next = [...list];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    return next;
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await onSave({ name, description, steps: steps.map((step) => ({ ...step, hold: step.hold?.trim() || null })) });
    setBusy(false);
  }

  return <Dialog inline wide title={template ? `Edit ${template.name}` : "New work sequence"} eyebrow="SETTINGS" onClose={onClose} onSubmit={submit} busy={busy} submitLabel="Save sequence">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Name<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. RC column" className={inputClass} /></label>
      <label className={labelClass}>Description<input maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional" className={inputClass} /></label>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[820px] border-collapse text-left">
      <thead><tr>{["#", "Step", "Days", "Starts after previous", "Gap (working days)", "Hold point before start", ""].map((heading) => <th key={heading} className={thClass}>{heading}</th>)}</tr></thead>
      <tbody>{steps.map((step, index) => <tr key={index} className="border-t border-slate-100 align-top">
        <td className="px-3 py-2 text-xs font-bold text-slate-500">{index + 1}</td>
        <td className="px-3 py-2"><input required maxLength={200} value={step.title} onChange={(event) => change(index, { title: event.target.value })} placeholder="e.g. Fix rebar" className={`${inputClass} w-full`} /></td>
        <td className="px-3 py-2"><input required type="number" min={0} max={3650} value={step.duration_days} onChange={(event) => change(index, { duration_days: Number(event.target.value) })} className={`${inputClass} w-20`} /></td>
        <td className="px-3 py-2">{index === 0 ? <span className="text-xs text-slate-400">First step</span>
          : <select value={step.link_type} onChange={(event) => change(index, { link_type: event.target.value as SequenceStep["link_type"] })} className={inputClass}><option value="FS">Previous finishes</option><option value="SS">Previous starts</option></select>}</td>
        <td className="px-3 py-2">{index === 0 ? null : <input type="number" min={0} max={365} value={step.lag_days} onChange={(event) => change(index, { lag_days: Number(event.target.value) })} className={`${inputClass} w-20`} />}</td>
        <td className="px-3 py-2"><input maxLength={300} value={step.hold ?? ""} onChange={(event) => change(index, { hold: event.target.value })} placeholder="e.g. Rebar inspection" className={`${inputClass} w-full`} /></td>
        <td className="whitespace-nowrap px-3 py-2 text-right">
          <button type="button" title="Move up" disabled={index === 0} onClick={() => move(index, -1)} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={14} /></button>
          <button type="button" title="Move down" disabled={index === steps.length - 1} onClick={() => move(index, 1)} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={14} /></button>
          <button type="button" title="Remove step" disabled={steps.length === 1} onClick={() => setSteps((list) => list.filter((_, at) => at !== index))} className="rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-30"><Trash2 size={14} /></button>
        </td>
      </tr>)}</tbody>
    </table></div>
    <div><button type="button" onClick={() => setSteps((list) => [...list, blankStep()])} className="inline-flex items-center gap-1 text-xs font-bold text-[#173b63] hover:underline"><Plus size={14} />Add step</button></div>
    <p className="text-xs text-slate-500">A gap is waiting time after the previous step, e.g. 7 days of curing before stripping. A hold point is a check (inspection or approval) that must be cleared before the step can start.</p>
  </Dialog>;
}

function ConfigurationTab({ settings, readOnly, onSave }: {
  settings: ProjectSettings;
  readOnly: boolean;
  onSave: (input: Pick<ProjectSettings, "name" | "timezone" | "currency" | "notes" | "wbs_max_depth" | "work_days" | "progress_method" | "material_buffer_days">) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ name: settings.name, timezone: settings.timezone, currency: settings.currency, notes: settings.notes, wbs_max_depth: settings.wbs_max_depth ?? 5, work_days: settings.work_days ?? [1, 2, 3, 4, 5, 6], progress_method: settings.progress_method ?? "duration", material_buffer_days: settings.material_buffer_days ?? 3 });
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
      <label className={labelClass}>Maximum WBS levels<input required type="number" min={1} max={10} value={form.wbs_max_depth} onChange={(event) => setForm({ ...form, wbs_max_depth: Number(event.target.value) })} className={inputClass} /></label>
      <label className={labelClass}>WBS progress weighting<Select value={form.progress_method} onChange={(value) => setForm({ ...form, progress_method: value as ProgressMethod })} options={(Object.keys(PROGRESS_METHOD_LABELS) as ProgressMethod[]).map((value) => ({ value, label: PROGRESS_METHOD_LABELS[value] }))} />
        <span className="font-normal text-slate-500">How packages are weighted when a phase’s progress is rolled up. Falls back to planned duration where a value is missing.</span></label>
      <label className={labelClass}>Material safety buffer (days)<input required type="number" min={0} max={60} value={form.material_buffer_days} onChange={(event) => setForm({ ...form, material_buffer_days: Number(event.target.value) })} className={inputClass} />
        <span className="font-normal text-slate-500">Extra days added to each material’s lead time when working out the latest order date.</span></label>
    </div>
    <fieldset className={labelClass}><legend className="mb-1">Working days (activity durations count only these days)</legend>
      <div className="flex flex-wrap gap-3 font-normal">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, index) => <label key={name} className="inline-flex items-center gap-1">
        <input type="checkbox" checked={form.work_days.includes(index + 1)} onChange={(event) => {
          const next = event.target.checked ? [...form.work_days, index + 1].sort() : form.work_days.filter((value) => value !== index + 1);
          if (next.length > 0) setForm({ ...form, work_days: next });
        }} />{name}
      </label>)}</div>
    </fieldset>
    <label className={labelClass}>Notes<textarea rows={5} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className={inputClass} /></label>
    {!readOnly && <div><button type="submit" disabled={saving} className={`${primaryButtonClass} disabled:opacity-60`}>{saving ? "Saving…" : "Save settings"}</button></div>}
  </fieldset></form>;
}
