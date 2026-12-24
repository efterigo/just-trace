import type { CycleData, DayRecord, HeatmapLevel } from '../types/schema';

export type RangeFilter = 'year' | '30d' | '7d';

export interface CycleBounds {
  startDate: string;
  endDate: string;
  nextCycleStart: string;
  cycleId: string;
  cycleLabel: string;
  totalDays: number;
  dayIndex: number;
  daysRemaining: number;
}

export interface HeatmapCell {
  date: string;
  dayOfCycle: number;
  isPast: boolean;
  isToday: boolean;
  isFuture: boolean;
  inRange: boolean;
  level: HeatmapLevel;
  traceCount: number;
  highlightCount: number;
  record?: DayRecord;
}

export interface OverviewStats {
  activeDays: number;
  elapsedDays: number;
  currentStreak: number;
  bestStreak: number;
  totalTraces: number;
  highlights: number;
  consistencyPct: number;
  topTag: { tag: string; count: number } | null;
  allTags: string[];
}

export interface SparklinePoint {
  date: string;
  count: number;
  isToday: boolean;
}

export interface OverviewVisualStats {
  spark14: SparklinePoint[];
  levels: { l1: number; l2: number; l3: number; total: number };
  weekdayAvg: number[];
  peakWeekday: number | null;
}

export const WEEK_START_KEY = 'just-trace-week-start';

export function readStoredWeekStart(): WeekStart {
  if (typeof window === 'undefined') return 0;
  try {
    return window.localStorage.getItem(WEEK_START_KEY) === '1' ? 1 : 0;
  } catch {
    return 0;
  }
}

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const DAY_MS = 86_400_000;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

export function toIsoFromUtcDate(date: Date): string {
  return formatIsoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addDays(iso: string, delta: number): string {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + delta);
  return toIsoFromUtcDate(d);
}

export function diffDays(startIso: string, endIso: string): number {
  return Math.round((parseIsoDate(endIso).getTime() - parseIsoDate(startIso).getTime()) / DAY_MS);
}

export function dayOfWeek(iso: string): number {
  return parseIsoDate(iso).getUTCDay();
}

export function formatMonthShort(month: number): string {
  return MONTH_NAMES[Math.max(0, Math.min(11, month - 1))];
}

