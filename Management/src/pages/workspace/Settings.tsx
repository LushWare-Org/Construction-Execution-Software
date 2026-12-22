import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Building2, CalendarDays, Package, Truck, ChevronDown, ChevronRight, Copy, Eye, History, KeyRound, ListChecks, ListOrdered, Mail, Plus, RotateCcw, ShieldCheck, SlidersHorizontal, Trash2, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { api, type CompanyResourceRecord, type CompanyRole, type CompanySettings, type CompanyUser, type JobChange, type JobSetup, type ProcurementOwners, type ProgressMethod, type ProjectMembership, type ProjectSettings, type ProjectSettingsInput, type SequenceStep, type SequenceTemplate, type SequenceTemplateInput, PROGRESS_METHOD_LABELS } from "../../lib/api";
import { changePassword } from "../../lib/auth";
import { cache } from "../../lib/cache";
import {
  Dialog, Empty, FieldGroup, FilterChips, FormTabs, Hint, ModuleFrame, Notice, Req, Panel, Pill, RowsTable, SearchToolbar, Select, TabBar, dangerButtonClass, inputClass, labelClass,
  primaryButtonClass, rowButton, secondaryButtonClass, takeRemembered, useAction, useLoader } from "./modules/components";
import { canOpenModule, canSeeTab, featureCatalog, type FeatureAction, type FeaturePart, type FeatureTab } from "./modules/features";
import { moduleTitles } from "./modules/moduleRoutes";
import type { ModuleName, ModulePageProps } from "./modules/types";

type JobRole = { id: string; key: string; name: string };
interface MenuItem { key: string; label: string; icon: LucideIcon; show: boolean }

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

export function Settings({ projectLabel, projects, selectedProjectId, settingsTab, settingsRequest, user, access, can, previewJob, onPreviewJob }: ModulePageProps) {
  const settingsTabs = featureCatalog.find((page) => page.module === "Settings")!.tabs;
  const tabOn = (key: string) => { const item = settingsTabs.find((entry) => entry.key === key); return !access || !item || canSeeTab(item, can); };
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
    { key: "Profile", label: "My profile", icon: UserRound, show: true },
    { key: "Project configuration", label: "Project details", icon: SlidersHorizontal, show: Boolean(selectedProjectId) && tabOn("Project configuration") },
    { key: "Project team", label: "Project team", icon: UsersRound, show: Boolean(selectedProjectId) && canManage },
    { key: "Roles & permissions", label: "Who does what", icon: ShieldCheck, show: tabOn("Roles & permissions") },
    { key: "Company", label: "Company details", icon: Building2, show: canManageCompany },
    { key: "Users", label: "Company logins", icon: KeyRound, show: canManageCompany },
    { key: "Jobs", label: "Jobs & permissions", icon: ListChecks, show: canManageCompany },
    { key: "Work sequences", label: "Work templates", icon: ListOrdered, show: tabOn("Work sequences") }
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
    <div className="grid gap-4">
      <section className="rounded-xl border border-slate-200 bg-white"><TabBar tabs={visible.map((item) => item.label)} active={current.label} onChange={(label) => { const next = visible.find((item) => item.label === label); if (next) selectTab(next.key); }} /></section>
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
            }, "Password changed. Their other devices have been signed out.")}
            onSaveProjects={(target, changes) => run(async () => {
              for (const change of changes) {
                if (!change.role_key) { if (change.membership_id) await api.deleteProjectMembership(change.project_id, change.membership_id); }
                else if (change.membership_id) await api.updateProjectMembership(change.project_id, change.membership_id, change.role_key);
                else await api.addProjectMembership(change.project_id, { user_id: target.id, role_key: change.role_key });
              }
              setCompanyUsers(await api.listCompanyUsers());
              if (changes.some((change) => change.project_id === selectedProjectId)) setMemberships(await api.listProjectMemberships(selectedProjectId));
            }, `Projects saved for ${target.full_name || target.email}.`)} />}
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
          {tab === "Jobs" && <JobsTab hasProject={Boolean(selectedProjectId)} previewing={previewJob ?? null} onPreview={onPreviewJob} onJobsChanged={() => { if (selectedProjectId) api.listProjectRoles(selectedProjectId).then(setJobRoles).catch(() => undefined); }} />}
          {tab === "Roles & permissions" && <RolesTab roles={jobRoles} memberships={memberships} showCounts={canManage} />}
          {tab === "Project configuration" && needsProject(settings && <ConfigurationTab key={settings.project_id} projectId={selectedProjectId} settings={settings} readOnly={!canManage} isAdmin={canManageCompany}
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

type ProjectChange = { project_id: string; membership_id?: string; role_key: string | null };

function CompanyUsersTab({ users, roles, projects, jobRoles, defaultProjectId, currentEmail, onLoad, onCreate, onUpdate, onResetPassword, onSaveProjects }: {
  users: CompanyUser[];
  currentEmail?: string;
  roles: CompanyRole[];
  projects: ModulePageProps["projects"];
  jobRoles: JobRole[];
  defaultProjectId: string;
  onLoad: () => Promise<boolean>;
  onCreate: (input: NewLogin) => Promise<boolean>;
  onUpdate: (id: string, input: { full_name?: string; is_active?: boolean; role_key?: string }, success: string) => Promise<boolean>;
  onResetPassword: (id: string, password: string) => Promise<boolean>;
  onSaveProjects: (user: CompanyUser, changes: ProjectChange[]) => Promise<boolean>;
}) {
  const [preset] = useState(() => takeRemembered("logins.newFor"));
  const [creating, setCreating] = useState(Boolean(preset));
  const [linking, setLinking] = useState<CompanyUser[] | null>(null);
  const people = useLoader(() => api.listCompanyResources("workers"), [], [] as CompanyResourceRecord[]);
  const linked = new Set(users.map((user) => user.person?.worker_id).filter(Boolean));
  const free = people.data.filter((person) => person.active !== false && !linked.has(person.id));
  const unlinked = users.filter((user) => !user.person);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [editing, setEditing] = useState<CompanyUser | null>(null);
  const isMe = (value: string) => Boolean(currentEmail) && value.toLowerCase() === currentEmail?.toLowerCase();
  const shown = users.filter((user) => (!statusFilter || userStatus(user) === statusFilter) && `${user.full_name ?? ""} ${user.email}`.toLowerCase().includes(search.toLowerCase()));
  const count = (status: string) => users.filter((user) => userStatus(user) === status).length;

  useEffect(() => {
    if (users.length === 0) void onLoad();
  }, []);

  if (creating) return <div className="p-4"><CreateUserDialog roles={roles} projects={projects} jobRoles={jobRoles} defaultProjectId={defaultProjectId} people={free} presetPerson={preset ?? ""} onClose={() => setCreating(false)} onCreate={async (input) => { const ok = await onCreate(input); if (ok) setCreating(false); return ok; }} /></div>;
  if (linking) return <div className="p-4"><LinkPeopleDialog users={linking} people={free} allPeople={people.data} onClose={() => setLinking(null)} onChanged={() => { void onLoad(); void people.reload(); }} /></div>;
  if (editing) return <div className="p-4"><EditUserDialog user={editing} roles={roles} projects={projects} jobRoles={jobRoles} self={isMe(editing.email)} onClose={() => setEditing(null)} onUpdate={onUpdate} onResetPassword={onResetPassword} onSaveProjects={onSaveProjects} /></div>;

  return <>
    <div className="grid gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchToolbar value={search} onChange={setSearch} placeholder="Search name or email" />
        <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}><Plus size={18} />Make a login</button>
      </div>
      {users.length > 0 && unlinked.length > 0 && <Hint>{unlinked.length === 1 && isMe(unlinked[0].email) ? "Your login is" : `${unlinked.length} login${unlinked.length === 1 ? " is" : "s are"}`} not linked to a person in Company lists → People yet, so {unlinked.length === 1 ? "it does" : "they do"} not show in the People list. <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => setLinking(unlinked)}>Fix now →</button></Hint>}
      <FilterChips value={statusFilter} onChange={setStatusFilter} options={[{ value: "", label: "Everyone", count: users.length }, ...["Active", "Locked", "Cannot sign in"].map((value) => ({ value, label: value, count: count(value) })).filter((option) => option.count > 0)]} />
    </div>
    <RowsTable rows={shown} onEdit={setEditing} empty={search || statusFilter ? "Nobody matches." : "Loading…"} columns={[
      { label: "Name", render: (user) => <span className="inline-flex flex-wrap items-center gap-2 font-semibold text-slate-900">{user.full_name || "No name"}{isMe(user.email) && <Pill tone="blue">You</Pill>}</span> },
      { label: "Email", render: (user) => <span className="break-all">{user.email}</span> },
      { label: "Person", render: (user) => user.person ? `${user.person.employee_no} — ${user.person.name}` : <button type="button" className={rowButton()} onClick={(event) => { event.stopPropagation(); setLinking([user]); }}>Link to a person</button> },
      { label: "Company role", render: (user) => user.company_roles[0]?.name ?? "Member" },
      { label: "Projects", render: (user) => user.company_roles[0]?.key === "company_admin" ? "All projects" : user.projects.length === 0 ? <span className="text-slate-500">None yet</span> : user.projects.map((item) => `${item.project_name} (${item.role_name ?? "Member"})`).join(", ") },
      { label: "Status", render: (user) => <Pill tone={userStatus(user) === "Active" ? "green" : userStatus(user) === "Locked" ? "amber" : undefined}>{userStatus(user)}</Pill> }
    ]} />
  </>;
}

