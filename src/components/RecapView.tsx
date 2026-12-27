import { useMemo, useState } from 'react';
import type { AnnualRecapCache, AppLanguage, CycleData, UserConfig } from '../types/schema';
import {
  buildCycleCalendar,
  computeOverviewStats,
  formatCycleLabel,
  formatShortDate,
} from '../lib/cycleMath';
import { renderRecapHeatmapPng } from '../lib/exportPng';
import { getCopy } from '../lib/i18n';
import { generateAnnualRecap, saveRecapPng } from '../lib/ipc';
import type { ThemeMode } from '../lib/theme';
import { Heatmap } from './Heatmap';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  LockIcon,
  PinStarIcon,
} from './Icons';

interface RecapViewProps {
  config: UserConfig;
  cycle: CycleData;
  today: string;
  daysRemaining: number;
  theme: ThemeMode;
  language: AppLanguage;
  onRecapUpdated: (recap: AnnualRecapCache) => void;
}

export function RecapView({
  config,
  cycle,
  today,
  daysRemaining,
  theme,
  language,
  onRecapUpdated,
}: RecapViewProps) {
  const copy = getCopy(language);
  const slideLabels = copy.recap.slides;
  const [slideIndex, setSlideIndex] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [recapWarning, setRecapWarning] = useState<string | null>(null);

  const isUnlocked = daysRemaining === 0;
  const cycleLabel = formatCycleLabel(cycle.startDate, cycle.endDate);

  const cells = useMemo(
    () => buildCycleCalendar(cycle, today, null, 'year'),
    [cycle, today]
  );

  const stats = useMemo(
    () => computeOverviewStats(cells, today, 'year', cycle),
    [cells, today, cycle]
  );

  const highlights = useMemo(() => {
    const items: {
      date: string;
      content: string;
      mood?: string;
      tags: string[];
    }[] = [];
    const sortedDates = Object.keys(cycle.days).sort();
    for (const date of sortedDates) {
      const day = cycle.days[date];
      for (const trace of day.traces) {
        if (trace.highlighted) {
          items.push({
            date,
            content: trace.content,
            mood: trace.mood,
            tags: trace.tags,
          });
        }
      }
    }
    return items;
  }, [cycle.days]);

  const recap = cycle.recap;

  async function handleExportPng() {
    setExporting(true);
    setExportStatus(null);
    try {
      const base64 = await renderRecapHeatmapPng({
        handle: config.handle,
        cycle,
        cells,
        stats,
        theme,
      });
      const safeSlug = cycleLabel.replace('/', '-');
      const filename = `just-trace-${safeSlug}.png`;
      const result = await saveRecapPng(filename, base64);
      setExportStatus({
        kind: 'ok',
        text: `Saved 2x PNG to ${result.savedPath}`,
      });
    } catch (err) {
      setExportStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : copy.errors.exportPngFailed,
      });
    } finally {
      setExporting(false);
    }
  }

  async function handleGenerateRecap(forceRefresh: boolean) {
    setGenerating(true);
    setRecapWarning(null);
    try {
      const outcome = await generateAnnualRecap(cycle.cycleId, forceRefresh);
      onRecapUpdated(outcome.recap);
      if (outcome.warning) setRecapWarning(outcome.warning);
    } catch (err) {
      setRecapWarning(err instanceof Error ? err.message : copy.errors.generateRecapFailed);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
            {copy.recap.title(cycleLabel)}
          </h2>
          <p className="text-xs text-[var(--color-ink-muted)] tabular-nums">
            {formatShortDate(cycle.startDate)} {copy.recap.to}{' '}
            {formatShortDate(cycle.endDate)}
          </p>
        </div>
      </div>

      {!isUnlocked ? (
        <div className="rounded-[12px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-6 py-12 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-secondary)]">
            <LockIcon size={20} />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[var(--color-ink-primary)] tabular-nums">
            {copy.recap.unlocksOn(formatShortDate(cycle.endDate))}
          </h3>
          <p className="mt-1.5 text-sm text-[var(--color-ink-muted)] tabular-nums">
            {copy.recap.daysRemaining(daysRemaining)}
          </p>
          <p className="mx-auto mt-2 max-w-sm text-xs text-[var(--color-ink-muted)]">
            {copy.recap.lockedDesc}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Recap slides">
              {slideLabels.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={slideIndex === idx}
                  onClick={() => setSlideIndex(idx)}
                  className={[
                    'rounded-[6px] px-2.5 py-1 text-xs font-medium',
                    slideIndex === idx
                      ? 'bg-[var(--color-ink-primary)] text-[var(--color-accent-ink)]'
                      : 'bg-[var(--color-tile)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                  ].join(' ')}
                >
                  {idx + 1}. {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous slide"
                disabled={slideIndex === 0}
                onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
                className="rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-1.5 text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] disabled:opacity-40"
              >
                <ChevronLeftIcon size={15} />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                disabled={slideIndex === slideLabels.length - 1}
                onClick={() =>
                  setSlideIndex((i) => Math.min(slideLabels.length - 1, i + 1))
                }
                className="rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-1.5 text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] disabled:opacity-40"
              >
                <ChevronRightIcon size={15} />
              </button>
            </div>
          </div>

          <div className="rounded-[12px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-5">
            {slideIndex === 0 && (
              <div>
                <h3 className="text-base font-semibold text-[var(--color-ink-primary)]">
                  {copy.recap.theNumbers}
                </h3>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  {copy.recap.numbersSub(cycleLabel)}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {[
                    { label: copy.overview.activeDays, value: String(stats.activeDays) },
                    { label: copy.recap.bestStreak, value: `${stats.bestStreak}${language === 'id' ? 'h' : 'd'}` },
                    { label: copy.overview.totalTraces, value: String(stats.totalTraces) },
                    { label: copy.overview.highlights, value: String(stats.highlights) },
                    { label: copy.overview.consistency, value: `${stats.consistencyPct}%` },
                    { label: copy.overview.topTag, value: stats.topTag?.tag ?? copy.overview.none },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] p-3.5"
                    >
                      <p className="text-xs text-[var(--color-ink-muted)]">{s.label}</p>
                      <p className="mt-1 text-2xl font-semibold text-[var(--color-ink-primary)] tabular-nums">
                        {s.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {slideIndex === 1 && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--color-ink-primary)]">
                      {copy.recap.fullYearHeatmap}
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                      {copy.recap.exportDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportPng()}
                    className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-55"
                  >
                    <DownloadIcon size={14} />
                    {exporting ? copy.recap.exporting : copy.recap.exportPng}
                  </button>
                </div>

                <Heatmap cells={cells} onSelectCell={() => {}} language={language} />

                {exportStatus && (
                  <p
                    role={exportStatus.kind === 'err' ? 'alert' : 'status'}
                    className={[
                      'mt-3 rounded-[8px] border px-3 py-2 text-xs',
                      exportStatus.kind === 'err'
                        ? 'border-[var(--color-error-border)] bg-[var(--color-error-bg)] text-[var(--color-error)]'
                        : 'border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-primary)]',
                    ].join(' ')}
                  >
                    {exportStatus.text}
                  </p>
                )}
              </div>
            )}

            {slideIndex === 2 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-[var(--color-ink-primary)]">
                    {copy.recap.didYouGrow}
                  </h3>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => void handleGenerateRecap(Boolean(recap))}
                    className="rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)] disabled:opacity-55"
                  >
                    {generating
                      ? copy.recap.generating
                      : recap
                        ? copy.recap.refreshSummary
                        : copy.recap.generateComparison}
                  </button>
                </div>

                {recapWarning && (
                  <p
                    role="alert"
                    className="rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2 text-xs text-[var(--color-error)]"
                  >
                    {recapWarning}
                  </p>
                )}

                <p className="text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                  {recap?.growthComparison ?? copy.recap.growthPlaceholder}
                </p>
                <p className="text-xs text-[var(--color-ink-muted)]">
                  {recap?.source === 'ai' ? copy.recap.sourceAi : copy.recap.sourceLocal}
                </p>
              </div>
            )}

            {slideIndex === 3 && (
              <div>
                <h3 className="text-base font-semibold text-[var(--color-ink-primary)]">
                  {copy.recap.coreMemories}
                </h3>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  {copy.recap.memoriesSub(cycleLabel)}
                </p>
                {highlights.length === 0 ? (
                  <p className="mt-4 text-sm text-[var(--color-ink-muted)]">
                    {copy.recap.noHighlights}
                  </p>
                ) : (
                  <ol className="mt-4 space-y-2.5">
                    {highlights.map((item, idx) => (
                      <li
                        key={`${item.date}-${idx}`}
                        className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] p-3"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-ink-muted)]">
                          <PinStarIcon size={12} filled className="text-[var(--color-highlight)]" />
                          <span className="font-medium text-[var(--color-ink-primary)] tabular-nums">
                            {formatShortDate(item.date)}
                          </span>
                          {item.mood && <span>&middot; {item.mood}</span>}
                        </div>
                        <p className="mt-1.5 text-sm text-[var(--color-ink-secondary)]">
                          {item.content}
                        </p>
                        {item.tags.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {item.tags.map((t) => (
                              <span
                                key={t}
                                className="rounded bg-[var(--color-tile)] px-1.5 py-0.5 text-[10px] text-[var(--color-ink-muted)]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {slideIndex === 4 && (
              <div className="space-y-4 py-2 text-center">
                <p className="text-xs text-[var(--color-ink-muted)]">
                  {copy.recap.personaLabel(cycleLabel)}
                </p>
                <h3 className="text-2xl font-semibold tracking-tight text-[var(--color-accent)]">
                  {recap?.personaTitle ?? 'Steady Archivist'}
                </h3>
                <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                  {recap?.closingNote ?? copy.recap.closingPlaceholder}
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportPng()}
                    className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-55"
                  >
                    <DownloadIcon size={14} />
                    {exporting ? copy.recap.exporting : copy.recap.exportHeatmapPng}
                  </button>
                </div>
                {exportStatus && (
                  <p
                    role={exportStatus.kind === 'err' ? 'alert' : 'status'}
                    className="text-xs text-[var(--color-ink-muted)]"
                  >
                    {exportStatus.text}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
