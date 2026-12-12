import { useEffect, useMemo, useState } from "react";
import { Database, Pencil, Trash2 } from "lucide-react";
import { ENTITIES, type EntityDefinition, type EntityKey } from "@cems/entities";
import { entityApi, type EntityInput, type EntityRecord } from "../../../lib/api";
import { cache } from "../../../lib/cache";
import { MetricCompact, Pagination, Panel, SearchToolbar, usePage } from "../modules/components";
import { fieldOf, formatValue, isNumeric, moneyFormat, numberFormat, recordLabel, StatusPill, type RefRows } from "./format";
import { RecordForm } from "./RecordForm";

export interface SectionConfig {
  entity: EntityKey;
  columns: string[];
  totals?: string[];
  suggestions?: Record<string, string[]>;
}

interface CachedSection {
  rows: EntityRecord[];
  nextCursor: string | null;
  refs: RefRows;
}

export function EntitySection({ config, projectId, editing, onEdit }: {
  config: SectionConfig;
  projectId: string;
  editing: EntityRecord | "new" | null;
  onEdit: (record: EntityRecord | "new" | null) => void;
}) {
  const entityKey = config.entity;
  const definition: EntityDefinition = ENTITIES[entityKey];
  const api = useMemo(() => entityApi(entityKey), [entityKey]);
  const [initial] = useState(() => cache.get<CachedSection>(`entity:${entityKey}:${projectId}:|`));
  const [rows, setRows] = useState<EntityRecord[]>(initial?.rows ?? []);
  const [refs, setRefs] = useState<RefRows>(initial?.refs ?? {});
  const [loading, setLoading] = useState(!initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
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
    if (!window.confirm(`Delete "${recordLabel(entityKey, row, refs)}"?`)) return;
    try {
      await api.remove(projectId, row.id);
      changeRows((current) => current.filter((item) => item.id !== row.id));
      setError(null);
    } catch (reason) { setError((reason as Error).message); }
  }

  return <>
    {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCompact label={`Total ${definition.title.toLowerCase()}`} value={`${rows.length}`} icon={Database} />
      {totalFields.map((field) => <MetricCompact key={field.key} label={`Total ${field.label.toLowerCase()}`}
        value={(field.type === "money" ? moneyFormat : numberFormat).format(rows.reduce((sum, row) => sum + Number(row[field.key] ?? 0), 0))} icon={Database} />)}
    </div>
    <Panel title={definition.title} icon={Database}>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <SearchToolbar value={search} onChange={setSearch} placeholder={`Search ${definition.title.toLowerCase()}`} />
        <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-9 rounded border border-slate-200 bg-white px-2 text-sm text-slate-600">
          <option value="">All statuses</option>
          {definition.statuses.map((status) => <option key={status.value} value={status.value}>{status.value} ({rows.filter((row) => row.status === status.value).length})</option>)}
        </select>
      </div>
      {loading ? <p className="p-8 text-center text-xs text-slate-500">Loading records…</p> : <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead><tr>
            <th className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">{fieldOf(entityKey, definition.labelKey).label}</th>
            {columns.map((field) => <th key={field.key} className={`whitespace-nowrap bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500 ${isNumeric(field) ? "text-right" : ""}`}>{field.label}</th>)}
            <th className="bg-slate-50 px-3 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">Status</th>
            <th className="bg-slate-50" />
          </tr></thead>
          <tbody>{pageRows.map((row) => {
            const label = recordLabel(entityKey, row, refs);
            const secondary = definition.secondaryKey ? row[definition.secondaryKey] : null;
            return <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50">
              <td className="min-w-52 px-3 py-2 text-sm"><strong className="block text-slate-800">{label}</strong>{secondary && <span className="mt-0.5 block text-xs text-slate-500">{secondary}</span>}</td>
              {columns.map((field) => <td key={field.key} className={`whitespace-nowrap px-3 py-2 text-sm text-slate-600 ${isNumeric(field) ? "text-right" : ""}`}>{formatValue(field, row[field.key], refs)}</td>)}
              <td className="px-3 py-2"><StatusPill definition={definition} status={row.status} /></td>
              <td className="whitespace-nowrap px-2 py-1.5 text-right">
                <button type="button" aria-label={`Edit ${label}`} onClick={() => onEdit(row)} className="inline-grid size-8 place-items-center rounded text-slate-500 hover:bg-slate-100 hover:text-blue-700"><Pencil size={15} /></button>
                <button type="button" aria-label={`Delete ${label}`} onClick={() => void remove(row)} className="inline-grid size-8 place-items-center rounded text-red-600 hover:bg-red-50"><Trash2 size={15} /></button>
              </td>
            </tr>;
          })}</tbody>
        </table>
        {rows.length === 0 && <p className="p-8 text-center text-xs text-slate-500">No records match this view.</p>}
      </div>}
      {!loading && <Pagination {...paging} />}
      {!loading && nextCursor && <div className="flex justify-center border-t border-slate-100 p-3"><button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="rounded border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{loadingMore ? "Loading…" : "Load more"}</button></div>}
    </Panel>
    {editing && <RecordForm definition={definition} record={editing === "new" ? null : editing} refs={refs} suggestions={config.suggestions} onCancel={() => onEdit(null)} onSave={save} />}
  </>;
}
