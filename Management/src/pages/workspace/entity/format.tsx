import { ENTITIES, type EntityDefinition, type EntityField, type EntityKey, type StatusTone } from "@cems/entities";
import type { EntityRecord } from "../../../lib/api";

export type RefRows = Partial<Record<EntityKey, EntityRecord[]>>;

const toneClass: Record<StatusTone, string> = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/15",
  red: "bg-rose-50 text-rose-700 ring-rose-600/15",
  blue: "bg-blue-50 text-blue-700 ring-blue-600/15",
  slate: "bg-slate-100 text-slate-600 ring-slate-500/10"
};

export const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export const moneyFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const isNumeric = (field: EntityField) => field.type === "number" || field.type === "money";

export function fieldOf(key: EntityKey, name: string): EntityField {
  const field = (ENTITIES[key] as EntityDefinition).fields.find((item) => item.key === name);
  if (!field) throw new Error(`${key} has no field ${name}`);
  return field;
}

export function formatValue(field: EntityField, value: unknown, refs: RefRows = {}) {
  if (value === null || value === undefined || value === "") return "—";
  if (field.type === "money") return moneyFormat.format(Number(value));
  if (field.type === "number") return numberFormat.format(Number(value));
  if (field.type === "date") return new Date(`${value}T00:00:00`).toLocaleDateString();
  if (field.type === "ref") {
    const target = refs[field.ref as EntityKey]?.find((row) => row.id === value);
    return target ? recordLabel(field.ref as EntityKey, target) : "—";
  }
  return String(value);
}

export function recordLabel(key: EntityKey, row: EntityRecord, refs: RefRows = {}): string {
  const definition: EntityDefinition = ENTITIES[key];
  const field = fieldOf(key, definition.labelKey);
  return field.type === "ref" ? formatValue(field, row[field.key], refs) : String(row[field.key] ?? "");
}

export function StatusPill({ definition, status }: { definition: EntityDefinition; status: string }) {
  const tone = definition.statuses.find((item) => item.value === status)?.tone ?? "slate";
  return <span className={`inline-flex w-max items-center whitespace-nowrap rounded px-2 py-1 text-xs font-bold ring-1 ring-inset ${toneClass[tone]}`}>{status}</span>;
}
