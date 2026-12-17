import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Building2, KeyRound, ListOrdered, Mail, Plus, ShieldCheck, SlidersHorizontal, Trash2, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { api, type CompanyRole, type CompanySettings, type CompanyUser, type ProgressMethod, type ProjectMembership, type ProjectSettings, type SequenceStep, type SequenceTemplate, type SequenceTemplateInput, PROGRESS_METHOD_LABELS } from "../../lib/api";
import { changePassword } from "../../lib/auth";
import { cache } from "../../lib/cache";
import {
  Dialog, Empty, FieldGroup, FilterChips, FormTabs, Hint, ModuleFrame, Notice, Req, Panel, Pill, RowsTable, SearchToolbar, Select, dangerButtonClass, inputClass, labelClass,
  primaryButtonClass, secondaryButtonClass, takeRemembered } from "./modules/components";
import type { ModulePageProps } from "./modules/types";

type JobRole = { id: string; key: string; name: string };
interface MenuItem { key: string; label: string; group: string; icon: LucideIcon; show: boolean }

const jobDuties: Record<string, { does: string; approves: string }> = {
  company_admin: { does: "Sets up company lists (materials, workers, machines, suppliers), users and rates.", approves: "Everything, on every project." },
  project_manager: { does: "Runs the project: team, work breakdown, schedule, budget and work orders.", approves: "Material requests, purchase orders, subcontract claims, reopening work orders." },
  planner: { does: "Builds the work breakdown and schedule, links activities and watches the critical path.", approves: "Nothing" },
  site_engineer: { does: "Gives out and follows work orders, checks the foremen's daily reports.", approves: "Daily reports and timesheets." },
  foreman: { does: "Fills in the daily report for the crew: work done, hours, machines, materials, delays.", approves: "Nothing (sends only)" },
  qa_qc: { does: "Raises inspections, punch items and non-conformance reports.", approves: "Inspections." },
  procurement: { does: "Turns approved material requests into purchase orders and follows up suppliers.", approves: "Nothing" },
  storekeeper: { does: "Receives deliveries into the store, issues and moves stock.", approves: "Adding deliveries to stock." },
  cost_controller: { does: "Keeps the budget and watches promised and spent money.", approves: "Nothing" },
  viewer: { does: "Can look at everything on the project.", approves: "Nothing" }
};

