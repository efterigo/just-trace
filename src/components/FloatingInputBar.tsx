import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { AddTraceInput, AppLanguage, AttachmentRef } from '../types/schema';
import { extractHashtagsFromText } from '../lib/cycleMath';
import { useGlassSurface } from '../lib/glassRegistry';
import { getCopy } from '../lib/i18n';
import { saveImageAttachment } from '../lib/ipc';
import type { LaunchCountdown } from '../lib/launchLock';
import {
  filterSlashCommands,
  type ChoiceKey,
  type SlashCommandId,
} from '../lib/templateMath';
import {
  AuditIcon,
  ChatIcon,
  CloseIcon,
  ImageIcon,
  LockIcon,
  PinStarIcon,
  PlusIcon,
  SendIcon,
  TemplateIcon,
} from './Icons';

interface StagedImage {
  ref: AttachmentRef;
  previewUrl: string;
}

interface FloatingInputBarProps {
  today: string;
  auditing: boolean;
  chatMode: boolean;
  chatting: boolean;
  awaitingChoice: boolean;
  awaitingTextAnswer: boolean;
  textAnswerOptional: boolean;
  textStepKey: string | null;
  onTemplateShortcut: (key: ChoiceKey) => void;
  onSubmitTextAnswer: (text: string) => void;
  onAddTrace: (input: AddTraceInput) => Promise<void>;
  onEnterChatMode: (initialMessage?: string) => void;
  onExitChatMode: () => void;
  onSendChat: (message: string) => Promise<void>;
  onStartTemplate: () => void;
  onRunDirectAudit: () => void;
  language: AppLanguage;
  launchLocked?: boolean;
  launchCountdown?: LaunchCountdown;
}

const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function measureImage(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = dataUrl;
  });
}

