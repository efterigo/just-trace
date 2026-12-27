import { useEffect, useState } from 'react';
import {
  MOODS,
  type AppLanguage,
  type AttachmentRef,
  type AuditLevel,
  type DayRecord,
  type Mood,
  type TraceEntry,
  type UpdateTraceInput,
} from '../types/schema';
import {
  formatShortDate,
  formatTimeShort,
  getDayEffectiveLevel,
} from '../lib/cycleMath';
import { formatLevelLabel, getCopy } from '../lib/i18n';
import { readImageDataUrl } from '../lib/ipc';
import { MarkdownText } from '../lib/markdown';
import { CloseIcon, EditIcon, LockIcon, PinStarIcon, TrashIcon } from './Icons';

interface DayDetailDrawerProps {
  date: string;
  isToday: boolean;
  record?: DayRecord;
  onClose: () => void;
  onUpdateTrace: (input: UpdateTraceInput) => Promise<void>;
  onDeleteTrace: (date: string, traceId: string) => Promise<void>;
  onSetManualLevel: (level: AuditLevel | null) => Promise<void>;
  language: AppLanguage;
  launchLocked?: boolean;
}

function AttachmentThumbnail({
  attachment,
  onZoom,
}: {
  attachment: AttachmentRef;
  onZoom: (src: string, alt: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    readImageDataUrl(attachment.relativePath)
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attachment.relativePath]);

  if (error) {
    return (
      <div className="flex h-20 w-24 items-center justify-center rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-2 text-center text-[11px] text-[var(--color-ink-muted)]">
        Image missing
      </div>
    );
  }

  if (!src) {
    return (
      <div
        className="h-20 w-24 animate-pulse rounded-[8px] bg-[var(--color-tile)]"
        aria-label="Loading attachment"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => onZoom(src, `Attachment from ${formatTimeShort(attachment.createdAt)}`)}
      className="overflow-hidden rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] hover:border-[var(--color-accent)]"
      aria-label="Open full-size image preview"
    >
      <img
        src={src}
        alt={`Trace attachment saved at ${formatTimeShort(attachment.createdAt)}`}
        width={96}
        height={80}
        className="h-20 w-24 object-cover"
      />
    </button>
  );
}

