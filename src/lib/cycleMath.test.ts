import { describe, expect, it } from 'vitest';
import type { CycleData, DayRecord } from '../types/schema';
import {
  buildCycleCalendar,
  buildMonthGrid,
  computeCycleBounds,
  computeOverviewStats,
  computeOverviewVisuals,
  daysInMonthOfYear,
  extractHashtagsFromText,
  formatCycleLabel,
  getDayEffectiveLevel,
  weekdayOrder,
} from './cycleMath';

function makeCycle(days: Record<string, DayRecord>): CycleData {
  return {
    schemaVersion: 1,
    cycleId: '2026-01-01_2026-12-31',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    cycleYear: 2026,
    days,
  };
}

function makeDay(date: string, count: number, tags: string[] = [], highlighted = false): DayRecord {
  return {
    date,
    traces: Array.from({ length: count }, (_, i) => ({
      id: `${date}-${i}`,
      content: `Trace ${i + 1}`,
      createdAt: `${date}T10:00:00Z`,
      updatedAt: `${date}T10:00:00Z`,
      tags,
      highlighted: i === 0 && highlighted,
      attachments: [],
    })),
  };
}

describe('computeCycleBounds', () => {
  it('defaults to standard Jan 1 to Dec 31 calendar year', () => {
    const b = computeCycleBounds('2026-12-24');
    expect(b.startDate).toBe('2026-01-01');
    expect(b.endDate).toBe('2026-12-31');
    expect(b.cycleLabel).toBe('2026');
    expect(b.totalDays).toBe(365);
    expect(b.dayIndex).toBe(358);
    expect(b.daysRemaining).toBe(7);
  });

  it('anchors custom cycle start date before start day to previous year', () => {
    const b = computeCycleBounds('2026-12-24', 12, 26);
    expect(b.startDate).toBe('2025-12-26');
    expect(b.endDate).toBe('2026-12-25');
    expect(b.cycleLabel).toBe('2025/2026');
    expect(b.totalDays).toBe(365);
    expect(b.dayIndex).toBe(364);
    expect(b.daysRemaining).toBe(1);
  });

  it('rolls custom cycle forward on exact cycle start date', () => {
    const b = computeCycleBounds('2026-12-26', 12, 26);
    expect(b.startDate).toBe('2026-12-26');
    expect(b.endDate).toBe('2027-12-25');
    expect(b.dayIndex).toBe(1);
    expect(b.daysRemaining).toBe(364);
  });

  it('counts 366 days across leap day', () => {
    const b = computeCycleBounds('2024-03-10', 1, 1);
    expect(b.totalDays).toBe(366);
    expect(formatCycleLabel(b.startDate, b.endDate)).toBe('2024');
  });

  it('clamps Feb 29 start date to Feb 28 in non-leap year', () => {
    const b = computeCycleBounds('2026-02-28', 2, 29);
    expect(b.startDate).toBe('2026-02-28');
    expect(b.endDate).toBe('2027-02-27');
  });
});

