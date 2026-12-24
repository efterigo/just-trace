import { useEffect, useMemo, useState } from 'react';
import type { AppLanguage, DayRecord } from '../types/schema';
import {
  buildMonthGrid,
  formatIsoDate,
  formatShortDate,
  getDayEffectiveLevel,
  weekdayOrder,
  type WeekStart,
} from '../lib/cycleMath';
import { formatLevelLabel, getCopy } from '../lib/i18n';
import { getCalendarYear } from '../lib/ipc';
import { ChevronLeftIcon, ChevronRightIcon } from './Icons';

interface CalendarViewProps {
  today: string;
  liveDays: Record<string, DayRecord>;
  onOpenDay: (date: string, record?: DayRecord) => void;
  onModeChange?: (mode: CalendarMode) => void;
  language: AppLanguage;
}

export type CalendarMode = 'month' | 'year';

const WEEK_START_KEY = 'just-trace-week-start';
const MIN_YEAR = 1900;
const MAX_YEAR = 2200;
const DAY_LETTERS_EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const DAY_LETTERS_ID = ['M', 'S', 'S', 'R', 'K', 'J', 'S'] as const;

const LEVEL_FILL: Record<number, string> = {
  0: 'bg-[var(--color-heat-0)]',
  1: 'bg-[var(--color-heat-1)]',
  2: 'bg-[var(--color-heat-2)]',
  3: 'bg-[var(--color-heat-3)]',
};

function readWeekStart(): WeekStart {
  try {
    return localStorage.getItem(WEEK_START_KEY) === '1' ? 1 : 0;
  } catch {
    return 0;
  }
}

function countTraces(day: DayRecord | undefined): number {
  return day ? day.traces.length : 0;
}

interface PeriodStats {
  active: number;
  traces: number;
  highlights: number;
}

function periodStats(
  days: Record<string, DayRecord>,
  year: number,
  month0: number | null,
  today: string
): PeriodStats {
  const prefix = month0 === null ? `${year}-` : `${year}-${String(month0 + 1).padStart(2, '0')}-`;
  let active = 0;
  let traces = 0;
  let highlights = 0;
  for (const [date, day] of Object.entries(days)) {
    if (!date.startsWith(prefix) || date > today) continue;
    if (getDayEffectiveLevel(day, null) > 0 || day.traces.length > 0) active += 1;
    traces += day.traces.length;
    highlights += day.traces.filter((t) => t.highlighted).length;
  }
  return { active, traces, highlights };
}

function SegmentedToggle<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={[
              'rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors',
              active
                ? 'bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink-secondary)]',
            ].join(' ')}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function dayAriaLabel(
  date: string,
  day: DayRecord | undefined,
  today: string,
  language: AppLanguage
): string {
  const copy = getCopy(language);
  const future = date > today;
  const level = future ? 0 : getDayEffectiveLevel(day, null);
  const n = countTraces(day);
  const status = future
    ? copy.heatmap.future
    : date === today
      ? copy.calendar.openToday
      : copy.calendar.readOnlyDay;
  return `${formatShortDate(date)}: ${formatLevelLabel(level, language)}, ${copy.heatmap.traceCount(n)}. ${status}`;
}

