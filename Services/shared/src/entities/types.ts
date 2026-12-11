export type FieldType = "text" | "longtext" | "number" | "money" | "date" | "select" | "ref";
export type StatusTone = "green" | "amber" | "red" | "blue" | "slate";
export type ServiceName = "projects" | "field" | "resources" | "cost";
export type LegacyProjectAccess = "read" | "write" | "manage";

export interface EntityField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly string[];
  lookup?: string;
  ref?: string;
  max?: number;
  total?: boolean;
  unique?: boolean;
}

export interface EntityStatus {
  value: string;
  tone: StatusTone;
}

export interface EntityDefinition {
  service: ServiceName;
  title: string;
  recordLabel: string;
  path: string;
  table: string;
  model: string;
  labelKey: string;
  secondaryKey?: string;
  statuses: readonly EntityStatus[];
  fields: readonly EntityField[];
  deleteAccess?: LegacyProjectAccess;
  dateOrder?: readonly [string, string];
  numbering?: { key: string; field: string };
}

export const status = (value: string, tone: StatusTone): EntityStatus => ({ value, tone });
export const priority = ["Low", "Medium", "High", "Critical"] as const;