export function FloatingInputBar({
  today,
  auditing,
  chatMode,
  chatting,
  awaitingChoice,
  awaitingTextAnswer,
  textAnswerOptional,
  textStepKey,
  onTemplateShortcut,
  onSubmitTextAnswer,
  onAddTrace,
  onEnterChatMode,
  onExitChatMode,
  onSendChat,
  onStartTemplate,
  onRunDirectAudit,
  language,
  launchLocked = false,
  launchCountdown,
}: FloatingInputBarProps) {
  const copy = getCopy(language);
  const [content, setContent] = useState('');
  const [highlighted, setHighlighted] = useState(false);
  const [images, setImages] = useState<StagedImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const lastShortcutAtRef = useRef(0);
  const lastGlobalSlashAtRef = useRef(0);
  const capsuleRef = useGlassSurface<HTMLFormElement>('input-capsule', 1, 28, 30);

  const slashMatches = useMemo(
    () => (launchLocked ? [] : filterSlashCommands(content)),
    [content, launchLocked]
  );
  const slashOpen = !slashDismissed && slashMatches.length > 0;
  const activeSlashIdx =
    slashMatches.length > 0 ? Math.min(slashIndex, slashMatches.length - 1) : 0;

  useEffect(() => {
    setSlashDismissed(false);
    setSlashIndex(0);
  }, [content]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [content]);

  useEffect(() => {
    if (awaitingChoice) {
      textareaRef.current?.blur();
    }
  }, [awaitingChoice]);

  useEffect(() => {
    if (!awaitingTextAnswer || !textStepKey) return;
    // Defer focus past the keydown/input cycle so a prior A/B/C shortcut never types into the text prompt.
    const timer = window.setTimeout(() => {
      setContent('');
      textareaRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [awaitingTextAnswer, textStepKey]);

  // Allow A/B/C quick selection when a chat template question is active and composer is empty.
  useEffect(() => {
    if (launchLocked || !awaitingChoice || content.length > 0) return;
    const onGlobalKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isOtherField =
        target &&
        target !== textareaRef.current &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isOtherField) return;
      const upper = e.key.toUpperCase();
      if (upper === 'A' || upper === 'B' || upper === 'C') {
        e.preventDefault();
        e.stopPropagation();
        lastShortcutAtRef.current = Date.now();
        textareaRef.current?.blur();
        onTemplateShortcut(upper);
      }
    };
    window.addEventListener('keydown', onGlobalKey, true);
    return () => window.removeEventListener('keydown', onGlobalKey, true);
  }, [awaitingChoice, content.length, onTemplateShortcut]);

  // Global "/" quick-focus shortcut when not already typing in any editable field.
  useEffect(() => {
    if (launchLocked) return;
    const isEditableElement = (node: EventTarget | null): boolean => {
      if (!(node instanceof HTMLElement)) return false;
      const tag = node.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        node.isContentEditable
      );
    };
    const onGlobalSlash = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
      const el = textareaRef.current;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      const isEmpty = el.value.length === 0;
      if (isEmpty) {
        lastGlobalSlashAtRef.current = Date.now();
        setContent('/');
        setSlashDismissed(false);
      }
      window.setTimeout(() => {
        el.focus();
        const end = isEmpty ? 1 : el.value.length;
        el.setSelectionRange(end, end);
      }, 0);
    };
    window.addEventListener('keydown', onGlobalSlash, true);
    return () => window.removeEventListener('keydown', onGlobalSlash, true);
  }, [launchLocked]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!menuContainerRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  async function ingestImageFile(file: File) {
    if (!ALLOWED_MIMES.has(file.type)) {
      setError('Only PNG, JPEG, and WebP images are supported.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Image exceeds the 10 MB limit.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      const dims = await measureImage(dataUrl);
      const ref = await saveImageAttachment({
        date: today,
        dataBase64: base64,
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
        width: dims.width,
        height: dims.height,
      });
      setImages((prev) => [...prev, { ref, previewUrl: dataUrl }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pasted image.');
    } finally {
      setUploading(false);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      for (const file of imageFiles) {
        void ingestImageFile(file);
      }
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    for (const file of Array.from(files)) {
      void ingestImageFile(file);
    }
    e.target.value = '';
  }

  function executeSlashCommand(id: SlashCommandId) {
    setContent('');
    setMenuOpen(false);
    setError(null);
    if (id === 'chat') {
      onEnterChatMode();
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    } else if (id === 'template') {
      onStartTemplate();
    } else if (id === 'audit') {
      onRunDirectAudit();
    } else if (id === 'pin') {
      setHighlighted((prev) => !prev);
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }

  async function submit() {
    const trimmed = content.trim();
    if (trimmed === '/exit' && chatMode) {
      setContent('');
      setError(null);
      onExitChatMode();
      return;
    }
    if (trimmed === '/chat' || trimmed.startsWith('/chat ')) {
      const initial = trimmed.slice(5).trim();
      setContent('');
      setError(null);
      onEnterChatMode(initial || undefined);
      window.setTimeout(() => textareaRef.current?.focus(), 0);
      return;
    }
    if (trimmed === '/template') {
      executeSlashCommand('template');
      return;
    }
    if (trimmed === '/audit') {
      executeSlashCommand('audit');
      return;
    }
    if (trimmed === '/pin') {
      executeSlashCommand('pin');
      return;
    }

    if (awaitingTextAnswer) {
      if (!trimmed && !textAnswerOptional) {
        setError('Enter an answer for this question before continuing.');
        return;
      }
      setContent('');
      setError(null);
      onSubmitTextAnswer(trimmed);
      return;
    }

    if (chatMode) {
      if (!trimmed) {
        setError('Write a message before sending.');
        return;
      }
      const prevContent = content;
      setContent('');
      setError(null);
      try {
        await onSendChat(trimmed);
      } catch (err) {
        setContent(prevContent);
        setError(err instanceof Error ? err.message : 'Failed to send chat message.');
      }
      return;
    }

    if (!trimmed && images.length === 0) {
      setError('Write a note or paste an image before saving.');
      return;
    }

    const prevContent = content;
    const prevHighlighted = highlighted;
    const prevImages = images;
    setContent('');
    setError(null);
    setSubmitting(true);
    try {
      const inlineTags = extractHashtagsFromText(trimmed);
      await onAddTrace({
        date: today,
        content: trimmed,
        tags: inlineTags,
        highlighted: prevHighlighted,
        attachments: prevImages.map((img) => img.ref),
      });
      setHighlighted(false);
      setImages([]);
    } catch (err) {
      setContent(prevContent);
      setError(err instanceof Error ? err.message : 'Failed to save trace.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submit();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashMatches.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = slashMatches[activeSlashIdx];
        if (picked) executeSlashCommand(picked.id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashDismissed(true);
        return;
      }
    }

    if (e.key === 'Enter' && (!e.shiftKey || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void submit();
    }
  }

  const canSave =
    !launchLocked &&
    ((awaitingTextAnswer && (textAnswerOptional || content.trim().length > 0)) ||
      (chatMode && content.trim().length > 0) ||
      (!awaitingTextAnswer && !chatMode && (content.trim().length > 0 || images.length > 0))) &&
    !submitting &&
    !uploading &&
    !auditing &&
    !chatting;

  const placeholder = launchLocked
    ? copy.launchLock.lockedPlaceholder
    : awaitingTextAnswer
      ? copy.inputBar.placeholderTextAnswer(textAnswerOptional)
      : chatMode
        ? chatting
          ? copy.chatStream.thinking
          : copy.inputBar.placeholderChat
        : awaitingChoice
          ? copy.inputBar.placeholderChoice
          : copy.inputBar.placeholderTrace;

  return (
    <div className="relative">
      {launchLocked && launchCountdown && (
        <div className="mb-2 flex items-center justify-center px-1">
          <div
            role="status"
            aria-live="polite"
            className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-3.5 py-1 text-[11px] text-[var(--color-ink-secondary)] shadow-[0_6px_18px_var(--glass-shadow)] backdrop-blur-md tabular-nums"
          >
            <LockIcon size={12} className="shrink-0 text-[var(--color-ink-primary)]" />
            <span className="font-medium text-[var(--color-ink-primary)]">
              {copy.launchLock.countdown(
                launchCountdown.days,
                launchCountdown.hours,
                launchCountdown.minutes
              )}
            </span>
            <span aria-hidden="true" className="text-[var(--color-ink-muted)]">
              &middot;
            </span>
            <span className="text-[var(--color-ink-muted)]">
              {copy.launchLock.settingsOpenHint}
            </span>
          </div>
        </div>
      )}

      {!launchLocked && chatMode && !slashOpen && (
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-3 py-1 text-[11px] text-[var(--color-ink-secondary)] shadow-[0_6px_18px_var(--glass-shadow)] backdrop-blur-md">
            <ChatIcon size={12} className="text-[var(--color-ink-primary)]" />
            <span>
              <strong className="font-semibold text-[var(--color-ink-primary)]">
                {copy.inputBar.chatModeLabel}
              </strong>
              {' \u00b7 '}
              {copy.inputBar.chatModeHint}
            </span>
            <button
              type="button"
              onClick={onExitChatMode}
              aria-label={copy.inputBar.exitChatAria}
              className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--color-ink-muted)] hover:bg-[var(--color-tile-hover)] hover:text-[var(--color-ink-primary)]"
            >
              <CloseIcon size={10} />
            </button>
          </div>
        </div>
      )}

      {slashOpen && (
        <div
          role="listbox"
          aria-label="Slash commands"
          className="mb-2 overflow-hidden rounded-[14px] border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] p-1.5 shadow-[0_14px_36px_var(--glass-shadow)] backdrop-blur-md"
        >
          {slashMatches.map((item, idx) => {
            const selected = idx === activeSlashIdx;
            const localized = copy.inputBar.slashCommands[item.id];
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setSlashIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  executeSlashCommand(item.id);
                }}
                className={[
                  'flex w-full items-center justify-between gap-3 rounded-[9px] px-3 py-2 text-left text-xs transition-colors',
                  selected
                    ? 'bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                    : 'text-[var(--color-ink-secondary)] hover:bg-[var(--color-tile)]',
                ].join(' ')}
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-semibold text-[var(--color-ink-primary)]">
                    {item.command}
                  </span>
                  <span className="text-[var(--color-ink-secondary)]">{localized.label}</span>
                </div>
                <span className="hidden text-[11px] text-[var(--color-ink-muted)] sm:inline">
                  {localized.description}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <form
        ref={capsuleRef}
        onSubmit={handleSubmit}
        className="jt-glass-capsule relative rounded-[28px] px-2.5 py-2"
      >
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2 px-1 pt-0.5">
            {images.map((img) => (
              <div key={img.ref.id} className="relative">
                <img
                  src={img.previewUrl}
                  alt="Staged trace attachment"
                  width={52}
                  height={52}
                  className="h-[52px] w-[52px] rounded-[8px] border border-[var(--color-border-subtle)] object-cover"
                />
                <button
                  type="button"
                  aria-label="Remove attachment"
                  onClick={() =>
                    setImages((prev) =>
                      prev.filter((item) => item.ref.id !== img.ref.id)
                    )
                  }
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-secondary)] hover:text-[var(--color-error)]"
                >
                  <CloseIcon size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <div ref={menuContainerRef} className="relative shrink-0 pb-0.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              disabled={launchLocked}
              aria-label={copy.inputBar.openActionsAria}
              aria-haspopup="menu"
              aria-expanded={!launchLocked && menuOpen}
              onClick={() => {
                if (!launchLocked) setMenuOpen((prev) => !prev);
              }}
                className={[
                  'inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors disabled:opacity-40',
                  !launchLocked && menuOpen
                    ? 'border-[var(--color-accent)] bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                    : 'border-[var(--color-border-subtle)] bg-[var(--color-tile)]/70 text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink-primary)]',
                ].join(' ')}
              >
                {launchLocked ? <LockIcon size={14} /> : <PlusIcon size={16} />}
              </button>

              {!launchLocked && menuOpen && (
                <div
                  role="menu"
                  aria-label="Trace actions"
                  className="absolute bottom-11 left-0 z-40 w-56 rounded-[14px] border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] p-1.5 shadow-[0_14px_36px_var(--glass-shadow)] backdrop-blur-md"
                >
                <button
                  type="button"
                  role="menuitem"
                  disabled={uploading}
                  onClick={() => {
                    setMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs text-[var(--color-ink-primary)] hover:bg-[var(--color-tile)] disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <ImageIcon size={14} className="text-[var(--color-ink-muted)]" />
                    {copy.inputBar.uploadImage}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)]">Ctrl+V</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => executeSlashCommand('chat')}
                  className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs text-[var(--color-ink-primary)] hover:bg-[var(--color-tile)]"
                >
                  <span className="inline-flex items-center gap-2">
                    <ChatIcon size={14} className="text-[var(--color-ink-muted)]" />
                    {copy.inputBar.chatWithAi}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)]">/chat</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => executeSlashCommand('template')}
                  className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs text-[var(--color-ink-primary)] hover:bg-[var(--color-tile)]"
                >
                  <span className="inline-flex items-center gap-2">
                    <TemplateIcon size={14} className="text-[var(--color-ink-muted)]" />
                    {copy.inputBar.slashCommands.template.label}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)]">/template</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={auditing}
                  onClick={() => executeSlashCommand('audit')}
                  className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs text-[var(--color-ink-primary)] hover:bg-[var(--color-tile)] disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2">
                    <AuditIcon size={14} className="text-[var(--color-ink-muted)]" />
                    {copy.inputBar.slashCommands.audit.label}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)]">/audit</span>
                </button>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <label htmlFor="trace-input" className="sr-only">
              Leave a trace today
            </label>
            <textarea
              ref={textareaRef}
              id="trace-input"
              rows={1}
              disabled={launchLocked}
              value={launchLocked ? '' : content}
              onChange={(e) => {
                if (launchLocked) return;
                const next = e.target.value;
                if (next === '\n' || next === '\r\n') {
                  setContent('');
                  return;
                }
                if (
                  Date.now() - lastGlobalSlashAtRef.current < 120 &&
                  next === '//'
                ) {
                  setContent('/');
                  return;
                }
                if (
                  Date.now() - lastShortcutAtRef.current < 120 &&
                  /^[abcABC]$/.test(next)
                ) {
                  setContent('');
                  return;
                }
                setContent(next);
              }}
              onPaste={handlePaste}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              aria-autocomplete="list"
              aria-expanded={slashOpen}
              className="block max-h-28 min-h-[36px] w-full resize-none bg-transparent py-2 text-sm leading-5 text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5 pb-0.5">
            {!launchLocked && !awaitingTextAnswer && !chatMode && (
              <button
                type="button"
                aria-pressed={highlighted}
                aria-label={highlighted ? 'Unpin highlight' : 'Pin as highlight'}
                title={highlighted ? 'Highlight pinned (/pin)' : 'Pin as highlight (/pin)'}
                onClick={() => setHighlighted((prev) => !prev)}
                className={[
                  'inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors',
                  highlighted
                    ? 'border-[var(--color-accent)] bg-[var(--color-highlight-bg)] text-[var(--color-highlight)]'
                    : 'border-transparent text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)]/70 hover:text-[var(--color-ink-primary)]',
                ].join(' ')}
              >
                <PinStarIcon size={15} filled={highlighted} />
              </button>
            )}

            <button
              type="submit"
              disabled={!canSave}
              aria-label={
                awaitingTextAnswer
                  ? 'Submit check-in answer'
                  : chatMode
                    ? 'Send chat message'
                    : 'Save trace'
              }
              title={
                awaitingTextAnswer
                  ? 'Submit answer (Enter)'
                  : chatMode
                    ? 'Send message (Enter)'
                    : 'Save trace (Enter)'
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-accent)] text-[var(--color-accent-ink)] transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-35"
            >
              <SendIcon size={15} />
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-1.5 rounded-[10px] border border-[var(--color-error-border)] bg-[var(--color-error-bg)] px-2.5 py-1.5 text-xs text-[var(--color-error)]"
          >
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