export function Settings({ projectLabel, projects, selectedProjectId, settingsTab, settingsRequest, user, access }: ModulePageProps) {
  const [savedTab, setTab] = useState(() => takeRemembered("tab.settings") ?? "Profile");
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

  const menu: MenuItem[] = [
    { key: "Profile", label: "My profile and password", group: "You", icon: UserRound, show: true },
    { key: "Project configuration", label: "Project details", group: "This project", icon: SlidersHorizontal, show: Boolean(selectedProjectId) },
    { key: "Project team", label: "Project team", group: "This project", icon: UsersRound, show: Boolean(selectedProjectId) && canManage },
    { key: "Company", label: "Company details", group: "Company", icon: Building2, show: canManageCompany },
    { key: "Users", label: "User logins", group: "Company", icon: KeyRound, show: canManageCompany },
    { key: "Work sequences", label: "Standard work sequences", group: "Company", icon: ListOrdered, show: true },
    { key: "Roles & permissions", label: "Who does what", group: "Help", icon: ShieldCheck, show: true }
  ];
  const visible = menu.filter((item) => item.show);
  const tab = visible.some((item) => item.key === savedTab) ? savedTab : "Profile";
  const current = menu.find((item) => item.key === tab) ?? menu[0];

  const seenRequest = useRef(settingsRequest);
  useEffect(() => {
    if (settingsRequest === seenRequest.current) return;
    seenRequest.current = settingsRequest;
    if (settingsTab) setTab(settingsTab);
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
    try { await action(); cache.dropPrefix("settings:"); setError(null); setNotice(success || null); return true; }
    catch (reason) { setNotice(null); setError((reason as Error).message); return false; }
  }

  const myMembership = memberships.find((membership) => membership.user.email === user?.email);
  const needsProject = (content: ReactNode) => !selectedProjectId ? <Empty>Choose a project first.</Empty> : loading ? <Empty>Loading…</Empty> : content;

  return <ModuleFrame title="Settings" description="Your login, this project's details and team, and company-wide settings." projectLabel={projectLabel}>
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav aria-label="Settings" className="grid content-start gap-3 rounded-xl border border-slate-200 bg-white p-3">
        {[...new Set(visible.map((item) => item.group))].map((group) => <div key={group} className="grid gap-1">
          <span className="px-2 text-xs font-semibold text-slate-500">{group}</span>
          <div className="flex flex-wrap gap-1 lg:grid">{visible.filter((item) => item.group === group).map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-current={key === tab ? "page" : undefined} onClick={() => selectTab(key)}
            className={`flex min-h-10 items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold ${key === tab ? "bg-[#173b63] text-white" : "text-slate-700 hover:bg-slate-100"}`}><Icon size={16} className="shrink-0" />{label}</button>)}</div>
        </div>)}
      </nav>
      <div className="grid content-start gap-4">
        <Notice error={error} notice={notice} onClose={() => { setError(null); setNotice(null); }} />
        <Panel title={current.label} icon={current.icon}>
          {tab === "Profile" && <ProfileTab user={user} projectLabel={projectLabel} projectRole={!selectedProjectId ? "—" : access?.role_name ?? myMembership?.role_name ?? myMembership?.role ?? "Member"}
            onChangePassword={(currentPassword, next) => run(() => changePassword(currentPassword, next), "Password changed. Your other devices have been signed out.")} />}
          {tab === "Company" && companySettings && <CompanyTab key={companySettings.updated_at} settings={companySettings} readOnly={!canManageCompany}
            onSave={(input) => run(async () => {
              setCompanySettings(await api.saveCompanySettings(input));
              window.dispatchEvent(new Event("branding-updated"));
            }, "Company details saved.")} />}
          {tab === "Users" && <CompanyUsersTab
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
              setCompanyUsers((list) => [...list, created].sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email)));
              if (input.project_id && input.project_id === selectedProjectId) setMemberships(await api.listProjectMemberships(selectedProjectId));
            }, input.project_id ? `Login made for ${input.email} and added to ${projects.find((project) => project.id === input.project_id)?.name ?? "the project"}. Give them the password you chose.` : `Login made for ${input.email}. Give them the password you chose.`)}
            onUpdate={(id, input, success) => run(async () => {
              const updated = await api.updateCompanyUser(id, input);
              setCompanyUsers((list) => list.map((item) => item.id === updated.id ? updated : item));
            }, success)}
            onResetPassword={(id, password) => run(async () => {
              await api.resetCompanyUserPassword(id, password);
            }, "Password changed. Their other devices have been signed out.")} />}
          {tab === "Project team" && needsProject(<UsersTab projectId={selectedProjectId} memberships={memberships} roles={jobRoles} currentEmail={user?.email}
            onAdd={(email, role) => run(async () => {
              const created = await api.addProjectMembership(selectedProjectId, { email, role_key: role });
              setMemberships((list) => [...list, created]);
              setCompanyUsers([]);
            }, `${email} added to ${projectLabel}.`)}
            onChangeRole={(membership, role) => run(async () => {
              const updated = await api.updateProjectMembership(selectedProjectId, membership.id, role);
              setMemberships((list) => list.map((item) => item.id === updated.id ? updated : item));
              setCompanyUsers([]);
            }, `${membership.user.full_name || membership.user.email} is now ${jobRoles.find((item) => item.key === role)?.name ?? role}.`)}
            onRemove={(membership) => run(async () => {
              await api.deleteProjectMembership(selectedProjectId, membership.id);
              setMemberships((list) => list.filter((item) => item.id !== membership.id));
              setCompanyUsers([]);
            }, `${membership.user.full_name || membership.user.email} taken off ${projectLabel}.`)} />)}
          {tab === "Roles & permissions" && <RolesTab roles={jobRoles} memberships={memberships} showCounts={canManage} />}
          {tab === "Project configuration" && needsProject(settings && <ConfigurationTab key={settings.project_id} settings={settings} readOnly={!canManage}
            onSave={(input) => run(async () => { setSettings(await api.saveProjectSettings(selectedProjectId, input)); }, "Project details saved.")} />)}
          {tab === "Work sequences" && <SequencesTab readOnly={!canManageCompany} run={run} />}
        </Panel>
      </div>
    </div>
  </ModuleFrame>;
}