export function formatShortDate(iso: string): string {
  const d = parseIsoDate(iso);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function daysInMonth(month: number): number {
  // Use leap year 2024 so Feb 29 remains selectable for custom cycle start dates.
  return new Date(Date.UTC(2024, month, 0)).getUTCDate();
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export type WeekStart = 0 | 1;

export function daysInMonthOfYear(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Day numbers for one month padded with leading nulls so column 0 is the chosen week start. */
export function buildMonthGrid(year: number, month0: number, weekStart: WeekStart): (number | null)[] {
  const firstDow = new Date(Date.UTC(year, month0, 1)).getUTCDay();
  const lead = (firstDow - weekStart + 7) % 7;
  const cells: (number | null)[] = Array.from({ length: lead }, () => null);
  const total = daysInMonthOfYear(year, month0);
  for (let d = 1; d <= total; d++) cells.push(d);
  return cells;
}

/** Weekday indexes (0 = Sunday) in column order. */
export function weekdayOrder(weekStart: WeekStart): number[] {
  return Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
}

export function formatCycleLabel(startDate: string, endDate: string): string {
  const startYear = startDate.slice(0, 4);
  const endYear = endDate.slice(0, 4);
  return startYear === endYear ? startYear : `${startYear}/${endYear}`;
}

export function cycleDateInYear(year: number, month: number, day: number): string {
  const safeMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1;
  const maxDay = daysInMonth(safeMonth);
  const baseDay = Number.isInteger(day) && day >= 1 ? Math.min(day, maxDay) : 1;
  const clampedDay = safeMonth === 2 && baseDay === 29 && !isLeapYear(year) ? 28 : baseDay;
  return formatIsoDate(year, safeMonth, clampedDay);
}

export function computeCycleBounds(
  today: string,
  cycleStartMonth = 1,
  cycleStartDay = 1
): CycleBounds {
  const todayYear = Number(today.slice(0, 4));
  const thisYearStart = cycleDateInYear(todayYear, cycleStartMonth, cycleStartDay);

  const startDate =
    today >= thisYearStart
      ? thisYearStart
      : cycleDateInYear(todayYear - 1, cycleStartMonth, cycleStartDay);
  const nextCycleStart =
    today >= thisYearStart
      ? cycleDateInYear(todayYear + 1, cycleStartMonth, cycleStartDay)
      : thisYearStart;

  const endDate = addDays(nextCycleStart, -1);
  const totalDays = diffDays(startDate, endDate) + 1;
  const dayIndex = Math.max(1, Math.min(totalDays, diffDays(startDate, today) + 1));
  const daysRemaining = Math.max(0, diffDays(today, endDate));

  return {
    startDate,
    endDate,
    nextCycleStart,
    cycleId: `${startDate}_${endDate}`,
    cycleLabel: formatCycleLabel(startDate, endDate),
    totalDays,
    dayIndex,
    daysRemaining,
  };
}

export function countToLevel(count: number): HeatmapLevel {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  return 3;
}

export function levelToLabel(level: HeatmapLevel): string {
  if (level === 0) return 'Empty';
  if (level === 1) return 'Low';
  if (level === 2) return 'Medium';
  return 'Optimal';
}

export function getDayEffectiveLevel(
  record: DayRecord | undefined,
  selectedTag: string | null
): HeatmapLevel {
  if (!record) return 0;
  if (selectedTag) {
    const matching = record.traces.filter((t) => t.tags.includes(selectedTag)).length;
    if (matching > 0) return countToLevel(matching);
    if (record.audit?.tags.includes(selectedTag)) return record.audit.level;
    return 0;
  }
  if (record.audit) return record.audit.level;
  if (record.manualLevel) return record.manualLevel;
  const userChatCount = (record.chatMessages ?? []).filter((m) => m.role === 'user').length;
  return countToLevel(record.traces.length + userChatCount);
}

export function extractHashtagsFromText(text: string): string[] {
  const regex = /(^|\s)#([a-zA-Z0-9][a-zA-Z0-9_-]{0,23})/g;
  const seen = new Set<string>();
  const out: string[] = [];
  let match: RegExpExecArray | null = regex.exec(text);
  while (match) {
    const tag = `#${match[2].toLowerCase()}`;
    if (!seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
    match = regex.exec(text);
  }
  return out;
}

export function getLocalTodayFallback(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function buildCycleCalendar(
  cycle: CycleData,
  today: string,
  selectedTag: string | null,
  range: RangeFilter
): HeatmapCell[] {
  const totalDays = diffDays(cycle.startDate, cycle.endDate) + 1;
  const rangeStart =
    range === 'year'
      ? cycle.startDate
      : addDays(today, range === '30d' ? -29 : -6);

  const cells: HeatmapCell[] = [];
  for (let i = 0; i < totalDays; i++) {
    const date = addDays(cycle.startDate, i);
    const record = cycle.days[date];
    const isPast = date < today;
    const isToday = date === today;
    const isFuture = date > today;
    const inRange = date >= rangeStart && date <= today;
    const filteredTraces = record
      ? selectedTag
        ? record.traces.filter((t) => t.tags.includes(selectedTag))
        : record.traces
      : [];

    cells.push({
      date,
      dayOfCycle: i + 1,
      isPast,
      isToday,
      isFuture,
      inRange: range === 'year' ? true : inRange,
      level: isFuture ? 0 : getDayEffectiveLevel(record, selectedTag),
      traceCount: isFuture ? 0 : filteredTraces.length,
      highlightCount: isFuture ? 0 : filteredTraces.filter((t) => t.highlighted).length,
      record: isFuture ? undefined : record,
    });
  }
  return cells;
}

export function computeOverviewStats(
  cells: HeatmapCell[],
  today: string,
  range: RangeFilter,
  cycle: CycleData
): OverviewStats {
  const elapsedCells = cells.filter((c) => !c.isFuture);
  const rangeCells =
    range === 'year' ? elapsedCells : elapsedCells.filter((c) => c.inRange);

  const activeDays = rangeCells.filter((c) => c.level > 0).length;
  const elapsedDays = rangeCells.length;
  const totalTraces = rangeCells.reduce((acc, c) => acc + c.traceCount, 0);
  const highlights = rangeCells.reduce((acc, c) => acc + c.highlightCount, 0);
  const consistencyPct =
    elapsedDays > 0 ? Math.round((activeDays / elapsedDays) * 100) : 0;

  // Streaks always run across the elapsed cycle so 30d/7d filters do not clip an active streak.
  let bestStreak = 0;
  let running = 0;
  for (const cell of elapsedCells) {
    if (cell.level > 0) {
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }
  }

  let currentStreak = 0;
  const todayIdx = elapsedCells.findIndex((c) => c.date === today);
  if (todayIdx >= 0) {
    // Allow yesterday to preserve the streak before today's first trace.
    let startIdx = todayIdx;
    if (elapsedCells[todayIdx].level === 0 && todayIdx > 0) {
      startIdx = todayIdx - 1;
    }
    for (let i = startIdx; i >= 0; i--) {
      if (elapsedCells[i].level > 0) {
        currentStreak += 1;
      } else {
        break;
      }
    }
  }

  const tagCounts = new Map<string, number>();
  for (const cell of rangeCells) {
    if (!cell.record) continue;
    for (const trace of cell.record.traces) {
      for (const tag of trace.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
  }

  let topTag: { tag: string; count: number } | null = null;
  for (const [tag, count] of tagCounts.entries()) {
    if (!topTag || count > topTag.count || (count === topTag.count && tag < topTag.tag)) {
      topTag = { tag, count };
    }
  }

  const allTagSet = new Set<string>();
  for (const day of Object.values(cycle.days)) {
    for (const trace of day.traces) {
      for (const tag of trace.tags) allTagSet.add(tag);
    }
    if (day.audit) {
      for (const tag of day.audit.tags) allTagSet.add(tag);
    }
  }

  return {
    activeDays,
    elapsedDays,
    currentStreak,
    bestStreak,
    totalTraces,
    highlights,
    consistencyPct,
    topTag,
    allTags: Array.from(allTagSet).sort(),
  };
}

export function computeOverviewVisuals(
  cells: HeatmapCell[],
  today: string,
  range: RangeFilter
): OverviewVisualStats {
  const cellByDate = new Map<string, HeatmapCell>();
  for (const cell of cells) {
    cellByDate.set(cell.date, cell);
  }

  const spark14: SparklinePoint[] = [];
  for (let offset = -13; offset <= 0; offset++) {
    const date = addDays(today, offset);
    const cell = cellByDate.get(date);
    spark14.push({
      date,
      count: cell && !cell.isFuture ? cell.traceCount : 0,
      isToday: offset === 0,
    });
  }

  const elapsedCells = cells.filter((c) => !c.isFuture);
  const rangeCells =
    range === 'year' ? elapsedCells : elapsedCells.filter((c) => c.inRange);

  let l1 = 0;
  let l2 = 0;
  let l3 = 0;
  const weekdaySum = [0, 0, 0, 0, 0, 0, 0];
  const weekdayCount = [0, 0, 0, 0, 0, 0, 0];

  for (const cell of rangeCells) {
    if (cell.level === 1) l1 += 1;
    else if (cell.level === 2) l2 += 1;
    else if (cell.level === 3) l3 += 1;

    const dow = dayOfWeek(cell.date);
    weekdaySum[dow] += cell.level;
    weekdayCount[dow] += 1;
  }

  const weekdayAvg = weekdaySum.map((sum, dow) =>
    weekdayCount[dow] > 0 ? sum / weekdayCount[dow] : 0
  );

  let peakWeekday: number | null = null;
  let maxAvg = 0;
  for (let dow = 0; dow < 7; dow++) {
    if (weekdayAvg[dow] > maxAvg) {
      maxAvg = weekdayAvg[dow];
      peakWeekday = dow;
    }
  }

  return {
    spark14,
    levels: { l1, l2, l3, total: l1 + l2 + l3 },
    weekdayAvg,
    peakWeekday,
  };
}

export function formatTimeShort(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function getGreeting(handle: string): string {
  const hour = new Date().getHours();
  if (hour < 12) return `Good morning, ${handle}`;
  if (hour < 18) return `Good afternoon, ${handle}`;
  return `Good evening, ${handle}`;
}
