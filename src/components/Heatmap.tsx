import { useMemo, useState } from 'react';
import type { AppLanguage } from '../types/schema';
import {
  dayOfWeek,
  formatMonthShort,
  formatShortDate,
  type HeatmapCell,
} from '../lib/cycleMath';
import { formatLevelLabel, getCopy } from '../lib/i18n';

interface HeatmapProps {
  cells: HeatmapCell[];
  onSelectCell: (cell: HeatmapCell) => void;
  language?: AppLanguage;
}

const LEVEL_BG: Record<number, string> = {
  0: 'bg-[var(--color-heat-0)]',
  1: 'bg-[var(--color-heat-1)]',
  2: 'bg-[var(--color-heat-2)]',
  3: 'bg-[var(--color-heat-3)]',
};

const WEEKDAY_LABELS = ['Sun', '', 'Tue', '', 'Thu', '', 'Sat'] as const;

interface WeekColumn {
  weekIndex: number;
  monthLabel?: string;
  slots: (HeatmapCell | null)[];
}

export function Heatmap({ cells, onSelectCell, language = 'en' }: HeatmapProps) {
  const copy = getCopy(language);
  const [activeCell, setActiveCell] = useState<HeatmapCell | null>(null);

  const columns = useMemo<WeekColumn[]>(() => {
    if (cells.length === 0) return [];
    const leadingBlanks = dayOfWeek(cells[0].date);
    const totalSlots = leadingBlanks + cells.length;
    const weekCount = Math.ceil(totalSlots / 7);
    const cols: WeekColumn[] = [];
    const rawMonthStarts: { col: number; label: string }[] = [];
    let lastMonth = -1;

    for (let w = 0; w < weekCount; w++) {
      const slots: (HeatmapCell | null)[] = [];
      let monthRecorded = false;

      for (let d = 0; d < 7; d++) {
        const idx = w * 7 + d - leadingBlanks;
        if (idx < 0 || idx >= cells.length) {
          slots.push(null);
          continue;
        }
        const cell = cells[idx];
        slots.push(cell);
        const monthNum = Number(cell.date.slice(5, 7));
        if (!monthRecorded && monthNum !== lastMonth) {
          rawMonthStarts.push({ col: w, label: formatMonthShort(monthNum) });
          lastMonth = monthNum;
          monthRecorded = true;
        }
      }

      cols.push({ weekIndex: w, slots });
    }

    // Drop labels that sit fewer than 3 columns away from the next month label (e.g., Dec 26 vs Jan 1).
    for (let i = 0; i < rawMonthStarts.length; i++) {
      const curr = rawMonthStarts[i];
      const next = rawMonthStarts[i + 1];
      if (!next || next.col - curr.col >= 3) {
        cols[curr.col].monthLabel = curr.label;
      }
    }

    return cols;
  }, [cells]);

  const readoutCell = activeCell ?? cells.find((c) => c.isToday) ?? cells[0] ?? null;

  return (
    <div className="mt-4">
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[580px]">
          <div className="mb-1 flex pl-7">
            {columns.map((col) => (
              <div
                key={col.weekIndex}
                className="relative flex-1 text-[10px] leading-none text-[var(--color-ink-muted)]"
              >
                {col.monthLabel ? (
                  <span className="absolute left-0 top-0 whitespace-nowrap">
                    {col.monthLabel}
                  </span>
                ) : null}
              </div>
            ))}
          </div>

          <div className="mt-3 flex gap-1">
            <div
              className="grid w-6 shrink-0 grid-rows-7 gap-[2px] pr-1 text-right text-[9px] leading-none text-[var(--color-ink-muted)]"
              aria-hidden="true"
            >
              {WEEKDAY_LABELS.map((label, idx) => (
                <span key={idx} className="flex items-center justify-end">
                  {label}
                </span>
              ))}
            </div>

            <div
              className="grid flex-1 gap-[2px]"
              style={{
                gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
              }}
              role="grid"
              aria-label="Annual activity heatmap"
            >
              {columns.map((col) => (
                <div key={col.weekIndex} className="grid grid-rows-7 gap-[2px]" role="row">
                  {col.slots.map((cell, rowIdx) => {
                    if (!cell) {
                      return (
                        <div
                          key={`empty-${col.weekIndex}-${rowIdx}`}
                          className="aspect-square w-full"
                          aria-hidden="true"
                        />
                      );
                    }

                    const statusText = cell.isFuture
                      ? 'Future date, locked'
                      : cell.isToday
                        ? 'Today, editable'
                        : 'Past date, read-only';
                    const traceText =
                      cell.traceCount === 1 ? '1 trace' : `${cell.traceCount} traces`;
                    const ariaLabel = cell.isFuture
                      ? `${formatShortDate(cell.date)}: ${statusText}`
                      : `${formatShortDate(cell.date)}: ${formatLevelLabel(cell.level, language)}, ${traceText}. ${statusText}`;

                    if (cell.isFuture) {
                      return (
                        <button
                          key={cell.date}
                          type="button"
                          disabled
                          aria-label={ariaLabel}
                          className="aspect-square w-full rounded-[2px] bg-[var(--color-heat-future)] opacity-45"
                        />
                      );
                    }

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        aria-label={ariaLabel}
                        onClick={() => onSelectCell(cell)}
                        onMouseEnter={() => setActiveCell(cell)}
                        onFocus={() => setActiveCell(cell)}
                        onMouseLeave={() => setActiveCell(null)}
                        onBlur={() => setActiveCell(null)}
                        className={[
                          'aspect-square w-full rounded-[2px] transition-opacity',
                          LEVEL_BG[cell.level],
                          !cell.inRange ? 'opacity-25' : 'hover:opacity-85',
                          cell.isToday
                            ? 'relative z-10 ring-2 ring-[var(--color-accent)] shadow-[0_0_10px_var(--color-today-glow)]'
                            : '',
                        ].join(' ')}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]">
        <div className="tabular-nums" aria-live="polite">
          {readoutCell ? (
            <span>
              <span className="font-medium text-[var(--color-ink-secondary)]">
                {formatShortDate(readoutCell.date)}
              </span>
              {' '}&middot;{' '}
              {readoutCell.isToday
                ? copy.heatmap.today
                : readoutCell.isFuture
                  ? copy.heatmap.future
                  : copy.heatmap.readOnly}
              {' '}&middot; {formatLevelLabel(readoutCell.level, language)}
              {' '}&middot;{' '}
              {copy.heatmap.traceCount(readoutCell.traceCount)}
            </span>
          ) : (
            <span>{copy.heatmap.selectHint}</span>
          )}
        </div>

        <div className="flex items-center gap-1.5" aria-label="Heatmap intensity legend">
          <span>{copy.heatmap.empty}</span>
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[var(--color-heat-0)]" aria-hidden="true" />
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[var(--color-heat-1)]" aria-hidden="true" />
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[var(--color-heat-2)]" aria-hidden="true" />
          <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[var(--color-heat-3)]" aria-hidden="true" />
          <span>{copy.heatmap.optimal}</span>
        </div>
      </div>
    </div>
  );
}