function FormActions({ saving, label }: { saving: boolean; label: string }) {
  return <div className="border-t border-slate-100 pt-4"><button type="submit" disabled={saving} className={primaryButtonClass}>{saving ? "Saving…" : label}</button></div>;
}

function CompanyTab({ settings, readOnly, onSave }: {
  settings: CompanySettings;
  readOnly: boolean;
  onSave: (input: Pick<CompanySettings, "name" | "currency" | "timezone" | "week_start" | "report_header">) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ name: settings.name, currency: settings.currency, timezone: settings.timezone, week_start: settings.week_start, report_header: settings.report_header });
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    await onSave(form);
    setSaving(false);
  }
  return <form onSubmit={submit} className="grid max-w-3xl gap-5 p-5"><fieldset disabled={readOnly || saving} className="contents">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Company name<Req /></span><input required value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className={inputClass} /></label>
      <label className={labelClass}><span>Currency<Req /></span><input required value={form.currency} onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))} placeholder="e.g. LKR" className={inputClass} /></label>
      <label className={labelClass}>Week starts on<select value={form.week_start} onChange={(event) => setForm((current) => ({ ...current, week_start: event.target.value as CompanySettings["week_start"] }))} className={inputClass}>{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name) => <option key={name}>{name}</option>)}</select></label>
    </div>
    <FieldGroup title="Time zone and reports">
      <label className={labelClass}><span>Time zone<Req /></span><input required value={form.timezone} onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))} placeholder="e.g. Asia/Colombo" className={inputClass} /></label>
      <label className={labelClass}>Heading printed on reports<textarea rows={3} value={form.report_header} onChange={(event) => setForm((current) => ({ ...current, report_header: event.target.value }))} className={inputClass} /></label>
    </FieldGroup>
    {!readOnly && <FormActions saving={saving} label="Save company details" />}
  </fieldset></form>;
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
  return <div className="grid gap-5 p-5">
    <div className="flex flex-wrap items-center gap-4">
      <span className="grid size-16 shrink-0 place-items-center rounded-full bg-[#173b63] text-xl font-bold text-white">{initials}</span>
      <div className="min-w-0">
        <strong className="block text-lg text-slate-900">{user?.full_name || user?.email || "Signed-in user"}</strong>
        <span className="flex items-center gap-1.5 break-all text-sm text-slate-600"><Mail size={14} className="shrink-0" />{user?.email ?? "—"}</span>
        <span className="mt-1 block text-sm text-slate-600">{projectRole} on {projectLabel}</span>
      </div>
    </div>
    <form onSubmit={submit} className="grid max-w-3xl gap-4 rounded-xl border border-slate-200 p-5">
      <strong className="flex items-center gap-2 text-base text-slate-900"><KeyRound size={18} />Change my password</strong>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={labelClass}><span>Current password<Req /></span><input type="password" required autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}><span>New password<Req /></span><input type="password" required minLength={10} maxLength={200} autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} className={inputClass} /></label>
        <label className={labelClass}><span>New password again<Req /></span><input type="password" required autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} className={inputClass} /></label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving || mismatch} className={primaryButtonClass}>{saving ? "Saving…" : "Change password"}</button>
        <small className={`text-sm ${mismatch ? "text-red-700" : "text-slate-600"}`}>{mismatch ? "The two new passwords are not the same." : "At least 10 characters."}</small>
      </div>
    </form>
  </div>;
}

