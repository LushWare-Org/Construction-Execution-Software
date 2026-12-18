const DAY = 86_400_000;
const toDay = (value: string) => Math.round(Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / DAY);
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const isoWeekday = (day: number) => ((new Date(day * DAY).getUTCDay() + 6) % 7) + 1;

export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5, 6];

function normalise(workDays: readonly number[]) {
  const days = new Set(workDays.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7));
  return days.size > 0 ? days : new Set(DEFAULT_WORK_DAYS);
}

export function isWorkingDay(date: string, workDays: readonly number[] = DEFAULT_WORK_DAYS) {
  return normalise(workDays).has(isoWeekday(toDay(date)));
}

export function nextWorkingDay(date: string, workDays: readonly number[] = DEFAULT_WORK_DAYS) {
  const days = normalise(workDays);
  let day = toDay(date);
  while (!days.has(isoWeekday(day))) day += 1;
  return toDate(day);
}

export function finishFromDuration(start: string, durationDays: number, workDays: readonly number[] = DEFAULT_WORK_DAYS) {
  const days = normalise(workDays);
  let day = toDay(nextWorkingDay(start, workDays));
  if (durationDays <= 1) return toDate(day);
  let counted = 1;
  while (counted < durationDays) {
    day += 1;
    if (days.has(isoWeekday(day))) counted += 1;
  }
  return toDate(day);
}

export function workingDaysBetween(start: string, finish: string, workDays: readonly number[] = DEFAULT_WORK_DAYS) {
  const days = normalise(workDays);
  let count = 0;
  for (let day = toDay(start), end = toDay(finish); day <= end; day += 1) if (days.has(isoWeekday(day))) count += 1;
  return count;
}