export function CalendarView({
  today,
  liveDays,
  onOpenDay,
  onModeChange,
  language,
}: CalendarViewProps) {
  const copy = getCopy(language);
  const todayYear = Number(today.slice(0, 4));
  const todayMonth = Number(today.slice(5, 7)) - 1;

  const [mode, setMode] = useState<CalendarMode>('month');
  const [year, setYear] = useState(todayYear);
  const [month, setMonth] = useState(todayMonth);
  const [weekStart, setWeekStart] = useState<WeekStart>(readWeekStart);
  const [fetched, setFetched] = useState<Record<string, DayRecord>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    getCalendarYear(year)
      .then((data) => {
        if (!active) return;
        setFetched(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load saved days for this year.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year, liveDays]);

  // Live in-memory days win so edits made today show instantly.
  const days = useMemo(() => ({ ...fetched, ...liveDays }), [fetched, liveDays]);

  function changeWeekStart(next: WeekStart) {
    setWeekStart(next);
    try {
      localStorage.setItem(WEEK_START_KEY, String(next));
      window.dispatchEvent(new Event('just-trace-week-start-change'));
    } catch {
      // Preference simply will not persist if storage is blocked.
    }
  }

  function shift(delta: number) {
    if (mode === 'year') {
      setYear((y) => Math.min(MAX_YEAR, Math.max(MIN_YEAR, y + delta)));
      return;
    }
    let m = month + delta;
    let y = year;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    if (y < MIN_YEAR || y > MAX_YEAR) return;
    setMonth(m);
    setYear(y);
  }

  function jumpToToday() {
    setYear(todayYear);
    setMonth(todayMonth);
  }

  const order = weekdayOrder(weekStart);
  const stats = periodStats(days, year, mode === 'month' ? month : null, today);
  const title = mode === 'month' ? `${copy.calendar.monthsLong[month]} ${year}` : String(year);
  const dayNames = copy.calendar.weekdaysSun;
  const dayLetters = language === 'id' ? DAY_LETTERS_ID : DAY_LETTERS_EN;

  const hoverDay = hoverDate ? days[hoverDate] : undefined;
  const readout = hoverDate ? (
    <span>
      <span className="font-medium text-[var(--color-ink-secondary)]">
        {formatShortDate(hoverDate)}
      </span>
      {' \u00b7 '}
      {hoverDate > today
        ? copy.heatmap.future
        : hoverDate === today
          ? copy.heatmap.today
          : copy.heatmap.readOnly}
      {' \u00b7 '}
      {formatLevelLabel(hoverDate > today ? 0 : getDayEffectiveLevel(hoverDay, null), language)}
      {' \u00b7 '}
      {copy.heatmap.traceCount(countTraces(hoverDay))}
      {hoverDay?.audit ? ` \u00b7 ${hoverDay.audit.summary.slice(0, 70)}` : ''}
    </span>
  ) : (
    <span>
      <span className="font-medium text-[var(--color-ink-secondary)]">
        {mode === 'month' ? copy.calendar.monthsShort[month] : year}
      </span>
      {language === 'id'
        ? ` \u00b7 ${stats.active} hari aktif \u00b7 ${stats.traces} jejak \u00b7 ${stats.highlights} sorotan`
        : ` \u00b7 ${stats.active} active days \u00b7 ${stats.traces} traces \u00b7 ${stats.highlights} highlights`}
    </span>
  );

  function renderWeekHeader(compact: boolean) {
    return (
      <div className={['grid grid-cols-7', compact ? 'mb-0.5 gap-[2px]' : 'mb-1.5 gap-1.5'].join(' ')}>
        {order.map((dow) => (
          <span
            key={dow}
            className={[
              'text-center font-medium',
              compact ? 'text-[10px]' : 'text-[11px]',
              dow === 0 || dow === 6 ? 'text-[var(--color-weekend)]' : 'text-[var(--color-ink-muted)]',
            ].join(' ')}
          >
            {compact ? dayLetters[dow] : dayNames[dow]}
          </span>
        ))}
      </div>
    );
  }

  function renderMonthCells(y: number, m0: number, compact: boolean) {
    const grid = buildMonthGrid(y, m0, weekStart);
    return (
      <div className={['grid grid-cols-7', compact ? 'gap-[2px]' : 'gap-1.5'].join(' ')}>
        {grid.map((d, idx) => {
          if (d === null) {
            return <span key={`blank-${idx}`} aria-hidden="true" />;
          }
          const date = formatIsoDate(y, m0 + 1, d);
          const day = days[date];
          const future = date > today;
          const isToday = date === today;
          const dow = (idx + weekStart) % 7;
          const weekend = dow === 0 || dow === 6;
          const level = future ? 0 : getDayEffectiveLevel(day, null);
          const traceCount = future ? 0 : countTraces(day);
          const hasPin = !future && Boolean(day?.traces.some((t) => t.highlighted));

          const fill =
            level === 0 && weekend && !future
              ? 'bg-[var(--color-weekend-cell)]'
              : LEVEL_FILL[level];

          if (compact) {
            const ink =
              level === 3
                ? 'text-[var(--color-heat-3-ink)] font-semibold'
                : level === 2
                  ? 'text-[var(--color-heat-2-ink)] font-medium'
                  : level === 1
                    ? 'text-[var(--color-heat-1-ink)]'
                    : 'text-[var(--color-ink-muted)]';
            return (
              <button
                key={date}
                type="button"
                disabled={future}
                aria-label={dayAriaLabel(date, day, today, language)}
                onClick={() => onOpenDay(date, day)}
                onMouseEnter={() => setHoverDate(date)}
                onMouseLeave={() => setHoverDate(null)}
                onFocus={() => setHoverDate(date)}
                onBlur={() => setHoverDate(null)}
                style={{ height: 'clamp(14px, 1.85vh, 22px)' }}
                className={[
                  'relative flex items-center justify-center rounded-[4px] text-[10px] leading-none tabular-nums transition-[filter]',
                  fill,
                  ink,
                  future ? 'opacity-35' : 'hover:brightness-115',
                  isToday
                    ? 'z-10 ring-2 ring-[var(--color-accent)] shadow-[0_0_10px_var(--color-today-glow)]'
                    : '',
                ].join(' ')}
              >
                {d}
                {hasPin && (
                  <span
                    aria-hidden="true"
                    className="absolute right-[2px] top-[2px] h-[5px] w-[5px] rounded-full bg-[var(--color-highlight)] ring-1 ring-[var(--color-card)]"
                  />
                )}
              </button>
            );
          }

          return (
            <button
              key={date}
              type="button"
              disabled={future}
              aria-label={dayAriaLabel(date, day, today, language)}
              onClick={() => onOpenDay(date, day)}
              onMouseEnter={() => setHoverDate(date)}
              onMouseLeave={() => setHoverDate(null)}
              onFocus={() => setHoverDate(date)}
              onBlur={() => setHoverDate(null)}
              className={[
                'relative flex min-h-[64px] flex-col justify-between rounded-[8px] border p-2 text-left transition-colors',
                level === 0 && weekend && !future
                  ? 'bg-[var(--color-weekend-cell)]'
                  : level === 0
                    ? 'bg-[var(--color-heat-0)]'
                    : 'bg-[var(--color-tile)]',
                isToday
                  ? 'border-[var(--color-accent)] shadow-[0_0_12px_var(--color-today-glow)]'
                  : 'border-[var(--color-border-subtle)]',
                future ? 'opacity-35' : 'hover:border-[var(--color-border-strong)]',
              ].join(' ')}
            >
              <span
                className={[
                  'text-[13px] tabular-nums',
                  isToday
                    ? 'font-bold text-[var(--color-accent)]'
                    : future
                      ? 'text-[var(--color-ink-muted)]'
                      : 'font-medium text-[var(--color-ink-primary)]',
                ].join(' ')}
              >
                {d}
              </span>
              {hasPin && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[var(--color-highlight)] shadow-[0_0_5px_var(--color-today-glow)]"
                />
              )}
              {traceCount > 0 && (
                <span className="absolute bottom-2 right-2 text-[10px] font-semibold tabular-nums text-[var(--color-ink-secondary)]">
                  {traceCount}
                </span>
              )}
              <span
                aria-hidden="true"
                className={[
                  'h-[3px] w-full rounded-full',
                  level > 0 ? LEVEL_FILL[level] : 'bg-transparent',
                ].join(' ')}
              />
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={mode === 'year' ? 'space-y-2.5' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-label={mode === 'month' ? 'Previous month' : 'Previous year'}
            onClick={() => shift(-1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink-primary)]"
          >
            <ChevronLeftIcon size={14} />
          </button>
          <h2
            aria-live="polite"
            className="min-w-[112px] text-center text-[15px] font-semibold tracking-tight text-[var(--color-ink-primary)] tabular-nums"
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label={mode === 'month' ? 'Next month' : 'Next year'}
            onClick={() => shift(1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink-primary)]"
          >
            <ChevronRightIcon size={14} />
          </button>
          <button
            type="button"
            onClick={jumpToToday}
            className="rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-2.5 py-1 text-xs font-medium text-[var(--color-ink-secondary)] hover:border-[var(--color-accent)] hover:text-[var(--color-ink-primary)]"
          >
            {copy.calendar.today}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedToggle<CalendarMode>
            label="Calendar view"
            value={mode}
            options={[
              { value: 'month', label: copy.calendar.month },
              { value: 'year', label: copy.calendar.year },
            ]}
            onChange={setMode}
          />
          <SegmentedToggle<WeekStart>
            label="Week starts on"
            value={weekStart}
            options={[
              { value: 0, label: copy.calendar.sun },
              { value: 1, label: copy.calendar.mon },
            ]}
            onChange={changeWeekStart}
          />
        </div>
      </div>

      {loadError && (
        <p
          role="alert"
          className="rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2 text-xs text-[var(--color-error)]"
        >
          {loadError} Showing the days already in memory.
        </p>
      )}

      {mode === 'month' ? (
        <div className="min-h-[430px]">
          {renderWeekHeader(false)}
          {renderMonthCells(year, month, false)}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 12 }, (_, m0) => {
            const ms = periodStats(days, year, m0, today);
            return (
              <div
                key={m0}
                className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-2 py-1.5"
              >
                <div className="mb-0.5 flex items-baseline justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setMonth(m0);
                      setMode('month');
                    }}
                    aria-label={`${copy.calendar.monthsLong[m0]} ${year}`}
                    className="text-xs font-semibold text-[var(--color-ink-secondary)] hover:text-[var(--color-accent)]"
                  >
                    {copy.calendar.monthsLong[m0]}
                  </button>
                  {ms.active > 0 && (
                    <span className="text-[10px] text-[var(--color-ink-muted)] tabular-nums">
                      {ms.active}d
                    </span>
                  )}
                </div>
                {renderWeekHeader(true)}
                {renderMonthCells(year, m0, true)}
              </div>
            );
          })}
        </div>
      )}

      <div
        className={[
          'flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-subtle)] text-xs text-[var(--color-ink-muted)]',
          mode === 'year' ? 'pt-2' : 'pt-3',
        ].join(' ')}
      >
        <div className="tabular-nums" aria-live="polite">
          {loading ? copy.calendar.loadingYear : readout}
        </div>
        <div className="flex items-center gap-1.5" aria-label="Intensity legend">
          <span>{copy.calendar.legendEmpty}</span>
          {[0, 1, 2, 3].map((lvl) => (
            <span
              key={lvl}
              aria-hidden="true"
              className={['inline-block h-2.5 w-2.5 rounded-[2px]', LEVEL_FILL[lvl]].join(' ')}
            />
          ))}
          <span>{copy.calendar.legendOptimal}</span>
          <span
            aria-hidden="true"
            className="ml-2 inline-block h-[7px] w-[7px] rounded-full bg-[var(--color-highlight)]"
          />
          <span>{copy.calendar.legendHighlight}</span>
        </div>
      </div>
    </div>
  );
}