const userStatus = (user: CompanyUser) => !user.is_active ? "Cannot sign in" : user.locked_until && new Date(user.locked_until) > new Date() ? "Locked" : "Active";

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
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [editing, setEditing] = useState<CompanyUser | null>(null);
  const isMe = (value: string) => Boolean(currentEmail) && value.toLowerCase() === currentEmail?.toLowerCase();
  const shown = users.filter((user) => (!statusFilter || userStatus(user) === statusFilter) && `${user.full_name ?? ""} ${user.email}`.toLowerCase().includes(search.toLowerCase()));
  const count = (status: string) => users.filter((user) => userStatus(user) === status).length;

  useEffect(() => {
    if (users.length === 0) void onLoad();
  }, []);

  if (creating) return <div className="p-4"><CreateUserDialog roles={roles} projects={projects} jobRoles={jobRoles} defaultProjectId={defaultProjectId} onClose={() => setCreating(false)} onCreate={async (input) => { const ok = await onCreate(input); if (ok) setCreating(false); return ok; }} /></div>;
  if (editing) return <div className="p-4"><EditUserDialog user={editing} roles={roles} self={isMe(editing.email)} onClose={() => setEditing(null)} onUpdate={onUpdate} onResetPassword={onResetPassword} /></div>;

  return <>
    <div className="grid gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search name or email" />
        <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}><Plus size={18} />Make a login</button>
      </div>
      <FilterChips value={statusFilter} onChange={setStatusFilter} options={[{ value: "", label: "Everyone", count: users.length }, ...["Active", "Locked", "Cannot sign in"].map((value) => ({ value, label: value, count: count(value) })).filter((option) => option.count > 0)]} />
    </div>
    <RowsTable rows={shown} onEdit={setEditing} empty={search || statusFilter ? "Nobody matches." : "Loading…"} columns={[
      { label: "Name", render: (user) => <span className="inline-flex flex-wrap items-center gap-2 font-semibold text-slate-900">{user.full_name || "No name"}{isMe(user.email) && <Pill tone="blue">You</Pill>}</span> },
      { label: "Email", render: (user) => <span className="break-all">{user.email}</span> },
      { label: "Company role", render: (user) => user.company_roles[0]?.name ?? "Member" },
      { label: "Projects", render: (user) => user.company_roles[0]?.key === "company_admin" ? "All projects" : user.projects.length === 0 ? <span className="text-slate-500">None yet</span> : user.projects.map((item) => `${item.project_name} (${item.role_name ?? "Member"})`).join(", ") },
      { label: "Status", render: (user) => <Pill tone={userStatus(user) === "Active" ? "green" : userStatus(user) === "Locked" ? "amber" : undefined}>{userStatus(user)}</Pill> }
    ]} />
  </>;
}

