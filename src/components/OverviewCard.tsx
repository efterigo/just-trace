import { useEffect, useId, useMemo, useState } from 'react';
import type { AppLanguage, AuditLevel, DayRecord } from '../types/schema';
import {
  computeOverviewVisuals,
  formatShortDate,
  readStoredWeekStart,
  weekdayOrder,
  type HeatmapCell,
  type OverviewStats,
  type RangeFilter,
  type SparklinePoint,
  type WeekStart,
} from '../lib/cycleMath';
import { getCopy } from '../lib/i18n';
import { Heatmap } from './Heatmap';

interface OverviewCardProps {
  cells: HeatmapCell[];
  stats: OverviewStats;
  today: string;
  cycleLabel: string;
  daysRemaining: number;
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  range: RangeFilter;
  onSelectRange: (range: RangeFilter) => void;
  todayRecord?: DayRecord;
  onSetManualLevel: (level: AuditLevel | null) => Promise<void>;
  onSelectCell: (cell: HeatmapCell) => void;
  language: AppLanguage;
  launchLocked?: boolean;
}

const RING_RADIUS = 16;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function ConsistencyRing({ pct, hasActivity }: { pct: number; hasActivity: boolean }) {
  const visualPct = hasActivity && pct === 0 ? 4 : Math.max(0, Math.min(100, pct));
  const offset = RING_CIRCUMFERENCE * (1 - visualPct / 100);

  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center" aria-hidden="true">
      <svg width="40" height="40" viewBox="0 0 40 40">
        <circle
          cx="20"
          cy="20"
          r={RING_RADIUS}
          fill="none"
          stroke="var(--color-border-subtle)"
          strokeWidth="3.25"
        />
        <circle
          cx="20"
          cy="20"
          r={RING_RADIUS}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="3.25"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE.toFixed(3)}
          strokeDashoffset={offset.toFixed(2)}
          transform="rotate(-90 20 20)"
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
    </div>
  );
}

