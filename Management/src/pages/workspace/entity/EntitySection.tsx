import { useEffect, useMemo, useState } from "react";
import { Database, type LucideIcon } from "lucide-react";
import { ENTITIES, type EntityDefinition, type EntityKey } from "@cems/entities";
import { entityApi, type EntityInput, type EntityRecord } from "../../../lib/api";
import { cache } from "../../../lib/cache";
import { Empty, FilterChips, MetricCompact, Notice, Pagination, Panel, RowActions, SearchToolbar, secondaryButtonClass, tdClass, thClass, usePage } from "../modules/components";
import { fieldOf, formatValue, isNumeric, moneyFormat, numberFormat, recordLabel, StatusPill, type RefRows } from "./format";
import { RecordForm, RecordView } from "./RecordForm";

export interface SectionConfig {
  entity: EntityKey;
  columns: string[];
  totals?: string[];
  suggestions?: Record<string, string[]>;
  stats?: (rows: EntityRecord[]) => SectionStat[];
}

export interface SectionStat {
  label: string;
  value: string;
  icon: LucideIcon;
  tone?: "red" | "green" | "amber";
  status?: string;
}

interface CachedSection {
  rows: EntityRecord[];
  nextCursor: string | null;
  refs: RefRows;
}

export function EntitySection({ config, projectId, editing, onEdit, canEdit = true, canDelete = true }: {
  config: SectionConfig;
  projectId: string;
  editing: EntityRecord | "new" | null;
  onEdit: (record: EntityRecord | "new" | null) => void;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const entityKey = config.entity;
  const definition: EntityDefinition = ENTITIES[entityKey];
  const api = useMemo(() => entityApi(entityKey), [entityKey]);
  const [initial] = useState(() => cache.get<CachedSection>(`entity:${entityKey}:${projectId}:|`));
  const [rows, setRows] = useState<EntityRecord[]>(initial?.rows ?? []);
  const [allRows, setAllRows] = useState<EntityRecord[]>(initial?.rows ?? []);
  const [refs, setRefs] = useState<RefRows>(initial?.refs ?? {});
  const [loading, setLoading] = useState(!initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(initial?.nextCursor ?? null);

  const columns = config.columns.map((name) => fieldOf(entityKey, name));
  const totalFields = (config.totals ?? []).map((name) => fieldOf(entityKey, name));
  const refKeys = useMemo(() => [...new Set(definition.fields.filter((field) => field.type === "ref").map((field) => field.ref as EntityKey))], [definition]);

  const cachePrefix = `entity:${entityKey}:${projectId}:`;
  const cacheKey = `${cachePrefix}${search}|${statusFilter}`;

  useEffect(() => {
    let cancelled = false;
    const cached = cache.get<CachedSection>(cacheKey);
    if (cached) {
      setRows(cached.rows);
      if (!search && !statusFilter) setAllRows(cached.rows);
      setNextCursor(cached.nextCursor);
      setRefs(cached.refs);
      setLoading(false);
      if (cache.isFresh(cacheKey)) return;
    }
    const timer = window.setTimeout(() => {
      Promise.all([
        api.list(projectId, { limit: 50, q: search || undefined, filters: statusFilter ? { status: statusFilter } : undefined }),
        ...refKeys.map((key) => entityApi(key).list(projectId, { limit: 100 }))
      ])
        .then(([data, ...refData]) => {
          if (cancelled) return;
          const nextRefs = Object.fromEntries(refKeys.map((key, index) => [key, refData[index].items]));
          setRows(data.items);
          if (!search && !statusFilter) setAllRows(data.items);
          setNextCursor(data.next_cursor);
          setRefs(nextRefs);
          setError(null);
          cache.set<CachedSection>(cacheKey, { rows: data.items, nextCursor: data.next_cursor, refs: nextRefs });
        })
        .catch((reason: Error) => { if (!cancelled) setError(reason.message); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, cached || (!search && !statusFilter) ? 0 : 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [api, projectId, refKeys, search, statusFilter, cacheKey]);

  function changeRows(update: (current: EntityRecord[]) => EntityRecord[]) {
    setAllRows(update);
    setRows((current) => {
      const next = update(current);
      cache.dropPrefix(cachePrefix);
      cache.set<CachedSection>(cacheKey, { rows: next, nextCursor, refs });
      return next;
    });
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.list(projectId, { limit: 50, cursor: nextCursor, q: search || undefined, filters: statusFilter ? { status: statusFilter } : undefined });
      setRows((current) => {
        const next = [...current, ...page.items];
        cache.set<CachedSection>(cacheKey, { rows: next, nextCursor: page.next_cursor, refs });
        return next;
      });
      setNextCursor(page.next_cursor);
      setError(null);
    } catch (reason) { setError((reason as Error).message); }
    finally { setLoadingMore(false); }
  }

  const { rows: pageRows, ...paging } = usePage(rows, `${search}|${statusFilter}`);

  async function save(input: EntityInput) {
    if (!editing) return;
    const saved = editing === "new" ? await api.create(projectId, input) : await api.update(projectId, editing.id, input);
    changeRows((current) => editing === "new" ? [saved, ...current] : current.map((row) => row.id === saved.id ? saved : row));
    onEdit(null);
  }

  async function remove(row: EntityRecord) {
    if (!window.confirm(`Delete "${recordLabel(entityKey, row, refs)}"? This cannot be undone.`)) return;
    await api.remove(projectId, row.id);
    changeRows((current) => current.filter((item) => item.id !== row.id));
    setError(null);
    onEdit(null);
  }

  if (editing) return <RecordForm definition={definition} record={editing === "new" ? null : editing} refs={refs} suggestions={config.suggestions}
    onCancel={() => onEdit(null)} onSave={save} onDelete={editing !== "new" && canDelete ? () => remove(editing) : undefined} />;

  const viewed = viewing ? rows.find((row) => row.id === viewing) : undefined;
  if (viewed) return <RecordView definition={definition} record={viewed} refs={refs} title={recordLabel(entityKey, viewed, refs)} onBack={() => setViewing(null)}
    onEdit={canEdit ? () => { onEdit(viewed); window.scrollTo({ top: 0 }); } : undefined} onDelete={canDelete && canEdit ? () => void remove(viewed) : undefined} />;

  const open = (row: EntityRecord) => { setViewing(row.id); window.scrollTo({ top: 0 }); };
  const edit = (row: EntityRecord) => { onEdit(row); window.scrollTo({ top: 0 }); };
  const statusCount = (value: string) => rows.filter((row) => row.status === value).length;

  return <>
    <Notice error={error} onClose={() => setError(null)} />
    {config.stats ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {config.stats(allRows).map((stat) => <MetricCompact key={stat.label} label={stat.label} value={stat.value} icon={stat.icon} tone={stat.tone}
        onClick={stat.status !== undefined ? () => setStatusFilter(statusFilter === stat.status ? "" : stat.status!) : undefined} />)}
    </div> : totalFields.length > 0 && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {totalFields.map((field) => <MetricCompact key={field.key} label={`Total ${field.label.toLowerCase()}`}
        value={(field.type === "money" ? moneyFormat : numberFormat).format(rows.reduce((sum, row) => sum + Number(row[field.key] ?? 0), 0))} icon={Database} />)}
    </div>}
    <Panel title={definition.title} icon={Database}>
      <div className="grid gap-3 p-4">
        <SearchToolbar value={search} onChange={setSearch} placeholder={`Search ${definition.title.toLowerCase()}`} />
        <FilterChips value={statusFilter} onChange={setStatusFilter} options={[{ value: "", label: "All" }, ...definition.statuses.map((status) => ({ value: status.value, label: status.value, count: statusFilter ? undefined : statusCount(status.value) }))]} />
      </div>
      {loading ? <Empty>Loading…</Empty> : rows.length === 0 ? <Empty>{search || statusFilter ? "Nothing matches this view." : `No ${definition.title.toLowerCase()} yet.`}</Empty> : <>
        <ul className="divide-y divide-slate-100 border-t border-slate-100 md:hidden">{pageRows.map((row) => {
          const label = recordLabel(entityKey, row, refs);
          const secondary = definition.secondaryKey ? row[definition.secondaryKey] : null;
          return <li key={row.id}><button type="button" onClick={() => open(row)} className="grid w-full gap-2 px-4 py-4 text-left hover:bg-slate-50">
            <span className="flex items-start justify-between gap-3"><strong className="min-w-0 text-base text-slate-900">{label}</strong><StatusPill definition={definition} status={row.status} /></span>
            {secondary && <span className="line-clamp-2 text-sm text-slate-600">{secondary}</span>}
            <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">{columns.filter((field) => row[field.key] != null && row[field.key] !== "").map((field) => <span key={field.key}>{field.label}: <strong className="font-semibold text-slate-800">{formatValue(field, row[field.key], refs)}</strong></span>)}</span>
          </button></li>;
        })}</ul>
        <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[760px] border-collapse text-left">
          <thead><tr>
            <th className={thClass}>{fieldOf(entityKey, definition.labelKey).label}</th>
            {columns.map((field) => <th key={field.key} className={`${thClass} ${isNumeric(field) ? "text-right" : ""}`}>{field.label}</th>)}
            <th className={thClass}>Status</th>
            <th className={`${thClass} text-right`}>Actions</th>
          </tr></thead>
          <tbody>{pageRows.map((row) => {
            const label = recordLabel(entityKey, row, refs);
            const secondary = definition.secondaryKey ? row[definition.secondaryKey] : null;
            return <tr key={row.id} onClick={() => open(row)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
              <td className={`${tdClass} min-w-52`}><strong className="block text-slate-900">{label}</strong>{secondary && <span className="mt-0.5 line-clamp-1 block text-xs text-slate-600">{secondary}</span>}</td>
              {columns.map((field) => <td key={field.key} className={`${tdClass} whitespace-nowrap ${isNumeric(field) ? "text-right" : ""}`}>{formatValue(field, row[field.key], refs)}</td>)}
              <td className={tdClass}><StatusPill definition={definition} status={row.status} /></td>
              <td className={tdClass}><RowActions onView={() => open(row)} onEdit={canEdit ? () => edit(row) : undefined} /></td>
            </tr>;
          })}</tbody>
        </table></div>
      </>}
      {!loading && <Pagination {...paging} />}
      {!loading && nextCursor && <div className="flex justify-center border-t border-slate-100 p-3"><button type="button" disabled={loadingMore} onClick={() => void loadMore()} className={secondaryButtonClass}>{loadingMore ? "Loading…" : "Show more"}</button></div>}
    </Panel>
  </>;
}