function CreateUserDialog({ roles, projects, jobRoles, defaultProjectId, onClose, onCreate }: {
  roles: CompanyRole[];
  projects: ModulePageProps["projects"];
  jobRoles: JobRole[];
  defaultProjectId: string;
  onClose: () => void;
  onCreate: (input: { email: string; full_name: string; password: string; role_key: string; project_id?: string; project_role_key?: string }) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ email: "", full_name: "", password: "", role_key: "member", project_id: defaultProjectId, project_role_key: "site_engineer" });
  const [busy, setBusy] = useState(false);
  const roleOptions = jobRoles.length ? jobRoles : Object.keys(jobDuties).filter((key) => key !== "company_admin").map((key) => ({ id: key, key, name: key.replaceAll("_", " ") }));
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const duties = jobDuties[form.project_role_key];
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await onCreate({ email: form.email.trim(), full_name: form.full_name.trim(), password: form.password, role_key: form.role_key, ...(form.project_id ? { project_id: form.project_id, project_role_key: form.project_role_key } : {}) });
    setBusy(false);
  }
  return <Dialog inline title="Make a login for someone" onClose={onClose} onSubmit={submit} submitLabel="Make login" busy={busy}>
    <FormTabs tabs={[
    { label: "Login", required: true, content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Full name<Req /></span><input required value={form.full_name} onChange={(event) => set("full_name")(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}><span>Email address<Req /></span><input type="email" required value={form.email} onChange={(event) => set("email")(event.target.value)} className={inputClass} /></label>
      <label className={`${labelClass} sm:col-span-2`}><span>First password<Req /></span><input type="text" required minLength={10} maxLength={200} autoComplete="off" value={form.password} onChange={(event) => set("password")(event.target.value)} className={inputClass} />
        <span className="font-normal text-slate-600">At least 10 characters. Give it to them; they can change it in Settings.</span></label>
    </div> },
    { label: "Project and job", hint: "Put them straight onto a project so they can start work.", content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Put on project<Select value={form.project_id} onChange={set("project_id")} options={projects.map((project) => ({ value: project.id, label: project.name }))} placeholder="Not now" /></label>
      <label className={labelClass}>Job on that project<Select value={form.project_role_key} disabled={!form.project_id} onChange={set("project_role_key")} options={roleOptions.map((role) => ({ value: role.key, label: role.name }))} /></label>
      {form.project_id && duties && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700 sm:col-span-2"><strong>Does:</strong> {duties.does} <strong>Approves:</strong> {duties.approves}</p>}
    </div> },
    { label: "Company role", content: <div className="grid gap-4">
      <label className={labelClass}>Company role<Select value={form.role_key} onChange={set("role_key")} options={[{ value: "member", label: "Member — sees only the projects they are put on" }, ...roles.map((role) => ({ value: role.key, label: role.name }))]} />
        <span className="font-normal text-slate-600">A company admin sees and manages every project.</span></label>
    </div> }
    ]} />
  </Dialog>;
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
    if (Object.keys(changes).length) ok = await onUpdate(user.id, changes, `${user.full_name || user.email} saved.`);
    if (ok && password) ok = await onResetPassword(user.id, password);
    setBusy(false);
    if (ok) onClose();
  }
  return <Dialog inline title={`Change ${user.full_name || user.email}`} onClose={onClose} onSubmit={submit} submitLabel="Save" busy={busy} error={error}>
    {self && <Hint>This is your own login. You can change your name, but not your own role or whether you can sign in. Another company admin has to do that.</Hint>}
    <FormTabs tabs={[
    { label: "Login", required: true, content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Full name<Req /></span><input required value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClass} /></label>
      <label className={labelClass}>Email address<input value={user.email} disabled className={inputClass} /></label>
      <label className={labelClass}>Can they sign in?<Select value={active ? "active" : "inactive"} disabled={self} onChange={(value) => setActive(value === "active")} options={[{ value: "active", label: "Yes" }, { value: "inactive", label: "No — stop this login" }]} /></label>
    </div> },
    { label: "Company role and password", content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>Company role<Select value={roleKey} disabled={self} onChange={setRoleKey} options={[{ value: "member", label: "Member" }, ...roles.map((role) => ({ value: role.key, label: role.name }))]} />
        <span className="font-normal text-slate-600">A company admin sees and manages every project. A member sees only the projects they are put on.</span></label>
      <label className={`${labelClass} sm:col-span-2`}>Give them a new password<input type="text" autoComplete="off" maxLength={200} placeholder="Leave empty to keep their password" value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} />
        <span className="font-normal text-slate-600">At least 10 characters. Their other devices are signed out.</span></label>
    </div> }
    ]} />
  </Dialog>;
}

function UsersTab({ projectId, memberships, roles, currentEmail, onAdd, onChangeRole, onRemove }: {
  projectId: string;
  currentEmail?: string;
  memberships: ProjectMembership[];
  roles: JobRole[];
  onAdd: (email: string, roleKey: string) => Promise<boolean>;
  onChangeRole: (membership: ProjectMembership, roleKey: string) => Promise<boolean>;
  onRemove: (membership: ProjectMembership) => Promise<boolean>;
}) {
  const [people, setPeople] = useState<Array<{ id: string; email: string; full_name: string }>>([]);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ProjectMembership | null>(null);
  const isMe = (value: string) => Boolean(currentEmail) && value.toLowerCase() === currentEmail?.toLowerCase();
  const shown = memberships.filter((membership) => `${membership.user.full_name ?? ""} ${membership.user.email} ${membership.role_name ?? membership.role ?? ""}`.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    let cancelled = false;
    api.listProjectPeople(projectId).then((value) => { if (!cancelled) setPeople(value); }).catch(() => { if (!cancelled) setPeople([]); });
    return () => { cancelled = true; };
  }, [projectId, memberships.length]);

  if (adding) return <div className="p-4"><AddMemberDialog people={people} roles={roles} onClose={() => setAdding(false)} onAdd={async (email, role) => { const ok = await onAdd(email, role); if (ok) setAdding(false); return ok; }} /></div>;
  if (editing) return <div className="p-4"><EditMemberDialog membership={editing} roles={roles} onClose={() => setEditing(null)} onSave={onChangeRole} onRemove={async () => { if (await onRemove(editing)) setEditing(null); }} /></div>;

  return <>
    <div className="flex flex-wrap items-center gap-2 p-4">
      <SearchToolbar value={search} onChange={setSearch} placeholder="Search name, email or job" />
      <button type="button" onClick={() => setAdding(true)} className={primaryButtonClass}><Plus size={18} />Add a person</button>
    </div>
    <RowsTable rows={shown} onEdit={setEditing} canEdit={(membership) => !isMe(membership.user.email)} empty={search ? "Nobody matches." : "Nobody is on this project yet."} columns={[
      { label: "Name", render: (membership) => <span className="inline-flex flex-wrap items-center gap-2 font-semibold text-slate-900">{membership.user.full_name || "No name"}{isMe(membership.user.email) && <Pill tone="blue">You</Pill>}</span> },
      { label: "Email", render: (membership) => <span className="break-all">{membership.user.email}</span> },
      { label: "Job on this project", render: (membership) => membership.role_key ? (membership.role_name ?? membership.role_key) : <Pill tone="amber">Old role — choose a job</Pill> }
    ]} />
  </>;
}

