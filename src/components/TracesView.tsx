import { useEffect, useMemo, useState } from 'react';
import type { AppLanguage, AttachmentRef, CycleData } from '../types/schema';
import { formatShortDate, formatTimeShort } from '../lib/cycleMath';
import { formatAuditLabel, getCopy } from '../lib/i18n';
import { readImageDataUrl } from '../lib/ipc';
import { MarkdownText } from '../lib/markdown';
import { CloseIcon, LockIcon, PinStarIcon, SearchIcon } from './Icons';

interface TracesViewProps {
  cycle: CycleData;
  today: string;
  allTags: string[];
  onOpenDay: (date: string) => void;
  language: AppLanguage;
}

function TraceImagePreview({
  attachment,
  onZoom,
}: {
  attachment: AttachmentRef;
  onZoom: (src: string, alt: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    readImageDataUrl(attachment.relativePath)
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attachment.relativePath]);

  if (failed) {
    return (
      <span className="inline-flex h-16 w-20 items-center justify-center rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] text-[10px] text-[var(--color-ink-muted)]">
        Missing
      </span>
    );
  }
  if (!src) {
    return <span className="inline-block h-16 w-20 animate-pulse rounded-[6px] bg-[var(--color-card)]" />;
  }
  return (
    <button
      type="button"
      onClick={() => onZoom(src, `Attachment from ${formatTimeShort(attachment.createdAt)}`)}
      aria-label="Open full-size image preview"
      className="overflow-hidden rounded-[6px] border border-[var(--color-border-subtle)] hover:border-[var(--color-accent)]"
    >
      <img
        src={src}
        alt={`Trace image from ${formatTimeShort(attachment.createdAt)}`}
        width={80}
        height={64}
        className="h-16 w-20 object-cover"
      />
    </button>
  );
}