export function DayDetailDrawer({
  date,
  isToday,
  record,
  onClose,
  onUpdateTrace,
  onDeleteTrace,
  onSetManualLevel,
  language,
  launchLocked = false,
}: DayDetailDrawerProps) {
  const copy = getCopy(language);
  const canMutate = isToday && !launchLocked;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editMood, setEditMood] = useState<Mood | undefined>(undefined);
  const [editTagsText, setEditTagsText] = useState('');
  const [editHighlighted, setEditHighlighted] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomed) {
          setZoomed(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, zoomed]);

  const effectiveLevel = getDayEffectiveLevel(record, null);
  const traces = record?.traces ?? [];
  const hasAudit = Boolean(record?.audit);
  const isEmpty = traces.length === 0 && !hasAudit;

  function startEdit(trace: TraceEntry) {
    setEditingId(trace.id);
    setEditContent(trace.content);
    setEditMood(trace.mood);
    setEditTagsText(trace.tags.join(' '));
    setEditHighlighted(trace.highlighted);
    setConfirmDeleteId(null);
    setActionError(null);
  }

  async function submitEdit(traceId: string) {
    setActionError(null);
    setBusyId(traceId);
    try {
      const tags = editTagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      await onUpdateTrace({
        date,
        traceId,
        content: editContent,
        mood: editMood,
        tags,
        highlighted: editHighlighted,
      });
      setEditingId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : copy.errors.updateTraceFailed);
    } finally {
      setBusyId(null);
    }
  }

  async function toggleHighlight(trace: TraceEntry) {
    setActionError(null);
    setBusyId(trace.id);
    try {
      await onUpdateTrace({
        date,
        traceId: trace.id,
        content: trace.content,
        mood: trace.mood,
        tags: trace.tags,
        highlighted: !trace.highlighted,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : copy.errors.updateHighlightFailed);
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete(traceId: string) {
    setActionError(null);
    setBusyId(traceId);
    try {
      await onDeleteTrace(date, traceId);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : copy.errors.deleteTraceFailed);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[var(--glass-scrim)] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-drawer-title"
        className="flex h-full w-full max-w-[440px] flex-col border-l border-[var(--color-border-strong)] bg-[var(--color-card)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              {!canMutate && (
                <LockIcon size={15} className="shrink-0 text-[var(--color-ink-muted)]" />
              )}
              <h2
                id="day-drawer-title"
                className="text-base font-semibold text-[var(--color-ink-primary)] tabular-nums"
              >
                {formatShortDate(date)}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
              {canMutate
                ? `${copy.drawer.todayBadge} · ${formatLevelLabel(effectiveLevel, language)}`
                : launchLocked && isToday
                  ? copy.launchLock.lockedActionNotice
                  : `${copy.drawer.readOnlyBadge} · ${formatLevelLabel(effectiveLevel, language)}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.drawer.closeAria}
            className="rounded-[8px] p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)] hover:text-[var(--color-ink-primary)]"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {canMutate && (
            <div className="mb-4 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
                  {copy.drawer.manualLevelLabel}
                </span>
                {hasAudit && (
                  <span className="text-[11px] text-[var(--color-ink-muted)]">
                    Set by Daily Audit
                  </span>
                )}
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  disabled={hasAudit}
                  aria-pressed={!record?.manualLevel}
                  onClick={() => void onSetManualLevel(null)}
                  className={[
                    'rounded-[6px] border px-2 py-1.5 text-xs font-medium',
                    !record?.manualLevel
                      ? 'border-[var(--color-accent)] bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                      : 'border-[var(--color-border-subtle)] bg-[var(--color-card)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                    hasAudit ? 'opacity-50' : '',
                  ].join(' ')}
                >
                  Auto
                </button>
                {([
                  { level: 1 as const, label: 'Low' },
                  { level: 2 as const, label: 'Medium' },
                  { level: 3 as const, label: 'Optimal' },
                ]).map((item) => {
                  const active = record?.manualLevel === item.level;
                  return (
                    <button
                      key={item.level}
                      type="button"
                      disabled={hasAudit}
                      aria-pressed={active}
                      onClick={() => void onSetManualLevel(item.level)}
                      className={[
                        'rounded-[6px] border px-2 py-1.5 text-xs font-medium',
                        active
                          ? 'border-[var(--color-accent)] bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                          : 'border-[var(--color-border-subtle)] bg-[var(--color-card)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                        hasAudit ? 'opacity-50' : '',
                      ].join(' ')}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {actionError && (
            <p
              role="alert"
              className="mb-3 rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2 text-xs text-[var(--color-error)]"
            >
              {actionError}
            </p>
          )}

          {record?.audit && (
            <section className="mb-4 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--color-accent)]">
                  Daily Audit &middot; {record.audit.label} ({record.audit.level}/3)
                </h3>
                <span className="text-[11px] text-[var(--color-ink-muted)]">
                  {record.audit.source === 'ai' ? record.audit.provider ?? 'AI' : 'Offline'}
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                {record.audit.summary}
              </p>
              {record.audit.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {record.audit.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-[var(--color-card)] px-2 py-0.5 text-[11px] text-[var(--color-ink-muted)]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {isEmpty ? (
            <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-4 py-8 text-center">
              <p className="text-sm text-[var(--color-ink-secondary)]">
                {launchLocked && isToday
                  ? copy.launchLock.lockedActionNotice
                  : canMutate
                    ? 'No traces logged today yet. Use the input bar below to leave your first trace.'
                    : copy.drawer.emptyDay}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {traces.map((trace) => {
                const isEditing = canMutate && editingId === trace.id;
                const isBusy = busyId === trace.id;

                if (isEditing) {
                  return (
                    <article
                      key={trace.id}
                      className="rounded-[10px] border border-[var(--color-accent)] bg-[var(--color-tile)] p-3.5"
                    >
                      <label htmlFor={`edit-content-${trace.id}`} className="sr-only">
                        Edit trace text
                      </label>
                      <textarea
                        id={`edit-content-${trace.id}`}
                        rows={4}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full resize-y rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)]"
                      />
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {MOODS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={editMood === m}
                            onClick={() => setEditMood(editMood === m ? undefined : m)}
                            className={[
                              'rounded px-2 py-1 text-xs',
                              editMood === m
                                ? 'bg-[var(--color-accent)] font-medium text-[var(--color-accent-ink)]'
                                : 'bg-[var(--color-card)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                            ].join(' ')}
                          >
                            {m}
                          </button>
                        ))}
                        <button
                          type="button"
                          aria-pressed={editHighlighted}
                          onClick={() => setEditHighlighted((prev) => !prev)}
                          className={[
                            'ml-auto inline-flex items-center gap-1 rounded px-2 py-1 text-xs',
                            editHighlighted
                              ? 'bg-[var(--color-highlight-bg)] text-[var(--color-highlight)]'
                              : 'bg-[var(--color-card)] text-[var(--color-ink-muted)]',
                          ].join(' ')}
                        >
                          <PinStarIcon size={12} filled={editHighlighted} />
                          Highlight
                        </button>
                      </div>
                      <div className="mt-2.5">
                        <label
                          htmlFor={`edit-tags-${trace.id}`}
                          className="mb-1 block text-[11px] text-[var(--color-ink-muted)]"
                        >
                          Tags (space-separated)
                        </label>
                        <input
                          id={`edit-tags-${trace.id}`}
                          type="text"
                          value={editTagsText}
                          onChange={(e) => setEditTagsText(e.target.value)}
                          placeholder="#build #study"
                          className="w-full rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-2.5 py-1.5 text-xs text-[var(--color-ink-primary)]"
                        />
                      </div>
                      <div className="mt-3 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-[6px] border border-[var(--color-border-subtle)] px-3 py-1.5 text-xs text-[var(--color-ink-secondary)] hover:bg-[var(--color-card)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void submitEdit(trace.id)}
                          className="rounded-[6px] bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-60"
                        >
                          {isBusy ? 'Saving...' : 'Save changes'}
                        </button>
                      </div>
                    </article>
                  );
                }

                return (
                  <article
                    key={trace.id}
                    className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-nums">
                          {formatTimeShort(trace.createdAt)}
                        </span>
                        {trace.mood && (
                          <span className="rounded bg-[var(--color-card)] px-1.5 py-0.5 text-[11px] text-[var(--color-ink-secondary)]">
                            {trace.mood}
                          </span>
                        )}
                        {trace.highlighted && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-highlight)]">
                            <PinStarIcon size={12} filled />
                            Highlight
                          </span>
                        )}
                      </div>

                      {canMutate && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={
                              trace.highlighted ? 'Remove highlight' : 'Mark as highlight'
                            }
                            onClick={() => void toggleHighlight(trace)}
                            className={[
                              'rounded p-1 hover:bg-[var(--color-card)]',
                              trace.highlighted
                                ? 'text-[var(--color-highlight)]'
                                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                            ].join(' ')}
                          >
                            <PinStarIcon size={14} filled={trace.highlighted} />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label="Edit trace"
                            onClick={() => startEdit(trace)}
                            className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-card)] hover:text-[var(--color-ink-primary)]"
                          >
                            <EditIcon />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label="Delete trace"
                            onClick={() =>
                              setConfirmDeleteId(
                                confirmDeleteId === trace.id ? null : trace.id
                              )
                            }
                            className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-card)] hover:text-[var(--color-error)]"
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      )}
                    </div>

                    {trace.content && (
                      <div className="mt-2">
                        <MarkdownText content={trace.content} />
                      </div>
                    )}

                    {trace.attachments.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {trace.attachments.map((att) => (
                          <AttachmentThumbnail
                            key={att.id}
                            attachment={att}
                            onZoom={(src, alt) => setZoomed({ src, alt })}
                          />
                        ))}
                      </div>
                    )}

                    {trace.tags.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {trace.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-[var(--color-card)] px-2 py-0.5 text-[11px] text-[var(--color-ink-muted)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {isToday && confirmDeleteId === trace.id && (
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-3 py-2 text-xs">
                        <span className="text-[var(--color-error)]">Delete this trace?</span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded px-2 py-1 text-[var(--color-ink-secondary)] hover:bg-[var(--color-tile-hover)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void confirmDelete(trace.id)}
                            className="rounded bg-[var(--color-accent)] px-2 py-1 font-medium text-[var(--color-accent-ink)] hover:opacity-90"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>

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
