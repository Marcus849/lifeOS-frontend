export function mapTimelinePosition(time: number, start: number, end: number, left: number, right: number) {
  if (!Number.isFinite(time) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return left;
  const fraction = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return left + fraction * (right - left);
}

export function getLocalCalendarNoon(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).getTime();
}

export function getFiveYearTickDates(firstYear: number, lastYear: number) {
  const earliestYear = Math.max(firstYear, lastYear - 4);
  const dates: Date[] = [];
  for (let year = earliestYear; year <= lastYear; year += 2) dates.push(new Date(year, 0, 1));
  return dates;
}
