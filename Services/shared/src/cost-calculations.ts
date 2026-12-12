export interface LabourRate {
  regular: number;
  overtime: number;
}

export interface EquipmentRate {
  hourly: number;
  idleHourly: number;
}

export function calculateLabourCost(regularHours: number, overtimeHours: number, rate: LabourRate): number {
  return regularHours * rate.regular + overtimeHours * rate.overtime;
}

export function calculateEquipmentCost(workedHours: number, idleHours: number, rate: EquipmentRate): number {
  return workedHours * rate.hourly + idleHours * rate.idleHourly;
}

export function selectEffectiveRate<T extends { effectiveFrom: string }>(rates: T[], date: string): T | null {
  const eligible = rates
    .filter((rate) => rate.effectiveFrom <= date)
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom));
  return eligible[0] ?? null;
}

export function calculateEac(ac: number, bac: number, ev: number, cpi: number): number {
  if (cpi <= 0) return ac;
  return ac + (bac - ev) / cpi;
}

export function plannedPercent(start: string | null, finish: string | null, asOf: string): number {
  if (!start || !finish) return 0;
  const from = Date.parse(`${start.slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${finish.slice(0, 10)}T00:00:00Z`) + 86_400_000;
  const now = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`) + 86_400_000;
  if (now <= from) return 0;
  if (now >= to) return 1;
  return (now - from) / (to - from);
}

export interface EarnedValueItem {
  budget: number;
  percentComplete: number;
  plannedPercent: number;
}

export interface EarnedValue {
  bac: number;
  pv: number;
  ev: number;
  ac: number;
  cv: number;
  sv: number;
  cpi: number | null;
  spi: number | null;
  eac: number;
  vac: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

export function calculateEarnedValue(items: EarnedValueItem[], actualCost: number): EarnedValue {
  const bac = items.reduce((sum, item) => sum + item.budget, 0);
  const pv = items.reduce((sum, item) => sum + item.budget * clamp(item.plannedPercent), 0);
  const ev = items.reduce((sum, item) => sum + item.budget * clamp(item.percentComplete), 0);
  const ac = actualCost;
  const cpi = ac > 0 ? ev / ac : null;
  const spi = pv > 0 ? ev / pv : null;
  const eac = cpi && cpi > 0 ? calculateEac(ac, bac, ev, cpi) : Math.max(bac, ac);
  return { bac, pv, ev, ac, cv: ev - ac, sv: ev - pv, cpi, spi, eac, vac: bac - eac };
}
