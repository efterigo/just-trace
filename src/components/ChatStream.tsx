import { useEffect, useRef, useState } from 'react';
import type { AppLanguage, AttachmentRef, DailyAudit } from '../types/schema';
import { formatTimeShort } from '../lib/cycleMath';
import { formatAuditLabel, getCopy } from '../lib/i18n';
import { readImageDataUrl } from '../lib/ipc';
import { MarkdownText } from '../lib/markdown';
import type { ChoiceKey, TemplateOption } from '../lib/templateMath';
import { ChevronDownIcon, ChevronUpIcon, PinStarIcon } from './Icons';

export interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  kind?: 'trace' | 'chat';
  text?: string;
  timestamp?: string;
  highlighted?: boolean;
  tags?: string[];
  attachments?: AttachmentRef[];
  audit?: DailyAudit;
  warning?: string;
  showSettingsAction?: boolean;
  options?: readonly TemplateOption[];
  confirmKind?: 'template-overwrite' | 'audit-overwrite';
  showSkip?: boolean;
  showCancelOnly?: boolean;
}

interface ChatStreamProps {
  items: ChatItem[];
  collapsed: boolean;
  panelVisible: boolean;
  maxListHeight?: number | null;
  onToggleCollapsed: () => void;
  onClearStream: () => void;
  onPickTemplateChoice: (key: ChoiceKey) => void;
  onSkipWorkPrompt: () => void;
  onConfirmOverwrite: (kind: 'template-overwrite' | 'audit-overwrite') => void;
  onCancelFlow: () => void;
  onOpenSettings: () => void;
  language: AppLanguage;
}

function ChatAttachmentThumb({ attachment }: { attachment: AttachmentRef }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    readImageDataUrl(attachment.relativePath)
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [attachment.relativePath]);

  if (!src) return null;
  return (
    <img
      src={src}
      alt="Attached trace image"
      width={72}
      height={56}
      className="h-14 w-[72px] rounded-[6px] border border-[var(--color-border-subtle)] object-cover"
    />
  );
}

