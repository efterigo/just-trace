import { describe, expect, it } from 'vitest';
import {
  LAUNCH_UNLOCK_DATE,
  computeLaunchCountdown,
  isDateLaunchLocked,
} from './launchLock';

describe('launchLock', () => {
  it('locks dates strictly before 2026-12-26 and never re-locks after unlock', () => {
    expect(LAUNCH_UNLOCK_DATE).toBe('2026-12-26');
    expect(isDateLaunchLocked('2026-12-24')).toBe(true);
    expect(isDateLaunchLocked('2026-12-25')).toBe(true);
    expect(isDateLaunchLocked('2026-12-26')).toBe(false);
    expect(isDateLaunchLocked('2026-12-31')).toBe(false);
    expect(isDateLaunchLocked('2027-01-01')).toBe(false);
    expect(isDateLaunchLocked('2030-05-15')).toBe(false);
  });

  it('computes non-negative countdown before and after unlock', () => {
    const before = computeLaunchCountdown(new Date(2026, 11, 25, 18, 30, 0));
    expect(before.days).toBe(0);
    expect(before.hours).toBe(5);
    expect(before.minutes).toBe(30);
    expect(before.msRemaining).toBeGreaterThan(0);

    const after = computeLaunchCountdown(new Date(2026, 11, 26, 0, 1, 0));
    expect(after.days).toBe(0);
    expect(after.hours).toBe(0);
    expect(after.minutes).toBe(0);
    expect(after.msRemaining).toBe(0);
  });
});