function AddMemberDialog({ people, roles, onClose, onAdd }: { people: Array<{ id: string; email: string; full_name: string }>; roles: JobRole[]; onClose: () => void; onAdd: (email: string, role: string) => Promise<boolean> }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("site_engineer");
  const [busy, setBusy] = useState(false);
  const duties = jobDuties[role];
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await onAdd(email.trim(), role);
    setBusy(false);
  }
  return <Dialog inline title="Add a person to this project" onClose={onClose} onSubmit={submit} submitLabel="Add to project" busy={busy}>
    <div className="grid gap-4">
      <label className={labelClass}><span>Who?<Req /></span><input type="email" required list="project-people" placeholder="Type their name or email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /><datalist id="project-people">{people.map((person) => <option key={person.id} value={person.email}>{person.full_name || person.email}</option>)}</datalist>
        <span className="font-normal text-slate-600">They need a login first. Company admins make logins under "User logins".</span></label>
      <label className={labelClass}>Their job on this project<Select value={role} onChange={setRole} options={roles.map((item) => ({ value: item.key, label: item.name }))} /></label>
      {duties && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><strong>Does:</strong> {duties.does}<br /><strong>Approves:</strong> {duties.approves}</p>}
    </div>
  </Dialog>;
}

function EditMemberDialog({ membership, roles, onClose, onSave, onRemove }: {
  membership: ProjectMembership;
  roles: JobRole[];
  onClose: () => void;
  onSave: (membership: ProjectMembership, roleKey: string) => Promise<boolean>;
  onRemove: () => Promise<void>;
}) {
  const [role, setRole] = useState(membership.role_key ?? roles[0]?.key ?? "");
  const [busy, setBusy] = useState(false);
  const duties = jobDuties[role];
  const name = membership.user.full_name || membership.user.email;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (role === membership.role_key) { onClose(); return; }
    setBusy(true);
    const ok = await onSave(membership, role);
    setBusy(false);
    if (ok) onClose();
  }
  return <Dialog inline title={`${name} on this project`} onClose={onClose} onSubmit={submit} submitLabel="Save" busy={busy}>
    <div className="grid gap-4">
      <p className="text-sm text-slate-600">{membership.user.email}</p>
      <label className={labelClass}><span>Job on this project<Req /></span><select required value={role} onChange={(event) => setRole(event.target.value)} className={inputClass}>{!membership.role_key && <option value="">{membership.role} (old role — choose a job)</option>}{roles.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}</select></label>
      {duties && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><strong>Does:</strong> {duties.does}<br /><strong>Approves:</strong> {duties.approves}</p>}
      <div><button type="button" className={dangerButtonClass} disabled={busy} onClick={() => { if (window.confirm(`Take ${name} off this project? Their login stays.`)) void onRemove(); }}>Take off this project</button></div>
    </div>
  </Dialog>;
}