export function ChatStream({
  items,
  collapsed,
  panelVisible,
  maxListHeight = null,
  onToggleCollapsed,
  onClearStream,
  onPickTemplateChoice,
  onSkipWorkPrompt,
  onConfirmOverwrite,
  onCancelFlow,
  onOpenSettings,
  language,
}: ChatStreamProps) {
  const copy = getCopy(language);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (collapsed) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [items, collapsed, maxListHeight]);

  if (items.length === 0) return null;

  const listMaxHeightStyle =
    maxListHeight !== null
      ? `${Math.max(0, Math.floor(maxListHeight))}px`
      : panelVisible
        ? '24vh'
        : '45vh';

  return (
    <div className="mb-2.5 flex flex-col">
      <div className="relative z-10 mb-1.5 flex items-center justify-between px-1">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggleCollapsed}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-secondary)] shadow-[0_6px_18px_var(--glass-shadow)] backdrop-blur-md hover:text-[var(--color-ink-primary)]"
        >
          {collapsed ? <ChevronUpIcon size={12} /> : <ChevronDownIcon size={12} />}
          <span>
            {collapsed
              ? copy.chatStream.showStream(items.length)
              : copy.chatStream.todayStream(items.length)}
          </span>
        </button>

        {!collapsed && (
          <button
            type="button"
            onClick={onClearStream}
            className="rounded-full px-2.5 py-1 text-[11px] text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)]/80 hover:text-[var(--color-ink-primary)]"
          >
            {copy.chatStream.clearView}
          </button>
        )}
      </div>

      {!collapsed && (maxListHeight === null || maxListHeight >= 56) && (
        <div
          ref={scrollRef}
          role="log"
          aria-live="polite"
          aria-label="Today's trace stream"
          className="jt-scroll jt-scroll-auto space-y-2 overflow-y-auto px-1 pb-1.5 pt-8"
          style={{
            maxHeight: listMaxHeightStyle,
            maskImage:
              'linear-gradient(to bottom, transparent 0%, black 28%, black 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 0%, black 28%, black 100%)',
          }}
        >
          {items.map((item) => {
            const isUser = item.role === 'user';
            return (
              <div
                key={item.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={[
                    'max-w-[88%] rounded-[12px] border px-3.5 py-2.5 text-sm',
                    isUser
                      ? item.kind === 'chat'
                        ? 'border-[var(--color-border-strong)] bg-[var(--color-tile-active)]/95 text-[var(--color-ink-primary)] backdrop-blur-md'
                        : 'border-[var(--color-border-strong)] bg-[var(--color-tile)]/95 text-[var(--color-ink-primary)] backdrop-blur-md'
                      : 'border-[var(--color-border-subtle)] bg-[var(--glass-popover-bg)] text-[var(--color-ink-secondary)] backdrop-blur-md',
                  ].join(' ')}
                >
                  {item.warning && (
                    <div
                      role="alert"
                      className="mb-2 rounded-[8px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-2.5 py-2 text-xs"
                    >
                      {item.kind === 'chat' ? (
                        <p className="text-[var(--color-ink-primary)]">{item.warning}</p>
                      ) : (
                        <>
                          <p className="font-semibold text-[var(--color-error)]">
                            {copy.chatStream.aiRequestFailed(item.warning)}
                          </p>
                          <p className="mt-0.5 text-[var(--color-ink-secondary)]">
                            {copy.chatStream.savedOfflineFallbackNote}
                          </p>
                        </>
                      )}
                      {item.showSettingsAction && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="mt-2 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)]"
                        >
                          {copy.chatStream.openSettings}
                        </button>
                      )}
                    </div>
                  )}

                  {item.audit ? (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--color-accent)]">
                          {copy.chatStream.dailyAudit} &middot; Level {item.audit.level} ({formatAuditLabel(item.audit.label, language)})
                        </span>
                        <span className="text-[11px] text-[var(--color-ink-muted)]">
                          {item.audit.source === 'ai'
                            ? item.audit.provider ?? 'AI'
                            : copy.chatStream.offline}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                        {item.audit.summary}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-ink-muted)]">
                        <span className="rounded bg-[var(--color-tile)] px-2 py-0.5 text-[var(--color-ink-secondary)]">
                          Mood: {item.audit.mood}
                        </span>
                        {item.audit.tags.map((tag) => (
                          <span key={tag} className="rounded bg-[var(--color-tile)] px-2 py-0.5">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : item.text ? (
                    isUser ? (
                      <MarkdownText content={item.text} />
                    ) : (
                      <p className="text-sm leading-relaxed text-[var(--color-ink-primary)]">
                        {item.text}
                      </p>
                    )
                  ) : null}

                  {item.attachments && item.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.attachments.map((att) => (
                        <ChatAttachmentThumb key={att.id} attachment={att} />
                      ))}
                    </div>
                  )}

                  {(item.highlighted ||
                    item.kind === 'chat' ||
                    (item.tags && item.tags.length > 0) ||
                    item.timestamp) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--color-ink-muted)]">
                      {item.kind === 'chat' && (
                        <span>{isUser ? copy.chatStream.youChat : copy.chatStream.aiChat}</span>
                      )}
                      {item.highlighted && (
                        <span className="inline-flex items-center gap-1 text-[var(--color-highlight)]">
                          <PinStarIcon size={10} filled />
                          {copy.chatStream.pinned}
                        </span>
                      )}
                      {item.tags?.map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                      {item.timestamp && (
                        <span className="tabular-nums">{formatTimeShort(item.timestamp)}</span>
                      )}
                    </div>
                  )}
                </div>

                {item.options && (
                  <div
                    className="mt-2 flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Quick template choices"
                  >
                    {item.options.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => onPickTemplateChoice(opt.key)}
                        className="inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] transition-colors hover:border-[var(--color-accent)] hover:bg-[var(--color-tile-hover)]"
                      >
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-[var(--color-tile-active)] text-[10px] font-semibold text-[var(--color-ink-primary)]">
                          {opt.key}
                        </span>
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {(item.showSkip || item.showCancelOnly) && (
                  <div className="mt-2 flex items-center gap-2">
                    {item.showSkip && (
                      <button
                        type="button"
                        onClick={onSkipWorkPrompt}
                        className="rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-secondary)] hover:border-[var(--color-accent)] hover:text-[var(--color-ink-primary)]"
                      >
                        {copy.chatStream.skip}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onCancelFlow}
                      className="rounded-[8px] px-2.5 py-1.5 text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]"
                    >
                      {copy.chatStream.cancel}
                    </button>
                  </div>
                )}

                {item.confirmKind && (
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onConfirmOverwrite(item.confirmKind!)}
                      className="rounded-[8px] bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)]"
                    >
                      {copy.chatStream.overwriteAudit}
                    </button>
                    <button
                      type="button"
                      onClick={onCancelFlow}
                      className="rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--glass-popover-bg)] px-3 py-1.5 text-xs text-[var(--color-ink-secondary)] hover:text-[var(--color-ink-primary)]"
                    >
                      {copy.chatStream.cancel}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
