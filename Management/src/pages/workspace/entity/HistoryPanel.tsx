import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { ENTITIES, type EntityDefinition, type EntityKey } from "@cems/entities";
import { listHistory, type HistoryEvent } from "../../../lib/api";
import { cache } from "../../../lib/cache";
import { Pagination, Panel, usePage } from "../modules/components";
import { formatValue } from "./format";

type TypedEvent = HistoryEvent & { entityKey: EntityKey };

function describe(definition: EntityDefinition, event: HistoryEvent) {
  if (event.event_type !== "updated") return event.event_type === "created" ? "Created" : "Deleted";
  return Object.entries(event.changes as Record<string, { from: unknown; to: unknown }>).map(([key, change]) => {
    const field = definition.fields.find((item) => item.key === key);
    if (!field) return `${key === "status" ? "Status" : key}: ${change.from ?? "—"} → ${change.to ?? "—"}`;
    if (field.type === "ref") return `${field.label} changed`;
    return `${field.label}: ${formatValue(field, change.from)} → ${formatValue(field, change.to)}`;
  }).join(" · ");
}

export function HistoryPanel({ entityKeys, projectId }: { entityKeys: EntityKey[]; projectId: string }) {
  const keysId = entityKeys.join(",");
  const cacheKey = `history:${projectId}:${keysId}`;
  const [events, setEvents] = useState<TypedEvent[] | null>(() => cache.get<TypedEvent[]>(cacheKey) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState("");
  const shown = (events ?? []).filter((event) => !typeFilter || event.entityKey === typeFilter);
  const { rows, ...paging } = usePage(shown, typeFilter);

  useEffect(() => {
    let cancelled = false;
    setEvents(cache.get<TypedEvent[]>(cacheKey) ?? null); setError(null);
    const keys = keysId.split(",") as EntityKey[];
    Promise.all(keys.map((key) => listHistory(ENTITIES[key].service, projectId, { entity: key, limit: 200 })
      .then((data) => data.map((event) => ({ ...event, entityKey: key })))))
      .then((lists) => {
        if (cancelled) return;
        const next = lists.flat().sort((a, b) => b.created_at.localeCompare(a.created_at));
        cache.set(cacheKey, next);
        setEvents(next);
      })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [keysId, projectId, cacheKey]);

  return <Panel title="Change history" icon={History}>
    {entityKeys.length > 1 && <div className="p-3">
      <select aria-label="Filter by record type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="h-10 rounded border border-slate-200 bg-white px-2 text-sm text-slate-600">
        <option value="">All record types</option>
        {entityKeys.map((key) => <option key={key} value={key}>{ENTITIES[key].title}</option>)}
      </select>
    </div>}
    {error && <p role="alert" className="px-3 py-2 text-xs text-red-700">{error}</p>}
    <ul className="divide-y divide-slate-100 border-t border-slate-100">
      {rows.map((event) => {
        const definition: EntityDefinition = ENTITIES[event.entityKey];
        return <li key={event.id} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[170px_140px_180px_minmax(0,1fr)] sm:gap-4">
          <time className="text-xs text-slate-500">{new Date(event.created_at).toLocaleString()}</time>
          <span className="truncate text-xs font-bold text-blue-700">{definition.title}</span>
          <span className="truncate text-xs font-semibold text-slate-700">{event.actor.full_name || event.actor.email}</span>
          <span className="min-w-0 text-slate-600"><strong className="text-slate-800">{event.entity_label}</strong> — {describe(definition, event)}</span>
        </li>;
      })}
    </ul>
    {!events && !error && <p className="p-8 text-center text-xs text-slate-500">Loading history…</p>}
    {events && shown.length === 0 && !error && <p className="p-8 text-center text-xs text-slate-500">No changes recorded yet.</p>}
    <Pagination {...paging} />
  </Panel>;
}
