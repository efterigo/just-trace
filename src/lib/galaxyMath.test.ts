import { describe, expect, it } from 'vitest';
import type { AuditLevel, CycleData, DayRecord } from '../types/schema';
import { addDays } from './cycleMath';
import { buildGalaxyStarfield } from './galaxyMath';

function emptyCycle(): CycleData {
  return {
    schemaVersion: 1,
    cycleId: '2026-01-01_2026-12-31',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    cycleYear: 2026,
    days: {},
  };
}

function populatedCycle(activeDayCount = 200, highlightCount = 6): CycleData {
  const days: Record<string, DayRecord> = {};
  for (let i = 0; i < activeDayCount; i++) {
    const date = addDays('2026-01-01', i);
    const level = ((i % 3) + 1) as AuditLevel;
    const highlighted = i < highlightCount;
    days[date] = {
      date,
      manualLevel: level,
      traces: [
        {
          id: `trace-${i}`,
          content: `Daily entry ${i + 1}`,
          createdAt: `${date}T12:00:00Z`,
          updatedAt: `${date}T12:00:00Z`,
          tags: ['#build'],
          highlighted,
          attachments: [],
        },
      ],
    };
  }
  return {
    schemaVersion: 1,
    cycleId: '2026-01-01_2026-12-31',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    cycleYear: 2026,
    days,
  };
}

describe('buildGalaxyStarfield', () => {
  it('renders a quiet core and background field even on an empty Day 1 cycle', () => {
    const empty = buildGalaxyStarfield(emptyCycle(), '2026-01-01');
    expect(empty.activeDaysCount).toBe(0);
    expect(empty.highlightCount).toBe(0);
    expect(empty.totalStars).toBeGreaterThan(900);
    expect(empty.positions.length).toBe(empty.totalStars * 3);
    expect(empty.colors.length).toBe(empty.totalStars * 3);
  });

  it('grows star density and pulsar highlights as active days and traces increase', () => {
    const empty = buildGalaxyStarfield(emptyCycle(), '2026-12-24');
    const cycle = populatedCycle(200, 6);
    const full = buildGalaxyStarfield(cycle, '2026-12-24');

    expect(full.activeDaysCount).toBe(200);
    expect(full.highlightCount).toBe(6);
    expect(full.totalStars).toBeGreaterThan(empty.totalStars + 5000);
  });

  it('produces pure monochrome bright stars in dark mode and ink stars in light mode', () => {
    const cycle = populatedCycle(200, 6);
    const dark = buildGalaxyStarfield(cycle, '2026-12-24', 'dark');
    const light = buildGalaxyStarfield(cycle, '2026-12-24', 'light');

    const avgLuminance = (colors: Float32Array) => {
      let sum = 0;
      let maxSpread = 0;
      const count = colors.length / 3;
      for (let i = 0; i < count; i++) {
        const r = colors[i * 3];
        const g = colors[i * 3 + 1];
        const b = colors[i * 3 + 2];
        sum += (r + g + b) / 3;
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        if (spread > maxSpread) maxSpread = spread;
      }
      return { mean: sum / count, maxSpread };
    };

    const darkStats = avgLuminance(dark.colors);
    const lightStats = avgLuminance(light.colors);

    expect(darkStats.mean).toBeGreaterThan(0.55);
    expect(lightStats.mean).toBeLessThan(0.45);
    expect(darkStats.maxSpread).toBeLessThan(0.06);
    expect(lightStats.maxSpread).toBeLessThan(0.06);
  });
});