function TracesSparkline({
  points,
  language,
}: {
  points: SparklinePoint[];
  language: AppLanguage;
}) {
  const gradId = useId();
  const copy = getCopy(language);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const w = 78;
  const h = 28;
  const padX = 2;
  const padTop = 4;
  const padBottom = 3;
  const maxVal = Math.max(1, ...points.map((p) => p.count));
  const stepX = points.length > 1 ? (w - padX * 2) / (points.length - 1) : 0;

  const coords = points.map((p, idx) => ({
    x: padX + idx * stepX,
    y: h - padBottom - (p.count / maxVal) * (h - padTop - padBottom),
    point: p,
    idx,
  }));

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaD =
    coords.length > 0
      ? [
          `M ${coords[0].x.toFixed(1)} ${h - padBottom}`,
          ...coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`),
          `L ${coords[coords.length - 1].x.toFixed(1)} ${h - padBottom}`,
          'Z',
        ].join(' ')
      : '';

  const activeCoord =
    hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1];
  const tooltipText =
    hoverIdx !== null && coords[hoverIdx]
      ? coords[hoverIdx].point.isToday
        ? copy.overview.sparkToday(coords[hoverIdx].point.count)
        : copy.overview.sparkDate(
            formatShortDate(coords[hoverIdx].point.date).replace(/,\s*\d{4}$/, ''),
            coords[hoverIdx].point.count
          )
      : null;

  return (
    <div
      className="relative flex h-[28px] w-[78px] shrink-0 items-end"
      aria-label="14-day activity sparkline"
      onMouseLeave={() => setHoverIdx(null)}
    >
      {tooltipText && (
        <span className="pointer-events-none absolute -top-6 right-0 z-20 whitespace-nowrap rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-1.5 py-0.5 text-[10px] text-[var(--color-ink-primary)] tabular-nums shadow-sm">
          {tooltipText}
        </span>
      )}
      <svg className="block h-[28px] w-[78px] overflow-visible" viewBox={`0 0 ${w} ${h}`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line
          x1="0"
          y1={h - padBottom + 1}
          x2={w}
          y2={h - padBottom + 1}
          stroke="var(--color-border-subtle)"
          strokeWidth="1"
        />
        {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
        {linePoints && (
          <polyline
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={linePoints}
          />
        )}
        {activeCoord && (
          <circle
            cx={activeCoord.x}
            cy={activeCoord.y}
            r="2.2"
            fill="var(--color-accent)"
          />
        )}
        {coords.map((c) => (
          <rect
            key={c.point.date}
            x={Math.max(0, c.x - stepX / 2)}
            y={0}
            width={Math.max(4, stepX)}
            height={h}
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() => setHoverIdx(c.idx)}
          />
        ))}
      </svg>
    </div>
  );
}

export function OverviewCard({
  cells,
  stats,
  today,
  cycleLabel,
  daysRemaining,
  selectedTag,
  onSelectTag,
  range,
  onSelectRange,
  todayRecord,
  onSetManualLevel,
  onSelectCell,
  language,
  launchLocked = false,
}: OverviewCardProps) {
  const copy = getCopy(language);
  const [weekStart, setWeekStart] = useState<WeekStart>(readStoredWeekStart);
  const [hoverDow, setHoverDow] = useState<number | null>(null);

  useEffect(() => {
    const syncWeekStart = () => setWeekStart(readStoredWeekStart());
    window.addEventListener('just-trace-week-start-change', syncWeekStart);
    window.addEventListener('storage', syncWeekStart);
    return () => {
      window.removeEventListener('just-trace-week-start-change', syncWeekStart);
      window.removeEventListener('storage', syncWeekStart);
    };
  }, []);

  const visuals = useMemo(
    () => computeOverviewVisuals(cells, today, range),
    [cells, today, range]
  );

  const rangeOptions: { value: RangeFilter; label: string }[] = [
    { value: 'year', label: copy.overview.fullYear },
    { value: '30d', label: copy.overview.last30d },
    { value: '7d', label: copy.overview.last7d },
  ];
  const hasAuditToday = Boolean(todayRecord?.audit);
  const manualDisabled = hasAuditToday || launchLocked;
  const manualLevel = todayRecord?.manualLevel ?? null;
  const rangeSubLabel =
    language === 'id'
      ? range === 'year'
        ? 'Siklus penuh'
        : range === '30d'
          ? '30 hari terakhir'
          : '7 hari terakhir'
      : range === 'year'
        ? 'Full cycle'
        : range === '30d'
          ? 'Last 30 days'
          : 'Last 7 days';

  const consistencyValue =
    stats.activeDays > 0 && stats.consistencyPct === 0 ? '<1%' : `${stats.consistencyPct}%`;

  const distItems = [
    {
      key: 'l1',
      count: visuals.levels.l1,
      label: copy.overview.levelShort[0],
      bg: 'bg-[var(--color-heat-1)]',
    },
    {
      key: 'l2',
      count: visuals.levels.l2,
      label: copy.overview.levelShort[1],
      bg: 'bg-[var(--color-heat-2)]',
    },
    {
      key: 'l3',
      count: visuals.levels.l3,
      label: copy.overview.levelShort[2],
      bg: 'bg-[var(--color-heat-3)]',
    },
  ] as const;

  const dowOrder = weekdayOrder(weekStart);
  const defaultRhythmReadout =
    visuals.peakWeekday !== null
      ? copy.overview.peakDay(copy.calendar.weekdaysSun[visuals.peakWeekday])
      : copy.overview.avgIntensity;
  const activeRhythmReadout =
    hoverDow !== null
      ? copy.overview.weekdayAvgReadout(
          copy.calendar.weekdaysSun[hoverDow],
          visuals.weekdayAvg[hoverDow]
        )
      : defaultRhythmReadout;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <label htmlFor="overview-tag-filter" className="sr-only">
              Filter by tag
            </label>
            <select
              id="overview-tag-filter"
              value={selectedTag ?? ''}
              onChange={(e) => onSelectTag(e.target.value || null)}
              className="jt-select rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] py-1.5 pl-3 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-border-strong)]"
            >
              <option value="">{copy.overview.allTags}</option>
              {stats.allTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>

          <div
            className="inline-flex rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-0.5"
            role="group"
            aria-label="Date range filter"
          >
            {rangeOptions.map((opt) => {
              const active = range === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectRange(opt.value)}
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
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-2 py-1"
          role="group"
          aria-label="Today manual intensity override"
        >
          <span className="mr-1 text-[11px] text-[var(--color-ink-muted)]">
            {copy.heatmap.today}:
          </span>
          <button
            type="button"
            disabled={manualDisabled}
            aria-pressed={manualLevel === null}
            onClick={() => void onSetManualLevel(null)}
            className={[
              'rounded px-1.5 py-0.5 text-[11px] font-medium',
              manualLevel === null
                ? 'bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink-secondary)]',
              manualDisabled ? 'opacity-50' : '',
            ].join(' ')}
            title={
              launchLocked
                ? copy.launchLock.lockedActionNotice
                : hasAuditToday
                  ? 'Controlled by Daily Audit'
                  : 'Auto intensity from trace count'
            }
          >
            {copy.drawer.auto}
          </button>
          {([1, 2, 3] as const).map((lvl) => {
            const active = manualLevel === lvl;
            return (
              <button
                key={lvl}
                type="button"
                disabled={manualDisabled}
                aria-pressed={active}
                aria-label={`Set today intensity level ${lvl}`}
                title={launchLocked ? copy.launchLock.lockedActionNotice : undefined}
                onClick={() => void onSetManualLevel(lvl)}
                className={[
                  'h-5 w-5 rounded text-[11px] font-medium tabular-nums',
                  active
                    ? lvl === 3
                      ? 'bg-[var(--color-heat-3)] text-[var(--color-heat-3-ink)]'
                      : lvl === 2
                        ? 'bg-[var(--color-heat-2)] text-[var(--color-heat-2-ink)]'
                        : 'bg-[var(--color-heat-1)] text-[var(--color-heat-1-ink)]'
                    : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-tile-hover)] hover:text-[var(--color-ink-primary)]',
                  manualDisabled ? 'opacity-50' : '',
                ].join(' ')}
              >
                {lvl}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {/* 1. Active Days */}
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <p className="text-xs text-[var(--color-ink-muted)]">{copy.overview.activeDays}</p>
          <p className="mt-1 truncate text-xl font-semibold tracking-tight text-[var(--color-ink-primary)] tabular-nums">
            {stats.activeDays}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-muted)] tabular-nums">
            {language === 'id'
              ? `dari ${stats.elapsedDays} hari berlalu`
              : `of ${stats.elapsedDays} elapsed`}
          </p>
        </div>

        {/* 2. Current Streak */}
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <p className="text-xs text-[var(--color-ink-muted)]">{copy.overview.currentStreak}</p>
          <p className="mt-1 truncate text-xl font-semibold tracking-tight text-[var(--color-ink-primary)] tabular-nums">
            {stats.currentStreak}
            {language === 'id' ? 'h' : 'd'}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-muted)] tabular-nums">
            {copy.overview.bestPrefix(stats.bestStreak)}
          </p>
        </div>

        {/* 3. Total Traces + 14-Day Sparkline */}
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <p className="text-xs text-[var(--color-ink-muted)]">{copy.overview.totalTraces}</p>
          <div className="mt-0.5 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xl font-semibold tracking-tight text-[var(--color-ink-primary)] tabular-nums">
                {stats.totalTraces}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-muted)]">
                {selectedTag ? selectedTag : rangeSubLabel}
              </p>
            </div>
            <TracesSparkline points={visuals.spark14} language={language} />
          </div>
        </div>

        {/* 4. Highlights */}
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <p className="text-xs text-[var(--color-ink-muted)]">{copy.overview.highlights}</p>
          <p className="mt-1 truncate text-xl font-semibold tracking-tight text-[var(--color-ink-primary)] tabular-nums">
            {stats.highlights}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-muted)]">
            {language === 'id' ? 'Jejak disematkan' : 'Pinned traces'}
          </p>
        </div>

        {/* 5. Consistency + Circular Progress Ring */}
        <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs text-[var(--color-ink-muted)]">{copy.overview.consistency}</p>
            <p className="mt-1 truncate text-xl font-semibold tracking-tight text-[var(--color-ink-primary)] tabular-nums">
              {consistencyValue}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-muted)]">
              {language === 'id' ? 'Rasio aktif' : 'Active ratio'}
            </p>
          </div>
          <ConsistencyRing pct={stats.consistencyPct} hasActivity={stats.activeDays > 0} />
        </div>

        {/* 6. Top Tag */}
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <p className="text-xs text-[var(--color-ink-muted)]">{copy.overview.topTag}</p>
          <p className="mt-1 truncate text-xl font-semibold tracking-tight text-[var(--color-ink-primary)]">
            {stats.topTag ? stats.topTag.tag : copy.overview.none}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--color-ink-muted)] tabular-nums">
            {stats.topTag
              ? copy.heatmap.traceCount(stats.topTag.count)
              : language === 'id'
                ? 'Tambahkan tag di bawah'
                : 'Add tags below'}
          </p>
        </div>
      </div>

      <Heatmap cells={cells} onSelectCell={onSelectCell} language={language} />

      {/* Compact 2-Column Insights Strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.15fr_0.85fr]">
        {/* Left: Level Distribution */}
        <div className="flex flex-col justify-between gap-2 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11.5px] font-medium text-[var(--color-ink-secondary)]">
              {copy.overview.levelDistribution}
            </p>
            <span className="text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
              {visuals.levels.total > 0
                ? copy.overview.activeDaysCount(visuals.levels.total)
                : copy.overview.noActivityYet}
            </span>
          </div>

          <div
            className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-[var(--color-border-subtle)] p-[1px]"
            role="img"
            aria-label={copy.overview.levelDistribution}
          >
            {visuals.levels.total > 0 &&
              distItems
                .filter((item) => item.count > 0)
                .map((item) => {
                  const pct = (item.count / visuals.levels.total) * 100;
                  return (
                    <span
                      key={item.key}
                      style={{ width: `${pct.toFixed(2)}%` }}
                      title={`${item.label}: ${item.count} (${Math.round(pct)}%)`}
                      className={`h-full min-w-[4px] rounded-full transition-[width] duration-300 ${item.bg}`}
                    />
                  );
                })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
            {distItems.map((item) => {
              const pct =
                visuals.levels.total > 0
                  ? Math.round((item.count / visuals.levels.total) * 100)
                  : 0;
              return (
                <span key={item.key} className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-[7px] w-[7px] shrink-0 rounded-[2px] ${item.bg}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                  <strong className="font-semibold text-[var(--color-ink-primary)]">
                    {item.count}
                  </strong>
                  <span>({pct}%)</span>
                </span>
              );
            })}
          </div>
        </div>

        {/* Right: Weekday Rhythm */}
        <div className="flex flex-col justify-between gap-2 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11.5px] font-medium text-[var(--color-ink-secondary)]">
              {copy.overview.weekdayRhythm}
            </p>
            <span className="text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
              {activeRhythmReadout}
            </span>
          </div>

          <div className="grid grid-cols-7 items-end gap-1.5">
            {dowOrder.map((dow) => {
              const avg = visuals.weekdayAvg[dow];
              const isPeak = visuals.peakWeekday === dow && avg > 0;
              const pct = avg > 0 ? Math.max(16, Math.round((avg / 3) * 100)) : 0;
              return (
                <button
                  key={dow}
                  type="button"
                  aria-label={copy.overview.weekdayAvgReadout(
                    copy.calendar.weekdaysSun[dow],
                    avg
                  )}
                  onMouseEnter={() => setHoverDow(dow)}
                  onFocus={() => setHoverDow(dow)}
                  onMouseLeave={() => setHoverDow(null)}
                  onBlur={() => setHoverDow(null)}
                  className="group flex flex-col items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                >
                  <span className="flex h-7 w-full max-w-[16px] items-end overflow-hidden rounded-[4px] bg-[var(--color-border-subtle)]">
                    <span
                      style={{ height: `${pct}%` }}
                      className={[
                        'w-full rounded-[3px] transition-[height,background-color] duration-300',
                        isPeak
                          ? 'bg-[var(--color-accent)]'
                          : 'bg-[var(--color-heat-2)] group-hover:bg-[var(--color-accent)]',
                      ].join(' ')}
                    />
                  </span>
                  <span
                    className={[
                      'text-[10px] leading-none',
                      isPeak
                        ? 'font-semibold text-[var(--color-ink-primary)]'
                        : 'font-medium text-[var(--color-ink-muted)]',
                    ].join(' ')}
                  >
                    {copy.overview.dayLetters[dow]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--color-border-subtle)] pt-2.5">
        <p className="text-sm font-medium text-[var(--color-ink-primary)] tabular-nums">
          {daysRemaining === 0
            ? language === 'id'
              ? `Hari terakhir di ${cycleLabel} · Rekap Tahunan terbuka`
              : `Final day of ${cycleLabel} · Annual Recap unlocked`
            : language === 'id'
              ? `${daysRemaining} hari tersisa di ${cycleLabel}`
              : daysRemaining === 1
                ? `1 day left in ${cycleLabel}`
                : `${daysRemaining} days left in ${cycleLabel}`}
        </p>
        <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
          {language === 'id'
            ? 'Penyimpanan lokal · Terkunci otomatis tengah malam'
            : 'Local-only storage · Auto-locks at midnight'}
        </p>
      </div>
    </div>
  );
}