export function TracesView({ cycle, today, allTags, onOpenDay, language }: TracesViewProps) {
  const copy = getCopy(language);
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [highlightsOnly, setHighlightsOnly] = useState(false);
  const [zoomed, setZoomed] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomed]);

  const totalCycleDaysWithData = useMemo(
    () =>
      Object.values(cycle.days).filter(
        (d) => d.date <= today && (d.traces.length > 0 || d.audit)
      ).length,
    [cycle.days, today]
  );

  const filteredDays = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(cycle.days)
      .filter((day) => day.date <= today && (day.traces.length > 0 || day.audit))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((day) => {
        const traces = day.traces.filter((t) => {
          if (highlightsOnly && !t.highlighted) return false;
          if (selectedTag && !t.tags.includes(selectedTag)) return false;
          if (!q) return true;
          return (
            t.content.toLowerCase().includes(q) ||
            t.tags.some((tag) => tag.toLowerCase().includes(q)) ||
            (t.mood?.toLowerCase().includes(q) ?? false)
          );
        });

        const auditMatches =
          !highlightsOnly &&
          Boolean(day.audit) &&
          (!selectedTag || (day.audit?.tags.includes(selectedTag) ?? false)) &&
          (!q || (day.audit?.summary.toLowerCase().includes(q) ?? false));

        if (traces.length === 0 && !auditMatches) return null;
        return { day, traces, showAudit: Boolean(day.audit) && !highlightsOnly };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [cycle.days, today, query, selectedTag, highlightsOnly]);

  const hasFilters = Boolean(query.trim() || selectedTag || highlightsOnly);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <label htmlFor="traces-search" className="sr-only">
            Search traces
          </label>
          <SearchIcon
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]"
          />
          <input
            id="traces-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={copy.traces.searchPlaceholder}
            className="w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] py-1.5 pl-8 pr-3 text-xs text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] hover:border-[var(--color-border-strong)]"
          />
        </div>

        <div>
          <label htmlFor="traces-tag-filter" className="sr-only">
            Filter traces by tag
          </label>
          <select
            id="traces-tag-filter"
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value)}
            className="jt-select rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] py-1.5 pl-3 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-border-strong)]"
          >
            <option value="">{copy.traces.allTags}</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          aria-pressed={highlightsOnly}
          onClick={() => setHighlightsOnly((prev) => !prev)}
          className={[
            'inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-xs font-medium transition-colors',
            highlightsOnly
              ? 'border-[var(--color-accent)] bg-[var(--color-highlight-bg)] text-[var(--color-highlight)]'
              : 'border-[var(--color-border-subtle)] bg-[var(--color-tile)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
          ].join(' ')}
        >
          <PinStarIcon size={12} filled={highlightsOnly} />
          {copy.traces.pinnedOnly}
        </button>
      </div>

      {totalCycleDaysWithData === 0 ? (
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-4 py-10 text-center">
          <p className="text-sm font-medium text-[var(--color-ink-primary)]">
            {copy.traces.noTracesYet}
          </p>
        </div>
      ) : filteredDays.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-4 py-10 text-center">
          <p className="text-sm font-medium text-[var(--color-ink-primary)]">
            {copy.traces.noMatchingTraces}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedTag('');
                setHighlightsOnly(false);
              }}
              className="mt-3 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)]"
            >
              {copy.chatStream.clearView}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredDays.map(({ day, traces, showAudit }) => {
            const isToday = day.date === today;
            return (
              <article
                key={day.date}
                className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2.5">
                  <div className="flex items-center gap-2">
                    {!isToday && (
                      <LockIcon size={13} className="text-[var(--color-ink-muted)]" />
                    )}
                    <h2 className="text-sm font-semibold text-[var(--color-ink-primary)] tabular-nums">
                      {formatShortDate(day.date)}
                    </h2>
                    <span className="text-[11px] text-[var(--color-ink-muted)]">
                      {isToday ? copy.traces.todayEditable : copy.traces.readOnly}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDay(day.date)}
                    className="rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink-primary)]"
                  >
                    {copy.traces.openDay}
                  </button>
                </div>

                {showAudit && day.audit && (
                  <div className="mt-3 rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[var(--color-accent)]">
                        {copy.traces.dailyAudit} &middot; {formatAuditLabel(day.audit.label, language)} ({day.audit.level}/3)
                      </span>
                      <span className="text-[var(--color-ink-muted)]">
                        {day.audit.source === 'ai' ? day.audit.provider ?? 'AI' : copy.traces.offline}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-secondary)]">
                      {day.audit.summary}
                    </p>
                  </div>
                )}

                {traces.length > 0 && (
                  <div className="mt-3 space-y-2.5">
                    {traces.map((trace) => (
                      <div
                        key={trace.id}
                        className="border-t border-[var(--color-border-subtle)] pt-2.5 first:border-t-0 first:pt-0"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-ink-muted)]">
                          <span className="tabular-nums">{formatTimeShort(trace.createdAt)}</span>
                          {trace.mood && (
                            <span className="rounded bg-[var(--color-card)] px-1.5 py-0.5 text-[var(--color-ink-secondary)]">
                              {trace.mood}
                            </span>
                          )}
                          {trace.highlighted && (
                            <span className="inline-flex items-center gap-1 text-[var(--color-highlight)]">
                              <PinStarIcon size={11} filled />
                              Highlight
                            </span>
                          )}
                        </div>
                        {trace.content && (
                          <div className="mt-1.5">
                            <MarkdownText content={trace.content} />
                          </div>
                        )}
                        {trace.attachments.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {trace.attachments.map((att) => (
                              <TraceImagePreview
                                key={att.id}
                                attachment={att}
                                onZoom={(src, alt) => setZoomed({ src, alt })}
                              />
                            ))}
                          </div>
                        )}
                        {trace.tags.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {trace.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-[var(--color-card)] px-1.5 py-0.5 text-[10px] text-[var(--color-ink-muted)]"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {zoomed && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--glass-scrim)] p-6 backdrop-blur-sm"
          onClick={() => setZoomed(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Full-size attachment preview"
        >
          <button
            type="button"
            onClick={() => setZoomed(null)}
            aria-label="Close image preview"
            className="absolute right-4 top-4 rounded-[8px] bg-[var(--color-card)] p-2 text-[var(--color-ink-primary)] hover:bg-[var(--color-tile)]"
          >
            <CloseIcon size={20} />
          </button>
          <img
            src={zoomed.src}
            alt={zoomed.alt}
            className="max-h-[90dvh] max-w-[90vw] rounded-[10px] border border-[var(--color-border-strong)] object-contain"
          />
        </div>
      )}
    </div>
  );
}
