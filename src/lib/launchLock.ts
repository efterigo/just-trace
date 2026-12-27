export const LAUNCH_UNLOCK_DATE = '2026-12-26';

export function isDateLaunchLocked(localDate: string | null | undefined): boolean {
  if (!localDate) return false;
  return localDate < LAUNCH_UNLOCK_DATE;
}

export interface LaunchCountdown {
  days: number;
  hours: number;
  minutes: number;
  msRemaining: number;
}

export function computeLaunchCountdown(now = new Date()): LaunchCountdown {
  const [y, m, d] = LAUNCH_UNLOCK_DATE.split('-').map(Number);
  const target = new Date(y, m - 1, d, 0, 0, 0, 0);
  const diff = Math.max(0, target.getTime() - now.getTime());
  const totalMinutes = Math.ceil(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  return { days, hours, minutes, msRemaining: diff };
}