describe('calendar grid math', () => {
  it('aligns Dec 2026 to Tuesday for Sunday and Monday week starts', () => {
    // Dec 1, 2026 is a Tuesday.
    const sun = buildMonthGrid(2026, 11, 0);
    expect(sun.slice(0, 2)).toEqual([null, null]);
    expect(sun[2]).toBe(1);
    const mon = buildMonthGrid(2026, 11, 1);
    expect(mon[0]).toBeNull();
    expect(mon[1]).toBe(1);
    expect(sun.filter((c) => c !== null).length).toBe(31);
  });

  it('handles leap years and century rules', () => {
    expect(daysInMonthOfYear(2028, 1)).toBe(29);
    expect(daysInMonthOfYear(2026, 1)).toBe(28);
    expect(daysInMonthOfYear(2100, 1)).toBe(28);
    expect(daysInMonthOfYear(2000, 1)).toBe(29);
  });

  it('starts Feb 2026 on Sunday with no leading blanks', () => {
    // Feb 1, 2026 is a Sunday.
    expect(buildMonthGrid(2026, 1, 0)[0]).toBe(1);
    expect(buildMonthGrid(2026, 1, 1).slice(0, 6)).toEqual([null, null, null, null, null, null]);
  });

  it('orders weekday columns from the chosen start', () => {
    expect(weekdayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });
});

describe('getDayEffectiveLevel', () => {
  it('prioritizes AI audit over manual level over trace count', () => {
    const day: DayRecord = {
      ...makeDay('2026-12-24', 1, ['#build']),
      manualLevel: 2,
      audit: {
        level: 3,
        label: 'Optimal',
        summary: 'Strong day.',
        tags: ['#build'],
        mood: 'Flow',
        source: 'ai',
        provider: 'gemini',
        createdAt: '2026-12-24T22:00:00Z',
        answers: {
          accomplished: 'Shipped core',
          sleep: '7.5h',
          nutrition: 'Good',
          highlightOrBlocker: 'None',
          overallVibe: 'Good',
        },
      },
    };
    expect(getDayEffectiveLevel(day, null)).toBe(3);
    expect(getDayEffectiveLevel({ ...day, audit: undefined }, null)).toBe(2);
    expect(getDayEffectiveLevel({ ...day, audit: undefined, manualLevel: undefined }, null)).toBe(1);
  });

  it('filters level by selected tag', () => {
    const day = makeDay('2026-12-24', 2, ['#study']);
    expect(getDayEffectiveLevel(day, '#study')).toBe(2);
    expect(getDayEffectiveLevel(day, '#build')).toBe(0);
  });
});

describe('extractHashtagsFromText', () => {
  it('extracts normalized inline tags without duplicates', () => {
    expect(extractHashtagsFromText('Shipped #Build and #build plus #health-check!')).toEqual([
      '#build',
      '#health-check',
    ]);
  });
});

describe('buildCycleCalendar & computeOverviewStats', () => {
  it('preserves streak from yesterday when today has no trace yet', () => {
    const cycle = makeCycle({
      '2026-12-21': makeDay('2026-12-21', 1, ['#build'], true),
      '2026-12-22': makeDay('2026-12-22', 2, ['#build', '#study']),
      '2026-12-23': makeDay('2026-12-23', 1, ['#build']),
    });
    const cells = buildCycleCalendar(cycle, '2026-12-24', null, 'year');
    const stats = computeOverviewStats(cells, '2026-12-24', 'year', cycle);

    expect(stats.activeDays).toBe(3);
    expect(stats.currentStreak).toBe(3);
    expect(stats.bestStreak).toBe(3);
    expect(stats.totalTraces).toBe(4);
    expect(stats.highlights).toBe(1);
    expect(stats.topTag).toEqual({ tag: '#build', count: 4 });
  });

  it('filters stats cleanly for 7d range', () => {
    const cycle = makeCycle({
      '2026-12-01': makeDay('2026-12-01', 3, ['#life']),
      '2026-12-23': makeDay('2026-12-23', 1, ['#build']),
      '2026-12-24': makeDay('2026-12-24', 2, ['#build'], true),
    });
    const cells = buildCycleCalendar(cycle, '2026-12-24', null, '7d');
    const stats = computeOverviewStats(cells, '2026-12-24', '7d', cycle);

    expect(stats.elapsedDays).toBe(7);
    expect(stats.activeDays).toBe(2);
    expect(stats.totalTraces).toBe(3);
    expect(stats.highlights).toBe(1);
    expect(stats.consistencyPct).toBe(29);
    expect(stats.topTag).toEqual({ tag: '#build', count: 3 });
  });

  it('computes 14-day sparkline, level distribution, and weekday rhythm', () => {
    const cycle = makeCycle({
      '2026-12-22': makeDay('2026-12-22', 1, ['#build']), // Tue, level 1
      '2026-12-23': makeDay('2026-12-23', 2, ['#build']), // Wed, level 2
      '2026-12-24': makeDay('2026-12-24', 3, ['#build'], true), // Thu, level 3
    });
    const cells = buildCycleCalendar(cycle, '2026-12-24', null, '7d');
    const visuals = computeOverviewVisuals(cells, '2026-12-24', '7d');

    expect(visuals.spark14).toHaveLength(14);
    expect(visuals.spark14[13]).toEqual({ date: '2026-12-24', count: 3, isToday: true });
    expect(visuals.spark14[12].count).toBe(2);
    expect(visuals.spark14[11].count).toBe(1);
    expect(visuals.spark14[0].count).toBe(0);
    expect(visuals.levels).toEqual({ l1: 1, l2: 1, l3: 1, total: 3 });
    expect(visuals.peakWeekday).toBe(4);
    expect(visuals.weekdayAvg[4]).toBe(3);
  });
});