type NewLogin = { email: string; full_name: string; password: string; role_key: string; project_id?: string; project_role_key?: string; worker_id?: string };

function CreateUserDialog({ roles, projects, jobRoles, defaultProjectId, people, presetPerson, onClose, onCreate }: {
  roles: CompanyRole[];
  projects: ModulePageProps["projects"];
  jobRoles: JobRole[];
  defaultProjectId: string;
  people: CompanyResourceRecord[];
  presetPerson: string;
  onClose: () => void;
  onCreate: (input: NewLogin) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ worker_id: presetPerson, email: "", password: "", role_key: "member", project_id: defaultProjectId, project_role_key: "site_engineer" });
  const person = people.find((item) => item.id === form.worker_id);
  const [busy, setBusy] = useState(false);
  const roleOptions = jobRoles.length ? jobRoles : Object.keys(jobDuties).filter((key) => key !== "company_admin").map((key) => ({ id: key, key, name: key.replaceAll("_", " ") }));
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const duties = jobDuties[form.project_role_key];
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await onCreate({ worker_id: form.worker_id, email: form.email.trim(), full_name: String(person?.name ?? ""), password: form.password, role_key: form.role_key, ...(form.project_id ? { project_id: form.project_id, project_role_key: form.project_role_key } : {}) });
    setBusy(false);
  }
  return <Dialog inline title="Make a login for someone" onClose={onClose} onSubmit={submit} submitLabel="Make login" busy={busy}>
    <FormTabs tabs={[
    { label: "Login", required: true, content: <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}><span>Which person?<Req /></span><Select required value={form.worker_id} onChange={set("worker_id")} options={people.map((item) => ({ value: item.id, label: `${String(item.employee_no)} — ${String(item.name)}` }))} placeholder="Choose from Company lists → People…" />
        <span className="font-normal text-slate-600">Only company staff get logins. Not in the list? Add them in Company lists → People first.</span></label>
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

const sameName = (a: string, b: string) => { const clean = (value: string) => value.toLowerCase().replace(/[^a-z]/g, ""); return clean(a) !== "" && clean(a) === clean(b); };

function nextEmployeeNumbers(people: CompanyResourceRecord[], count: number) {
  let best = { prefix: "E-", value: 0, width: 3 };
  for (const person of people) {
    const match = /^(.*?)(\d+)$/.exec(String(person.employee_no ?? "").trim());
    if (match && Number(match[2]) > best.value) best = { prefix: match[1], value: Number(match[2]), width: match[2].length };
  }
  return Array.from({ length: count }, (_, index) => `${best.prefix}${String(best.value + index + 1).padStart(best.width, "0")}`);
}

function LinkPeopleDialog({ users, people, allPeople, onClose, onChanged }: { users: CompanyUser[]; people: CompanyResourceRecord[]; allPeople: CompanyResourceRecord[]; onClose: () => void; onChanged: () => void }) {
  const trades = useLoader(() => api.listCompanyResources("trades"), [], [] as CompanyResourceRecord[]);
  const suggest = (user: CompanyUser) => {
    const matches = people.filter((person) => sameName(String(person.name), user.full_name || user.email.split("@")[0]));
    return matches.length === 1 ? matches[0].id : matches.length > 1 ? "" : "new";
  };
  const [choice, setChoice] = useState<Record<string, string>>(() => Object.fromEntries(users.map((user) => [user.id, suggest(user)])));
  const [fresh, setFresh] = useState<Record<string, { employee_no: string; trade_id: string }>>(() => {
    const numbers = nextEmployeeNumbers(allPeople, users.length);
    return Object.fromEntries(users.map((user, index) => [user.id, { employee_no: numbers[index], trade_id: "" }]));
  });
  const [done, setDone] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const tradeFor = (user: CompanyUser) => {
    const jobs = [...new Set(user.projects.map((item) => item.role_name ?? "").filter(Boolean))];
    const matches = jobs.length === 1 ? trades.data.filter((trade) => sameName(String(trade.name), jobs[0])) : [];
    return matches.length === 1 ? matches[0].id : "";
  };
  const taken = new Set(Object.entries(choice).filter(([id, value]) => value && value !== "new" && !done.has(id)).map(([, value]) => value));
  async function link(user: CompanyUser) {
    const picked = choice[user.id];
    setBusy(user.id); setError(null);
    try {
      let workerId = picked;
      if (picked === "new") {
        const details = fresh[user.id] ?? { employee_no: "", trade_id: "" };
        const tradeId = details.trade_id || tradeFor(user);
        if (!details.employee_no.trim()) throw new Error("Type an employee number for the new person.");
        const created = await api.createCompanyResource("workers", { employee_no: details.employee_no.trim(), name: user.full_name || user.email, trade_id: tradeId || null, employment_type: "Employee", active: true });
        workerId = created.id;
      }
      await api.linkLoginToPerson(user.id, workerId);
      setDone((current) => new Set(current).add(user.id));
      onChanged();
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(null); }
  }
  return <Dialog inline title="Link logins to people" onClose={onClose} onSubmit={(event) => { event.preventDefault(); onClose(); }} submitLabel="Done">
    <p className="max-w-3xl text-sm text-slate-600">Each login belongs to one person in Company lists → People. If a person with the same name is already there, they are chosen for you. If not, the login is added as a new person with the next employee number. Check it and press Link.</p>
    {error && <p className="text-sm font-semibold text-red-700">{error}</p>}
    <div className="grid gap-2">{users.map((user) => {
      const picked = choice[user.id] ?? "";
      const options = [...people.filter((person) => person.id === picked || !taken.has(person.id)).map((person) => ({ value: person.id, label: `${String(person.employee_no)} — ${String(person.name)}` })), { value: "new", label: `➕ Add ${user.full_name || "them"} as a new person` }];
      return <div key={user.id} className="grid items-end gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
        <span className="text-sm"><strong className="text-slate-900">{user.full_name || "No name"}</strong><small className="block break-all text-slate-600">{user.email}</small></span>
        {done.has(user.id) ? <Pill tone="green">Linked</Pill> : <div className="grid gap-2">
          <Select value={picked} onChange={(value) => setChoice((current) => ({ ...current, [user.id]: value }))} options={options} placeholder="Choose a person…" />
          {picked === "new" && <div className="grid gap-2 sm:grid-cols-2">
            <input aria-label="Employee no." placeholder="Employee no." value={fresh[user.id]?.employee_no ?? ""} onChange={(event) => setFresh((current) => ({ ...current, [user.id]: { employee_no: event.target.value, trade_id: current[user.id]?.trade_id ?? "" } }))} className={inputClass} />
            <Select value={fresh[user.id]?.trade_id || tradeFor(user)} onChange={(value) => setFresh((current) => ({ ...current, [user.id]: { employee_no: current[user.id]?.employee_no ?? "", trade_id: value } }))} options={trades.data.map((trade) => ({ value: trade.id, label: String(trade.name) }))} placeholder="Position / trade (optional)" />
          </div>}
        </div>}
        {!done.has(user.id) && <button type="button" disabled={!picked || busy !== null} className={rowButton()} onClick={() => void link(user)}>{busy === user.id ? "Linking…" : "Link"}</button>}
      </div>;
    })}</div>
  </Dialog>;
}

function EditUserDialog({ user, roles, projects, jobRoles, self, onClose, onUpdate, onResetPassword, onSaveProjects }: {
  user: CompanyUser;
  roles: CompanyRole[];
  projects: ModulePageProps["projects"];
  jobRoles: JobRole[];
  onSaveProjects: (user: CompanyUser, changes: ProjectChange[]) => Promise<boolean>;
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
  const startJobs = Object.fromEntries(user.projects.map((item) => [item.project_id, item.role_key ?? ""]));
  const [jobs, setJobs] = useState<Record<string, string>>(startJobs);
  const jobOptions = (jobRoles.length ? jobRoles : Object.keys(jobDuties).filter((key) => key !== "company_admin").map((key) => ({ id: key, key, name: key.replaceAll("_", " ") })))
    .map((role) => ({ value: role.key, label: role.name }));
  const isAdmin = roleKey === "company_admin";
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
    const projectChanges: ProjectChange[] = projects.filter((project) => (jobs[project.id] ?? "") !== (startJobs[project.id] ?? "")).map((project) => ({
      project_id: project.id,
      membership_id: user.projects.find((item) => item.project_id === project.id)?.membership_id,
      role_key: jobs[project.id] || null
    }));
    if (ok && projectChanges.length) ok = await onSaveProjects(user, projectChanges);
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
    { label: "Projects", hint: isAdmin ? undefined : "Pick a job to put them on a project. Pick \"Not on this project\" to take them off.", content: isAdmin
      ? <Hint>A company admin sees and manages every project, so there is nothing to choose here.</Hint>
      : <div className="grid gap-2">{projects.length === 0 ? <Empty>No projects yet.</Empty> : projects.map((project) => {
        const on = Boolean(jobs[project.id]);
        return <div key={project.id} className={`grid items-center gap-2 rounded-xl border px-3 py-2 sm:grid-cols-[minmax(0,1fr)_16rem] ${on ? "border-[#173b63]/25 bg-[#173b63]/[0.03]" : "border-slate-200"}`}>
          <span className="text-sm"><strong className="text-slate-900">{project.name}</strong>{project.status && project.status !== "active" && <small className="ml-2 text-xs capitalize text-slate-500">{project.status}</small>}</span>
          <Select value={jobs[project.id] ?? ""} onChange={(value) => setJobs((current) => ({ ...current, [project.id]: value }))} options={[{ value: "", label: "Not on this project" }, ...jobOptions]} />
        </div>;
      })}</div> },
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
      <p className="w-full text-sm text-slate-600">This is the same list as Company lists → On this project → People. Adding someone here also puts them on the project; taking them off here takes them off the project too.</p>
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
        <span className="font-normal text-slate-600">They need a login first. Company admins make logins under "Company logins".</span></label>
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
  const list = (roles.length ? roles : Object.keys(jobDuties).map((key) => ({ id: key, key, name: key.replaceAll("_", " ") })))
    .map((item) => ({ ...item, people: memberships.filter((membership) => membership.role_key === item.key) }))
    .sort((a, b) => Number(b.people.length > 0) - Number(a.people.length > 0));
  return <RowsTable rows={list} columns={[
    { label: "Job", render: (item) => <span className="font-semibold capitalize text-slate-900">{item.name}</span> },
    ...(showCounts ? [{ label: "People", render: (item: (typeof list)[number]) => item.people.length === 0 ? <span className="text-slate-400">Nobody</span> : <span className="flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-[#173b63]/10 px-2 py-0.5 text-xs font-semibold text-[#173b63]">{item.people.length}</span>
      {item.people.map((membership) => <span key={membership.id} title={membership.user.email} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{membership.user.full_name || membership.user.email}</span>)}
    </span> }] : []),
    { label: "Does", render: (item) => <span className="text-slate-600">{jobShort[item.key] ?? "Custom job."}</span> }
  ]} />;
}

const jobShort: Record<string, string> = {
  company_admin: "Sets up the company. Can do everything.",
  project_manager: "Runs the project and approves orders.",
  planner: "Plans the work and the schedule.",
  site_engineer: "Gives out work and approves daily reports.",
  foreman: "Fills in the crew's daily report.",
  qa_qc: "Checks quality and inspections.",
  procurement: "Orders materials from suppliers.",
  storekeeper: "Receives and issues stock.",
  cost_controller: "Watches the budget and spending.",
  viewer: "Looks only, changes nothing."
};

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

function ConfigurationTab({ projectId, settings, readOnly, isAdmin, onSave }: {
  projectId: string;
  settings: ProjectSettings;
  readOnly: boolean;
  isAdmin: boolean;
  onSave: (input: ProjectSettingsInput) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    name: settings.name, timezone: settings.timezone, currency: settings.currency, notes: settings.notes, wbs_max_depth: settings.wbs_max_depth ?? 5, work_days: settings.work_days ?? [1, 2, 3, 4, 5, 6], progress_method: settings.progress_method ?? "duration", material_buffer_days: settings.material_buffer_days ?? 3,
    approval_days: settings.approval_days ?? 2, quote_days: settings.quote_days ?? 3, escalate_pm_days: settings.escalate_pm_days ?? 2, escalate_director_days: settings.escalate_director_days ?? 5,
    procurement_owner_id: settings.procurement_owner_id ?? null, auto_draft_requisitions: settings.auto_draft_requisitions ?? true, receipt_tolerance_pct: settings.receipt_tolerance_pct ?? 0, po_approval_limit: settings.po_approval_limit ?? null,
    delivery_address: settings.delivery_address ?? "", delivery_hours: settings.delivery_hours ?? "", site_contact_name: settings.site_contact_name ?? "", site_contact_phone: settings.site_contact_phone ?? ""
  });
  const owners = useLoader(() => api.getProcurementOwners(projectId), [projectId], null as ProcurementOwners | null);
  const [section, setSection] = useState("general");
  const memberOptions = (owners.data?.members ?? []).map((member) => ({ value: member.user_id, label: member.role_name ? `${member.name} · ${member.role_name}` : member.name }));
  const number = (key: "approval_days" | "quote_days" | "escalate_pm_days" | "escalate_director_days" | "receipt_tolerance_pct") => (event: { target: { value: string } }) => setForm({ ...form, [key]: Number(event.target.value) });
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (form.escalate_director_days <= form.escalate_pm_days) return;
    setSaving(true);
    await onSave(form);
    setSaving(false);
  }
  const general = <>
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
    </fieldset>
    <label className={labelClass}>Notes<textarea rows={4} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className={inputClass} /></label>
  </>;
  const deliveries = <div className="grid gap-4 sm:grid-cols-2">
        <label className={`${labelClass} sm:col-span-2`}>Delivery address<textarea rows={2} value={form.delivery_address} onChange={(event) => setForm({ ...form, delivery_address: event.target.value })} placeholder="e.g. 45 Galle Rd, Colombo 03 — use Gate 2 (Duplication Rd side)" className={inputClass} /></label>
        <label className={labelClass}>Site contact<input value={form.site_contact_name} onChange={(event) => setForm({ ...form, site_contact_name: event.target.value })} placeholder="e.g. Kamal Perera" className={inputClass} /></label>
        <label className={labelClass}>Contact phone<input type="tel" value={form.site_contact_phone} onChange={(event) => setForm({ ...form, site_contact_phone: event.target.value })} placeholder="e.g. 077 123 4567" className={inputClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>Receiving hours<input value={form.delivery_hours} onChange={(event) => setForm({ ...form, delivery_hours: event.target.value })} placeholder="e.g. Mon–Sat 7am–5pm, no trucks after 6pm" className={inputClass} /></label>
      </div>;
  const planning = <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}><span>Extra days added to material delivery time<Req /></span><input required type="number" min={0} max={60} value={form.material_buffer_days} onChange={(event) => setForm({ ...form, material_buffer_days: Number(event.target.value) })} className={inputClass} /></label>
        <label className={labelClass}><span>Most levels in the work breakdown<Req /></span><input required type="number" min={1} max={10} value={form.wbs_max_depth} onChange={(event) => setForm({ ...form, wbs_max_depth: Number(event.target.value) })} className={inputClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>How package progress adds up to the phase<Select value={form.progress_method} onChange={(value) => setForm({ ...form, progress_method: value as ProgressMethod })} options={(Object.keys(PROGRESS_METHOD_LABELS) as ProgressMethod[]).map((value) => ({ value, label: PROGRESS_METHOD_LABELS[value] }))} /></label>
      </div>;
  const ordering = <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}><span>Days to get a request approved<Req /></span><input required type="number" min={0} max={30} value={form.approval_days} onChange={number("approval_days")} className={inputClass} /></label>
        <label className={labelClass}><span>Days to get prices and make the order<Req /></span><input required type="number" min={0} max={30} value={form.quote_days} onChange={number("quote_days")} className={inputClass} /></label>
        <label className={labelClass}><span>Tell the project manager after<Req /></span><span className="flex items-center gap-2"><input required type="number" min={1} max={30} value={form.escalate_pm_days} onChange={number("escalate_pm_days")} className={inputClass} /><span className="shrink-0 font-normal text-slate-600">days late</span></span></label>
        <label className={labelClass}><span>Tell the director after<Req /></span><span className="flex items-center gap-2"><input required type="number" min={2} max={60} value={form.escalate_director_days} onChange={number("escalate_director_days")} className={inputClass} /><span className="shrink-0 font-normal text-slate-600">days late</span></span>
          {form.escalate_director_days <= form.escalate_pm_days && <span className="font-normal text-rose-700">Must be more days than for the project manager.</span>}</label>
        <label className={labelClass}>Default buyer<Select value={form.procurement_owner_id ?? ""} onChange={(value) => setForm({ ...form, procurement_owner_id: value || null })} options={memberOptions} placeholder="No default buyer" /></label>
        <label className={labelClass}><span>Extra allowed on a delivery<Req /></span><span className="flex items-center gap-2"><input required type="number" min={0} max={50} value={form.receipt_tolerance_pct} onChange={number("receipt_tolerance_pct")} className={inputClass} /><span className="shrink-0 font-normal text-slate-600">% over the order</span></span></label>
        <label className={`${labelClass} sm:col-span-2`}>Project manager can approve orders up to
          <span className="flex items-center gap-2"><input type="number" min={0} step={1} disabled={!isAdmin} value={form.po_approval_limit ?? ""} onChange={(event) => setForm({ ...form, po_approval_limit: event.target.value === "" ? null : Math.round(Number(event.target.value)) })} placeholder="No limit" className={inputClass} />
            <span className="shrink-0 font-normal text-slate-600">{settings.currency}</span></span>
          <span className="font-normal text-slate-600">Bigger orders, and orders that go over budget, need a company admin.{isAdmin ? "" : " Only a company admin can change this."}</span></label>
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-800 sm:col-span-2"><input type="checkbox" className="size-5" checked={form.auto_draft_requisitions} onChange={(event) => setForm({ ...form, auto_draft_requisitions: event.target.checked })} />Draft requests automatically</label>
      </div>;
  const sections: Array<{ key: string; label: string; icon: LucideIcon; content: ReactNode }> = [
    { key: "general", label: "General", icon: SlidersHorizontal, content: general },
    { key: "deliveries", label: "Site deliveries", icon: Truck, content: deliveries },
    { key: "planning", label: "Planning", icon: CalendarDays, content: planning },
    { key: "ordering", label: "Material ordering", icon: Package, content: ordering },
    ...((owners.data?.categories.length ?? 0) > 0 ? [{ key: "buyers", label: "Buyers", icon: UsersRound, content: <CategoryBuyers projectId={projectId} readOnly={readOnly} owners={owners.data} memberOptions={memberOptions} onChanged={() => void owners.reload()} /> }] : [])
  ];
  const jumpToInvalid = (event: FormEvent<HTMLDivElement>) => {
    const key = (event.target as HTMLElement).closest<HTMLElement>("[data-section]")?.dataset.section;
    if (key && key !== section) setSection(key);
  };
  return <form onSubmit={submit} className="grid max-w-3xl gap-5 p-5"><fieldset disabled={readOnly || saving} className="contents">
    {readOnly && <Hint>Only the project manager can change these.</Hint>}
    <div className="flex flex-wrap gap-2">{sections.map(({ key, label, icon: Icon }) =>
      <button key={key} type="button" onClick={() => setSection(key)} className={key === section ? primaryButtonClass : secondaryButtonClass}><Icon size={16} />{label}</button>)}</div>
    <div className="contents" onInvalidCapture={jumpToInvalid}>{sections.map(({ key, content }) => <div key={key} data-section={key} hidden={key !== section} className="grid gap-4">{content}</div>)}</div>
    {!readOnly && section !== "buyers" && <FormActions saving={saving} label="Save project details" />}
  </fieldset></form>;
}

function CategoryBuyers({ projectId, readOnly, owners, memberOptions, onChanged }: { projectId: string; readOnly: boolean; owners: ProcurementOwners | null; memberOptions: Array<{ value: string; label: string }>; onChanged: () => void }) {
  const action = useAction();
  if (!owners || owners.categories.length === 0) return null;
  async function change(category: string, userId: string) {
    if (await action.run(() => api.setProcurementOwner(projectId, category, userId || null), userId ? `Buyer for ${category} saved.` : `${category} now uses the default buyer.`) !== undefined) onChanged();
  }
  return <>
    <div className="grid gap-1 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
      <p><strong>Who orders each type of material?</strong> That person gets the reminders and the draft requests for it. For example, Steel → the person who buys steel.</p>
      <p className="text-slate-600">Leave it as "Use the default buyer" to use the default buyer from Material ordering. Saved as soon as you choose.</p>
    </div>
    <Notice error={action.error} notice={action.notice} onClose={action.clear} />
    <div className="grid gap-3 sm:grid-cols-2">{owners.categories.map((row) => <label key={row.category} className={labelClass}>{row.category}
      <Select value={row.user_id ?? ""} disabled={readOnly || action.busy} onChange={(value) => void change(row.category, value)} options={memberOptions} placeholder="Use the default buyer" /></label>)}</div>
  </>;
}

const actionOrder: FeatureAction[] = ["view", "create", "edit", "delete", "approve"];
const actionLabels: Record<FeatureAction, string> = { view: "See", create: "Add", edit: "Change", delete: "Delete", approve: "Approve" };
type Level = "none" | "see" | "full";
const jobAreas: Array<{ name: string; modules: ModuleName[] }> = [
  { name: "Home", modules: ["Dashboard"] },
  { name: "Site", modules: ["Work Orders", "Daily Logs", "Quality & Inspections", "Site Coordination"] },
  { name: "Plan", modules: ["Planning & Schedule", "WBS & Work Packages"] },
  { name: "Materials", modules: ["Materials & Procurement"] },
  { name: "Money", modules: ["Cost Control", "Workforce", "Equipment"] },
  { name: "Reports", modules: ["Progress & Performance", "Reports"] },
  { name: "Setup", modules: ["Company & Project Setup", "Settings"] }
];
const levelHint: Record<Level | "mixed", string> = {
  none: "Hidden from menu",
  see: "Shows numbers, status, money and open work orders",
  full: "Shows everything, with Needs you and Start something",
  mixed: "Some boxes on — pick one to tidy up"
};
const levels: Array<[Level, string]> = [["none", "No access"], ["see", "See only"], ["full", "Full"]];
const jobPages = featureCatalog.map((page) => ({ ...page, tabs: page.tabs.map((item) => ({ ...item, parts: item.parts.filter((part) => !part.company) })) }));
const partHome = new Map<string, string>();
for (const page of featureCatalog) for (const item of page.tabs.flatMap((one) => [one, ...(one.subs ?? [])])) for (const part of item.parts) {
  if (!part.linked && !part.company && !partHome.has(part.resource)) partHome.set(part.resource, `${moduleTitles[page.module]} › ${item.label}`);
}
const showNames = new Map(featureCatalog.flatMap((page) => page.tabs.flatMap((item) => [item, ...(item.subs ?? [])]).flatMap((item) => item.show ? [[item.show, `${moduleTitles[page.module]} › ${item.label} tab`] as const] : [])));

function permissionName(key: string) {
  const shown = showNames.get(key);
  if (shown) return shown;
  const [resource, act] = key.split(".") as [string, FeatureAction];
  for (const page of jobPages) for (const item of page.tabs.flatMap((one) => [one, ...(one.subs ?? [])])) for (const part of item.parts) {
    if (part.resource === resource && !part.linked) return `${moduleTitles[page.module]} › ${part.label}: ${actionLabels[act] ?? act}`;
  }
  return key;
}

function JobsTab({ hasProject, previewing, onPreview, onJobsChanged }: { hasProject: boolean; previewing: string | null; onPreview?: ModulePageProps["onPreviewJob"]; onJobsChanged: () => void }) {
  const jobs = useLoader(() => api.listJobs(), [], [] as JobSetup[]);
  const action = useAction();
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [dialog, setDialog] = useState<"copy" | "rename" | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [area, setArea] = useState(jobAreas[0].name);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const flip = (module: string) => setExpanded((list) => { const next = new Set(list); if (next.has(module)) next.delete(module); else next.add(module); return next; });
  const areaPages = jobPages.filter((page) => jobAreas.find((item) => item.name === area)?.modules.includes(page.module));
  const allOpen = areaPages.length > 0 && areaPages.every((page) => expanded.has(page.module));
  const job = jobs.data.find((item) => item.id === selectedId) ?? jobs.data[0];
  const saved = new Set(job?.permissions ?? []);
  const current = draft ?? saved;
  const changeCount = draft ? [...draft].filter((key) => !saved.has(key)).length + [...saved].filter((key) => !draft.has(key)).length : 0;
  const draftCan = (permission: string) => current.has(permission);

  function pick(id: string) {
    if (changeCount > 0 && !window.confirm("You have changes that are not saved. Leave them?")) return;
    setDraft(null); setSelectedId(id); setShowHistory(false); action.clear();
  }
  function toggle(resource: string, act: FeatureAction, on: boolean) {
    const next = new Set(current);
    if (on) { next.add(`${resource}.${act}`); if (act !== "view") next.add(`${resource}.view`); }
    else if (act === "view") actionOrder.forEach((item) => next.delete(`${resource}.${item}`));
    else next.delete(`${resource}.${act}`);
    setDraft(next);
  }
  async function afterChange(id?: string) {
    setDraft(null);
    await jobs.reload();
    if (id) setSelectedId(id);
    onJobsChanged();
  }
  async function save() {
    if (!job || !draft) return;
    const done = await action.run(() => api.saveJobPermissions(job.id, [...draft]), `${job.name} saved. People with this job get the change the next time they open a page.`);
    if (done) await afterChange();
  }
  async function reset() {
    if (!job || !window.confirm(`Put back the standard tick boxes for ${job.name}?`)) return;
    const done = await action.run(() => api.resetJob(job.id), `${job.name} is back to the standard settings.`);
    if (done) await afterChange();
  }
  async function remove() {
    if (!job || !window.confirm(`Delete the job ${job.name}?`)) return;
    const done = await action.run(async () => { await api.deleteJob(job.id); return true; }, `${job.name} deleted.`);
    if (done) { setSelectedId(""); await afterChange(); }
  }

  if (dialog && job) return <JobNameDialog title={dialog === "copy" ? `Copy ${job.name}` : `Rename ${job.name}`} start={dialog === "copy" ? `${job.name} (copy)` : job.name}
    note={dialog === "copy" ? "The new job starts with the same tick boxes. Change them after it is made." : undefined}
    onClose={() => setDialog(null)}
    onSave={async (name) => {
      const result = dialog === "copy" ? await api.copyJob(job.id, name) : await api.renameJob(job.id, name);
      setDialog(null);
      action.setError(null);
      action.setNotice(dialog === "copy" ? `${name} made. Change its tick boxes below.` : "Job renamed.");
      await afterChange(result.id);
    }} />;

  function setLevel(parts: FeaturePart[], shows: string[], level: Level, fullOnly: string[] = []) {
    const next = new Set(current);
    for (const key of shows) if (level === "none" || (level === "see" && fullOnly.includes(key))) next.delete(key); else next.add(key);
    for (const part of parts) for (const act of part.actions) {
      const key = `${part.resource}.${act}`;
      if (level === "full" || (level === "see" && act === "view")) next.add(key); else next.delete(key);
    }
    setDraft(next);
  }
  const toggleShow = (key: string, on: boolean) => { const next = new Set(current); if (on) next.add(key); else next.delete(key); setDraft(next); };

  function tabRow(module: ModuleName, item: FeatureTab, word: string, inner = false): ReactNode {
    const id = `${module}:${item.key}`;
    const showKey = tabShowKey(item);
    const shown = canSeeTab(item, draftCan);
    const baseOk = item.see.length === 0 || item.see.some(draftCan);
    const fixed = !showKey && item.see.length <= 1;
    const subs = item.subs ?? [];
    const chips = item.parts.filter((part) => !part.company).map((part) => ({ part, acts: actionOrder.filter((act) => part.actions.includes(act) && !(act === "view" && `${part.resource}.view` === showKey)) })).filter((row) => row.acts.length > 0);
    const keys = [...new Set(tabKeys(item))].filter((key) => key !== showKey);
    const onCount = keys.filter((key) => current.has(key)).length;
    const hasInner = chips.length > 0 || subs.length > 0;
    const isOpen = expanded.has(id);
    const showOn = item.show ? current.has(showKey ?? "") : shown;
    return <div key={id} className={inner ? "rounded-lg border border-slate-200 bg-white" : ""}>
      <div className={`flex flex-wrap items-center justify-between gap-2 ${inner ? "px-3 py-1.5" : "px-4 py-1.5"}`}>
        <button type="button" disabled={!hasInner} aria-expanded={hasInner ? isOpen : undefined} onClick={() => flip(id)} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default">
          {hasInner ? isOpen ? <ChevronDown size={15} className="shrink-0 text-slate-500" /> : <ChevronRight size={15} className="shrink-0 text-slate-500" /> : <span className="w-[15px] shrink-0" />}
          <span className="text-sm font-semibold text-slate-800">{item.label} {word}</span>
          {item.show && !baseOk && <span className="text-xs text-amber-700">turn on See first</span>}
          {fixed && <span className="text-xs text-slate-500">{item.note ?? "Everyone has this."}</span>}
          {!showKey && !fixed && <span className={`text-xs ${shown ? "text-emerald-700" : "text-slate-500"}`}>{shown ? "shows" : "hidden"} · shows when any See inside is on</span>}
          {keys.length > 0 && <span className="text-xs text-slate-500">· {onCount} of {keys.length} inside on</span>}
        </button>
        {showKey && <JobSwitch label="Show" on={showOn} onClick={() => {
          if (item.show) toggleShow(showKey, !showOn); else toggle(showKey.slice(0, showKey.lastIndexOf(".")), "view", !showOn);
        }} />}
      </div>
      {hasInner && isOpen && <div className="grid gap-2 border-t border-slate-100 bg-slate-50/60 py-2 pl-10 pr-4">
        {chips.map(({ part, acts }) => <div key={part.resource + part.label} className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-slate-600">{part.label}{part.linked && partHome.has(part.resource) && <small className="block text-xs text-slate-500">Same switch as {partHome.get(part.resource)}</small>}</span>
          <span className="flex flex-wrap gap-1.5">{acts.map((act) => <JobSwitch key={act} label={actionLabels[act]} on={current.has(`${part.resource}.${act}`)} onClick={() => toggle(part.resource, act, !current.has(`${part.resource}.${act}`))} />)}</span>
        </div>)}
        {subs.length > 0 && <div className="grid gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tabs inside</span>
          {subs.map((sub) => tabRow(module, sub, "tab", true))}
        </div>}
      </div>}
    </div>;
  }

  return <div className="grid gap-4 p-4">
    <Notice error={action.error ?? jobs.error} notice={action.notice} onClose={action.clear} />
    {jobs.loading && !jobs.data.length ? <Empty>Loading…</Empty> : !job ? <Empty>No jobs yet.</Empty> : <>
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <label className="grid gap-1.5 text-sm font-semibold text-slate-700">Job
          <select value={job.id} onChange={(event) => pick(event.target.value)} className={`${inputClass} max-w-md text-base`}>
            {jobs.data.map((item) => <option key={item.id} value={item.id}>{item.name} — {item.people} {item.people === 1 ? "person" : "people"}{item.system ? "" : " (copy)"}{item.changed ? " · changed" : ""}</option>)}
          </select>
        </label>
        <p className="text-sm text-slate-600">{job.people} {job.people === 1 ? "person has" : "people have"} this job on {job.projects} {job.projects === 1 ? "project" : "projects"}. Changes apply to all of them.{job.changed ? " This job is changed from the standard settings." : ""}</p>
        <div className="flex flex-wrap gap-2">
          {onPreview && !previewing && <button type="button" className={primaryButtonClass} disabled={!hasProject || changeCount > 0}
            title={!hasProject ? "Choose a project at the top first" : changeCount > 0 ? "Save or undo your changes first" : undefined}
            onClick={() => onPreview({ key: job.key, name: job.name, permissions: job.permissions })}><Eye size={16} />See as this job</button>}
          <button type="button" className={secondaryButtonClass} disabled={action.busy} onClick={() => setDialog("copy")}><Copy size={16} />Copy</button>
          {!job.system && <button type="button" className={secondaryButtonClass} disabled={action.busy} onClick={() => setDialog("rename")}>Rename</button>}
          {job.system && job.changed && <button type="button" className={secondaryButtonClass} disabled={action.busy || changeCount > 0} onClick={() => void reset()}><RotateCcw size={16} />Reset</button>}
          <button type="button" className={secondaryButtonClass} onClick={() => setShowHistory((value) => !value)}><History size={16} />{showHistory ? "Hide history" : "History"}</button>
          {!job.system && job.people === 0 && <button type="button" className={dangerButtonClass} disabled={action.busy} onClick={() => void remove()}><Trash2 size={16} />Delete</button>}
        </div>
      </div>
      {showHistory && <JobHistory roleId={job.id} key={`${job.id}:${job.permissions.join(",")}:${job.name}`} />}
      {changeCount > 0 && <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm">
        <span className="font-semibold">{changeCount} {changeCount === 1 ? "change" : "changes"} not saved yet</span>
        <span className="flex gap-2"><button type="button" className={secondaryButtonClass} onClick={() => setDraft(null)}>Undo</button><button type="button" className={primaryButtonClass} disabled={action.busy} onClick={() => void save()}>{action.busy ? "Saving…" : "Save changes"}</button></span>
      </div>}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div role="tablist" aria-label="Areas" className="flex overflow-x-auto overflow-y-hidden bg-slate-50 shadow-[inset_0_-1px_0_#e2e8f0]">{jobAreas.map((item) => {
          const pagesIn = jobPages.filter((page) => item.modules.includes(page.module));
          const opened = pagesIn.filter((page) => page.alwaysOpen || canOpenModule(page.module, draftCan)).length;
          const on = item.name === area;
          return <button key={item.name} type="button" role="tab" aria-selected={on} onClick={() => setArea(item.name)}
            className={`inline-flex min-h-12 shrink-0 items-center gap-2 border-b-[3px] px-4 text-sm font-semibold ${on ? "border-[#173b63] bg-white text-[#173b63]" : "border-transparent text-slate-600 hover:text-slate-900"}`}>
            {item.name}<span className={`rounded-full px-2 py-0.5 text-xs ${on ? "bg-[#173b63]/10" : "bg-slate-200/70"}`}>{opened}/{pagesIn.length}</span>
          </button>;
        })}</div>
        <div className="grid gap-2 p-4">
          {areaPages.length > 1 && <button type="button" className="justify-self-end text-sm font-semibold text-blue-700 hover:underline" onClick={() => setExpanded((list) => { const next = new Set(list); for (const page of areaPages) { if (allOpen) next.delete(page.module); else next.add(page.module); } return next; })}>{allOpen ? "Close all" : "Open all"}</button>}
          {areaPages.map((page) => {
          const rows = page.tabs.flatMap((item) => [item, ...(item.subs ?? [])]);
          const parts = rows.flatMap((item) => item.parts.filter((part) => !part.linked));
          const shows = rows.flatMap((item) => item.show ? [item.show] : []);
          const fullOnly = rows.flatMap((item) => item.show && item.fullOnly ? [item.show] : []);
          const keys = [...new Set([...parts.flatMap((part) => part.actions.map((act) => `${part.resource}.${act}`)), ...shows])];
          const onCount = keys.filter((key) => current.has(key)).length;
          const level: Level | null = keys.length === 0 ? null : onCount === 0 ? "none" : onCount === keys.length ? "full"
            : shows.every((key) => current.has(key) === !fullOnly.includes(key)) && parts.every((part) => part.actions.every((act) => current.has(`${part.resource}.${act}`) === (act === "view"))) ? "see" : null;
          const opens = page.alwaysOpen || canOpenModule(page.module, draftCan);
          const isOpen = !page.levelsOnly && expanded.has(page.module);
          const onItems = keys.filter((key) => current.has(key)).length;
          return <section key={page.module} className={`overflow-hidden rounded-xl border ${isOpen ? "border-[#173b63]/30" : "border-slate-200"}`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 ${isOpen ? "bg-slate-50" : "bg-white"}`}>
              <button type="button" disabled={page.levelsOnly} aria-expanded={page.levelsOnly ? undefined : isOpen} onClick={() => flip(page.module)} className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-x-2 text-left disabled:cursor-default">
                {page.levelsOnly ? null : isOpen ? <ChevronDown size={17} className="shrink-0 text-slate-500" /> : <ChevronRight size={17} className="shrink-0 text-slate-500" />}
                <span className="font-semibold text-slate-900">{moduleTitles[page.module]}</span>
                <span className={`text-xs ${opens ? "text-emerald-700" : "text-slate-500"}`}>{page.levelsOnly ? levelHint[level ?? "mixed"] : <>{page.alwaysOpen ? "Everyone has this" : opens ? "Shows in menu" : "Hidden from menu"}{keys.length > 0 ? ` · ${onItems} of ${keys.length} on` : ""}</>}</span>
              </button>
              {keys.length > 0 && <div role="group" aria-label={`${moduleTitles[page.module]} quick choice`} className="flex overflow-hidden rounded-lg border border-slate-300 bg-white text-xs font-semibold">
                {levels.map(([value, label]) => <button key={value} type="button" aria-pressed={level === value} onClick={() => setLevel(parts, shows, value, fullOnly)}
                  className={`min-h-8 px-2.5 ${value !== "none" ? "border-l border-slate-300" : ""} ${level === value ? "bg-[#173b63] text-white" : "text-slate-700 hover:bg-slate-100"}`}>{label}</button>)}
              </div>}
            </div>
            {isOpen && <div className="divide-y divide-slate-100 border-t border-slate-100">{page.tabs.map((item) => tabRow(page.module, item, "tab"))}</div>}
          </section>;
        })}
        </div>
      </div>
    </>}
  </div>;
}

function tabKeys(item: FeatureTab): string[] {
  return [...item.parts.filter((part) => !part.company).flatMap((part) => part.actions.map((act) => `${part.resource}.${act}`)), ...(item.show ? [item.show] : []), ...(item.subs ?? []).flatMap(tabKeys)];
}

function tabShowKey(item: { show?: string; see: string[]; parts: FeaturePart[] }) {
  if (item.show) return item.show;
  const own = item.parts.filter((part) => !part.company && part.actions.includes("view")).map((part) => `${part.resource}.view`);
  if (item.see.length === 1 && own.includes(item.see[0])) return item.see[0];
  if (item.see.length === 0 && own.length > 0) return own[0];
  return null;
}

function JobSwitch({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={on} onClick={onClick}
    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition ${on ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white text-slate-500 hover:border-slate-400"}`}>
    <span className={`size-2 rounded-full ${on ? "bg-white" : "bg-slate-300"}`} />{label}
  </button>;
}

function JobNameDialog({ title, start, note, onClose, onSave }: { title: string; start: string; note?: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(start);
  const action = useAction();
  return <Dialog inline title={title} onClose={onClose} onSubmit={(event) => { event.preventDefault(); void action.run(() => onSave(name.trim())); }} busy={action.busy} error={action.error}>
    <label className={labelClass}><span>Job name<Req /></span><input required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} /></label>
    {note && <p className="text-sm text-slate-600">{note}</p>}
  </Dialog>;
}

function JobHistory({ roleId }: { roleId: string }) {
  const history = useLoader(() => api.listJobChanges(roleId), [roleId], [] as JobChange[]);
  if (history.loading && !history.data.length) return <Empty>Loading…</Empty>;
  return <RowsTable rows={history.data} empty="No changes yet." columns={[
    { label: "When", render: (row) => new Date(row.created_at).toLocaleString() },
    { label: "Who", render: (row) => row.changed_by || "—" },
    { label: "What", render: (row) => <span className="font-semibold">{row.change}{row.note ? <span className="font-normal text-slate-600"> · {row.note}</span> : null}</span> },
    { label: "Details", render: (row) => row.change === "Copied" ? `${row.added.length} tick boxes copied` : <span className="grid gap-0.5 text-xs">
      {row.added.map((key) => <span key={`+${key}`} className="text-emerald-700">+ {permissionName(key)}</span>)}
      {row.removed.map((key) => <span key={`-${key}`} className="text-red-700">− {permissionName(key)}</span>)}
    </span> }
  ]} />;
}