function RolesTab({ roles, memberships, showCounts }: { roles: JobRole[]; memberships: ProjectMembership[]; showCounts: boolean }) {
  const list = roles.length ? roles : Object.keys(jobDuties).map((key) => ({ id: key, key, name: key.replaceAll("_", " ") }));
  return <>
    <p className="p-4 text-sm text-slate-600">What each job does and what it can approve. Each person's job is set in "Project team".</p>
    <RowsTable rows={list} columns={[
      { label: "Job", render: (item) => <span className="font-semibold capitalize text-slate-900">{item.name}{showCounts ? <span className="ml-2 font-normal normal-case text-slate-500">({memberships.filter((membership) => membership.role_key === item.key).length} on this project)</span> : null}</span> },
      { label: "Does", render: (item) => jobDuties[item.key]?.does ?? "Custom job." },
      { label: "Approves", render: (item) => jobDuties[item.key]?.approves ?? "—" }
    ]} />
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

  async function save(input: SequenceTemplateInput) {
    const current = editing;
    return run(async () => {
      const saved = current && current !== "new" ? await api.updateSequenceTemplate(current.id, input) : await api.createSequenceTemplate(input);
      setTemplates((list) => [...(list ?? []).filter((item) => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setEditing(null);
    }, `Sequence "${input.name}" saved.`);
  }

  async function remove(template: SequenceTemplate) {
    if (!window.confirm(`Delete the sequence "${template.name}"? Activities already made from it are not changed.`)) return;
    await run(async () => {
      await api.deleteSequenceTemplate(template.id);
      setTemplates((list) => (list ?? []).filter((item) => item.id !== template.id));
      setEditing(null);
    }, `Sequence "${template.name}" deleted.`);
  }

  if (editing) return <div className="p-4"><SequenceDialog template={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSave={save} onDelete={editing !== "new" ? () => void remove(editing) : undefined} /></div>;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <p className="max-w-2xl text-sm text-slate-600">The usual order of steps for a type of work, e.g. rebar → formwork → pour → cure → strip. Use one on a work package to add all its activities, in order, in one go.</p>
      {!readOnly && <button type="button" className={primaryButtonClass} onClick={() => setEditing("new")}><Plus size={18} />New sequence</button>}
    </div>
    <RowsTable rows={templates ?? []} onEdit={readOnly ? undefined : setEditing} empty={templates === null ? "Loading…" : readOnly ? "No sequences yet. A company admin can add them here." : "No sequences yet. Add the first one."} columns={[
      { label: "Sequence", render: (template) => <span className="grid"><strong className="text-slate-900">{template.name}</strong>{template.description && <small className="font-normal text-slate-600">{template.description}</small>}</span> },
      { label: "Steps", render: (template) => <span className="text-sm text-slate-700">{template.steps.map((step, index) => <span key={index}>{index > 0 && <span className="px-1 text-slate-500">{step.link_type === "SS" ? "⇉" : "→"}{step.lag_days > 0 ? ` wait ${step.lag_days} d →` : ""}</span>}{step.title}</span>)}</span> },
      { label: "Last changed", render: (template) => `${new Date(template.updated_at).toLocaleDateString()}${template.updated_by_name ? ` by ${template.updated_by_name}` : ""}` }
    ]} />
  </>;
}

function SequenceDialog({ template, onClose, onSave, onDelete }: { template: SequenceTemplate | null; onClose: () => void; onSave: (input: SequenceTemplateInput) => Promise<boolean>; onDelete?: () => void }) {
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
  const iconButton = "grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30";
  return <Dialog inline wide title={template ? `Change ${template.name}` : "New work sequence"} onClose={onClose} onSubmit={submit} busy={busy} submitLabel="Save sequence">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Name<Req /></span><input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. RC column" className={inputClass} /></label>
      <label className={labelClass}>Description<input maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} className={inputClass} /></label>
    </div>
    <ol className="grid gap-3">{steps.map((step, index) => <li key={index} className="grid gap-3 rounded-xl border border-slate-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <strong className="text-sm text-slate-900">Step {index + 1}</strong>
        <span className="flex gap-1">
          <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)} className={iconButton}><ArrowUp size={18} /></button>
          <button type="button" aria-label="Move down" disabled={index === steps.length - 1} onClick={() => move(index, 1)} className={iconButton}><ArrowDown size={18} /></button>
          <button type="button" aria-label="Remove step" disabled={steps.length === 1} onClick={() => setSteps((list) => list.filter((_, at) => at !== index))} className={`${iconButton} text-red-600 hover:bg-red-50`}><Trash2 size={18} /></button>
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
        <label className={labelClass}><span>What is done<Req /></span><input required maxLength={200} value={step.title} onChange={(event) => change(index, { title: event.target.value })} placeholder="e.g. Fix rebar" className={inputClass} /></label>
        <label className={labelClass}><span>Days<Req /></span><input required type="number" min={0} max={3650} value={step.duration_days} onChange={(event) => change(index, { duration_days: Number(event.target.value) })} className={inputClass} /></label>
      </div>
      {index > 0 && <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
        <label className={labelClass}>Starts when the step before…<select value={step.link_type} onChange={(event) => change(index, { link_type: event.target.value as SequenceStep["link_type"] })} className={inputClass}><option value="FS">…is finished</option><option value="SS">…has started</option></select></label>
        <label className={labelClass}>Then wait, in working days<input type="number" min={0} max={365} value={step.lag_days} onChange={(event) => change(index, { lag_days: Number(event.target.value) })} className={inputClass} /></label>
      </div>}
      <label className={labelClass}>Check before it can start<input maxLength={300} value={step.hold ?? ""} onChange={(event) => change(index, { hold: event.target.value })} placeholder="e.g. Rebar inspection" className={inputClass} /></label>
    </li>)}</ol>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" onClick={() => setSteps((list) => [...list, blankStep()])} className={secondaryButtonClass}><Plus size={16} />Add a step</button>
      {onDelete && <button type="button" onClick={onDelete} className={dangerButtonClass}>Delete this sequence</button>}
    </div>
    <p className="text-sm text-slate-600">"Then wait" is time after the step before, e.g. 7 days of curing before stripping. A check is an inspection or approval that must be cleared before the step can start.</p>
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
  return <form onSubmit={submit} className="grid max-w-3xl gap-5 p-5"><fieldset disabled={readOnly || saving} className="contents">
    {readOnly && <Hint>Only the project manager can change these.</Hint>}
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={`${labelClass} sm:col-span-2`}><span>Project name<Req /></span><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={inputClass} /></label>
      <label className={labelClass}><span>Currency<Req /></span><input required maxLength={3} value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })} placeholder="e.g. LKR" className={inputClass} /></label>
      <label className={labelClass}><span>Time zone<Req /></span><input required value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} placeholder="e.g. Asia/Colombo" className={inputClass} /></label>
    </div>
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-semibold text-slate-700">Which days does the site work?</legend>
      <div className="flex flex-wrap gap-2">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, index) => {
        const on = form.work_days.includes(index + 1);
        return <label key={name} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${on ? "border-[#173b63] bg-[#e8eef6] text-[#173b63]" : "border-slate-300 text-slate-600"}`}>
          <input type="checkbox" className="size-4" checked={on} onChange={(event) => {
            const next = event.target.checked ? [...form.work_days, index + 1].sort() : form.work_days.filter((value) => value !== index + 1);
            if (next.length > 0) setForm({ ...form, work_days: next });
          }} />{name}
        </label>;
      })}</div>
      <span className="text-sm text-slate-600">Activity durations only count these days.</span>
    </fieldset>
    <label className={labelClass}>Notes<textarea rows={4} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className={inputClass} /></label>
    <FieldGroup title="Planning rules" hint="Usually left as they are.">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}><span>Extra days added to material delivery time<Req /></span><input required type="number" min={0} max={60} value={form.material_buffer_days} onChange={(event) => setForm({ ...form, material_buffer_days: Number(event.target.value) })} className={inputClass} />
          <span className="font-normal text-slate-600">A safety margin used when working out the last day to order.</span></label>
        <label className={labelClass}><span>Most levels in the work breakdown<Req /></span><input required type="number" min={1} max={10} value={form.wbs_max_depth} onChange={(event) => setForm({ ...form, wbs_max_depth: Number(event.target.value) })} className={inputClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>How package progress adds up to the phase<Select value={form.progress_method} onChange={(value) => setForm({ ...form, progress_method: value as ProgressMethod })} options={(Object.keys(PROGRESS_METHOD_LABELS) as ProgressMethod[]).map((value) => ({ value, label: PROGRESS_METHOD_LABELS[value] }))} />
          <span className="font-normal text-slate-600">Where a value is missing, planned duration is used.</span></label>
      </div>
    </FieldGroup>
    {!readOnly && <FormActions saving={saving} label="Save project details" />}
  </fieldset></form>;
}
