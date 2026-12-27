import { useEffect, useRef, useState } from 'react';
import { getLocalToday } from '../lib/ipc';
import {
  LAUNCH_UNLOCK_DATE,
  computeLaunchCountdown,
  isDateLaunchLocked,
  type LaunchCountdown,
} from '../lib/launchLock';

export {
  LAUNCH_UNLOCK_DATE,
  computeLaunchCountdown,
  isDateLaunchLocked,
  type LaunchCountdown,
};

export function useLaunchCountdown(locked: boolean): LaunchCountdown {
  const [countdown, setCountdown] = useState<LaunchCountdown>(() => computeLaunchCountdown());

  useEffect(() => {
    if (!locked) return;
    setCountdown(computeLaunchCountdown());
    const id = window.setInterval(() => {
      setCountdown(computeLaunchCountdown());
    }, 30_000);
    return () => window.clearInterval(id);
  }, [locked]);

  return countdown;
}

function msUntilNextLocalMidnight(): number {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

export function useMidnightClock(
  currentToday: string | null,
  onDateRollover: (newToday: string) => void
): void {
  const callbackRef = useRef(onDateRollover);
  callbackRef.current = onDateRollover;

  useEffect(() => {
    if (!currentToday) return;
    let cancelled = false;

    async function checkClock() {
      try {
        const latest = await getLocalToday();
        if (!cancelled && latest !== currentToday) {
          callbackRef.current(latest);
        }
      } catch {
        // Ignore transient clock lookup errors; next tick retries.
      }
    }

    const midnightTimer = window.setTimeout(() => {
      void checkClock();
    }, msUntilNextLocalMidnight());

    const interval = window.setInterval(() => {
      void checkClock();
    }, 30_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkClock();
      }
    };
    const onFocus = () => {
      void checkClock();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      window.clearTimeout(midnightTimer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [currentToday]);
}
