import { useMemo, useState, type FormEvent } from 'react';
import type { AppLanguage, UserConfig } from '../types/schema';
import { computeCycleBounds, formatShortDate } from '../lib/cycleMath';
import { useGlassSurface } from '../lib/glassRegistry';
import { getCopy } from '../lib/i18n';
import { JustTraceMark } from './Icons';

interface OnboardingModalProps {
  today: string;
  initialConfig: UserConfig;
  language: AppLanguage;
  onComplete: (config: UserConfig) => Promise<void>;
}

export function OnboardingModal({
  today,
  initialConfig,
  language,
  onComplete,
}: OnboardingModalProps) {
  const copy = getCopy(language);
  const [handle, setHandle] = useState(initialConfig.handle);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useGlassSurface<HTMLElement>('onboarding-panel', 0, 16, 10);

  const preview = useMemo(() => computeCycleBounds(today, 1, 1), [today]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanedHandle = handle.trim();
    if (!cleanedHandle) {
      setError('Enter a name or handle to personalize your log.');
      return;
    }
    if (cleanedHandle.length > 40) {
      setError('Handle must be 40 characters or fewer.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onComplete({
        ...initialConfig,
        onboarded: true,
        handle: cleanedHandle,
        cycleStartMonth: 1,
        cycleStartDay: 1,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save setup.');
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <section
        ref={panelRef}
        className="jt-glass-panel relative z-10 w-full max-w-[440px] rounded-[16px] p-6 sm:p-7"
      >
        <div className="flex items-center gap-3">
          <JustTraceMark size={28} />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--color-ink-primary)]">
              {copy.onboarding.welcome}
            </h1>
            <p className="text-sm text-[var(--color-ink-muted)]">
              {copy.onboarding.subtitle}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label
              htmlFor="onboarding-handle"
              className="mb-1.5 block text-sm font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.onboarding.nameLabel}
            </label>
            <input
              id="onboarding-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              maxLength={40}
              placeholder={copy.onboarding.namePlaceholder}
              autoFocus
              className="w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-3 py-2.5 text-sm text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] hover:border-[var(--color-border-strong)]"
            />
          </div>

          <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-3.5 text-sm">
            <p className="font-medium text-[var(--color-ink-primary)] tabular-nums">
              {formatShortDate(preview.startDate)} to {formatShortDate(preview.endDate)}
            </p>
            <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
              {preview.totalDays}-day annual cycle &middot; Day {preview.dayIndex} of{' '}
              {preview.cycleLabel}
            </p>
            <p className="mt-1.5 text-xs text-[var(--color-ink-muted)]">
              Defaults to the calendar year. Custom cycle start dates are available in Settings.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2 text-sm text-[var(--color-error)]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-[8px] bg-[var(--color-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--color-accent-ink)] transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-60"
          >
            {submitting ? copy.onboarding.saving : copy.onboarding.startButton}
          </button>
        </form>
      </section>
    </main>
  );
}
