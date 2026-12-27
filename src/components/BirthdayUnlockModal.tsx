import { useState } from 'react';
import type { AppLanguage } from '../types/schema';
import { useGlassSurface } from '../lib/glassRegistry';
import { getCopy } from '../lib/i18n';
import { JustTraceMark } from './Icons';

interface BirthdayUnlockModalProps {
  language: AppLanguage;
  onAcknowledge: () => Promise<void>;
}

export function BirthdayUnlockModal({
  language,
  onAcknowledge,
}: BirthdayUnlockModalProps) {
  const copy = getCopy(language);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useGlassSurface<HTMLElement>('birthday-unlock-panel', 0, 16, 40);

  async function handleContinue() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAcknowledge();
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errors.saveStateFailed);
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--glass-scrim)] px-4 py-8 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="birthday-unlock-title"
    >
      <section
        ref={panelRef}
        className="jt-glass-panel relative z-10 w-full max-w-[420px] rounded-[16px] p-6 text-center sm:p-7"
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--color-border-strong)] bg-[var(--color-tile)]">
          <JustTraceMark size={24} />
        </div>

        <h2
          id="birthday-unlock-title"
          className="mt-5 text-lg font-semibold leading-snug tracking-tight text-[var(--color-ink-primary)]"
        >
          {copy.launchLock.birthdayTitle}
        </h2>

        <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)]">
          {copy.launchLock.birthdaySubtitle}
        </p>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2 text-xs text-[var(--color-error)]"
          >
            {error}
          </p>
        )}

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleContinue()}
          className="mt-6 w-full rounded-[8px] bg-[var(--color-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--color-accent-ink)] transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-60"
        >
          {saving ? copy.launchLock.opening : copy.launchLock.birthdayCta}
        </button>
      </section>
    </div>
  );
}
