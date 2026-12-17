export type TiffinMealType = "Lunch" | "Dinner" | "Breakfast" | "Snacks";

export interface TiffinEntry {
  id: string;
  date: string; // YYYY-MM-DD
  mealType: TiffinMealType | string;
  vendor?: string;
  notes?: string;
  tiffinCount: number;
  pricePerTiffin: number;
  totalAmount: number;
  createdBy?: string;
  createdByRole?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TiffinPeriodSummary {
  totalTiffins: number;
  totalAmount: number;
  avgPricePerTiffin: number;
  activeDays: number;
  entryCount: number;
}

export interface TiffinDayBucket {
  date: string;
  dayName: string;
  entryCount: number;
  totalTiffins: number;
  totalAmount: number;
  avgPricePerTiffin: number;
  entries: TiffinEntry[];
}

export interface TiffinWeekBucket {
  weekNumber: number;
  label: string;
  startDate: string;
  endDate: string;
  activeDays: number;
  entryCount: number;
  totalTiffins: number;
  totalAmount: number;
  avgPricePerTiffin: number;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrencyInr(value: number): string {
  const rounded = roundCurrency(value || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rounded);
}

export function getTodayIstDate(): string {
  const dateStr = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [day, month, year] = dateStr.split("/");
  return `${year}-${month}-${day}`;
}

export function parseUtcDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addUtcDays(dateStr: string, days: number): string {
  const d = parseUtcDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return formatUtcDateKey(d);
}

/**
 * Returns Monday (startDate) to Sunday (endDate) for the week containing `dateStr`.
 */
export function getWeekBounds(dateStr: string): { startDate: string; endDate: string } {
  const d = parseUtcDate(dateStr);
  const day = d.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    startDate: formatUtcDateKey(monday),
    endDate: formatUtcDateKey(sunday),
  };
}

/**
 * Returns first and last day of `monthStr` (YYYY-MM).
 */
export function getMonthBounds(monthStr: string): { startDate: string; endDate: string } {
  const [y, m] = monthStr.split("-").map(Number);
  const year = y || new Date().getUTCFullYear();
  const month = m || 1;
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  return {
    startDate: formatUtcDateKey(first),
    endDate: formatUtcDateKey(last),
  };
}

export function summarizeTiffins(entries: TiffinEntry[]): TiffinPeriodSummary {
  let totalTiffins = 0;
  let totalAmount = 0;
  const daysSet = new Set<string>();

  for (const e of entries) {
    const count = Math.max(0, Number(e.tiffinCount) || 0);
    const amount = roundCurrency(
      e.totalAmount !== undefined && e.totalAmount !== null
        ? Number(e.totalAmount) || 0
        : count * (Number(e.pricePerTiffin) || 0),
    );
    totalTiffins += count;
    totalAmount = roundCurrency(totalAmount + amount);
    if (e.date) daysSet.add(e.date);
  }

  const avgPricePerTiffin =
    totalTiffins > 0 ? roundCurrency(totalAmount / totalTiffins) : 0;

  return {
    totalTiffins,
    totalAmount,
    avgPricePerTiffin,
    activeDays: daysSet.size,
    entryCount: entries.length,
  };
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function buildDailyBreakdown(
  entries: TiffinEntry[],
  startDate: string,
  endDate: string,
): TiffinDayBucket[] {
  const byDate = new Map<string, TiffinEntry[]>();
  for (const entry of entries) {
    if (entry.date < startDate || entry.date > endDate) continue;
    const list = byDate.get(entry.date) || [];
    list.push(entry);
    byDate.set(entry.date, list);
  }

  const buckets: TiffinDayBucket[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    const dayEntries = byDate.get(cursor) || [];
    const summary = summarizeTiffins(dayEntries);
    const dayIdx = parseUtcDate(cursor).getUTCDay();
    buckets.push({
      date: cursor,
      dayName: WEEKDAY_SHORT[dayIdx],
      entryCount: summary.entryCount,
      totalTiffins: summary.totalTiffins,
      totalAmount: summary.totalAmount,
      avgPricePerTiffin: summary.avgPricePerTiffin,
      entries: dayEntries,
    });
    cursor = addUtcDays(cursor, 1);
  }
  return buckets;
}

/**
 * Splits a month (YYYY-MM) into Monday-Sunday weeks clipped to the month boundaries.
 */
export function buildMonthlyWeekBreakdown(
  entries: TiffinEntry[],
  monthStr: string,
): TiffinWeekBucket[] {
  const { startDate: monthStart, endDate: monthEnd } = getMonthBounds(monthStr);
  const monthEntries = entries.filter((e) => e.date >= monthStart && e.date <= monthEnd);

  const weeks: TiffinWeekBucket[] = [];
  let cursor = monthStart;
  let weekNum = 1;

  while (cursor <= monthEnd) {
    const dayOfWeek = parseUtcDate(cursor).getUTCDay(); // 0=Sun..6=Sat
    const daysUntilSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
    const rawWeekEnd = addUtcDays(cursor, daysUntilSunday);
    const weekEnd = rawWeekEnd > monthEnd ? monthEnd : rawWeekEnd;

    const weekEntries = monthEntries.filter((e) => e.date >= cursor && e.date <= weekEnd);
    const summary = summarizeTiffins(weekEntries);

    weeks.push({
      weekNumber: weekNum,
      label: `Week ${weekNum}`,
      startDate: cursor,
      endDate: weekEnd,
      activeDays: summary.activeDays,
      entryCount: summary.entryCount,
      totalTiffins: summary.totalTiffins,
      totalAmount: summary.totalAmount,
      avgPricePerTiffin: summary.avgPricePerTiffin,
    });

    cursor = addUtcDays(weekEnd, 1);
    weekNum += 1;
  }

  return weeks;
}
