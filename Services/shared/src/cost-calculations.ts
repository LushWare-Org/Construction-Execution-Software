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
