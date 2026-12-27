import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  DEFAULT_MODELS,
  type AiProvider,
  type AppLanguage,
  type TemplateQuestion,
  type TemplateQuestionType,
  type UserConfig,
} from '../types/schema';
import {
  FULL_MONTH_NAMES,
  computeCycleBounds,
  daysInMonth,
  formatShortDate,
} from '../lib/cycleMath';
import { getCopy } from '../lib/i18n';
import {
  DEFAULT_CHOICE_OPTIONS,
  getDefaultTemplateQuestions,
  resolveTemplateQuestions,
} from '../lib/templateMath';
import { extractErrorMessage, openDataDir, testAiConnection } from '../lib/ipc';
import type { ThemeMode } from '../lib/theme';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  FolderIcon,
  MoonIcon,
  PlusIcon,
  SunIcon,
  TrashIcon,
} from './Icons';

interface SettingsViewProps {
  config: UserConfig;
  today: string;
  dataDir: string;
  theme: ThemeMode;
  language: AppLanguage;
  onSelectTheme: (theme: ThemeMode) => void;
  onSelectLanguage: (language: AppLanguage) => Promise<void>;
  onSaveConfig: (config: UserConfig) => Promise<void>;
}

const PROVIDER_OPTIONS: { value: AiProvider; label: string }[] = [
  { value: 'gemini', label: 'Gemini Flash (default)' },
  { value: 'groq', label: 'Groq' },
  { value: 'openrouter', label: 'OpenRouter (:free)' },
];

export function SettingsView({
  config,
  today,
  dataDir,
  theme,
  language,
  onSelectTheme,
  onSelectLanguage,
  onSaveConfig,
}: SettingsViewProps) {
  const copy = getCopy(language);
  const [handle, setHandle] = useState(config.handle);
  const [cycleStartMonth, setCycleStartMonth] = useState(config.cycleStartMonth || 1);
  const [cycleStartDay, setCycleStartDay] = useState(config.cycleStartDay || 1);

  const [goalInputs, setGoalInputs] = useState<[string, string, string]>([
    config.goals?.[0] ?? '',
    config.goals?.[1] ?? '',
    config.goals?.[2] ?? '',
  ]);
  const [recovery, setRecovery] = useState(config.recovery ?? '');
  const [distraction, setDistraction] = useState(config.distraction ?? '');
  const [goalSaving, setGoalSaving] = useState(false);
  const [goalMsg, setGoalMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [provider, setProvider] = useState<AiProvider>(config.ai.provider);
  const [apiKey, setApiKey] = useState(config.ai.apiKey);
  const [model, setModel] = useState(config.ai.model || DEFAULT_MODELS[config.ai.provider]);
  const [showKey, setShowKey] = useState(false);

  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiMsg, setAiMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [folderErr, setFolderErr] = useState<string | null>(null);

  const [questions, setQuestions] = useState<TemplateQuestion[]>(() =>
    resolveTemplateQuestions(config.templateQuestions, language)
  );
  const lastSyncedTemplateSigRef = useRef<string>(
    JSON.stringify(config.templateQuestions ?? [])
  );
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateMsg, setTemplateMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const nextSig = JSON.stringify(config.templateQuestions ?? []);
    if (nextSig !== lastSyncedTemplateSigRef.current) {
      lastSyncedTemplateSigRef.current = nextSig;
      setQuestions(resolveTemplateQuestions(config.templateQuestions, language));
    }
  }, [config.templateQuestions, language]);

  function addQuestion(kind: TemplateQuestionType) {
    const id = `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const next: TemplateQuestion =
      kind === 'choice'
        ? {
            id,
            prompt: '',
            type: 'choice',
            options: DEFAULT_CHOICE_OPTIONS.map((o) => ({ ...o })),
          }
        : {
            id,
            prompt: '',
            type: 'text',
            optional: true,
          };
    setQuestions((prev) => [...prev, next]);
    setEditingQuestionId(id);
    setTemplateMsg(null);
  }

  function updateQuestion(id: string, updater: (q: TemplateQuestion) => TemplateQuestion) {
    setQuestions((prev) => prev.map((q) => (q.id === id ? updater(q) : q)));
    setTemplateMsg(null);
  }

  function switchQuestionType(id: string, nextType: TemplateQuestionType) {
    updateQuestion(id, (q) => {
      if (q.type === nextType) return q;
      if (nextType === 'choice') {
        return {
          id: q.id,
          prompt: q.prompt,
          type: 'choice',
          options:
            q.options && q.options.length > 0
              ? q.options
              : DEFAULT_CHOICE_OPTIONS.map((o) => ({ ...o })),
        };
      }
      return {
        id: q.id,
        prompt: q.prompt,
        type: 'text',
        optional: q.optional ?? true,
      };
    });
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    setQuestions((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    setTemplateMsg(null);
  }

  function deleteQuestion(id: string) {
    setQuestions((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((q) => q.id !== id);
    });
    if (editingQuestionId === id) setEditingQuestionId(null);
    setTemplateMsg(null);
  }

  function resetQuestionsToDefault() {
    setQuestions(getDefaultTemplateQuestions(language));
    setEditingQuestionId(null);
    setTemplateMsg({ kind: 'ok', text: copy.settings.resetDone });
  }

  async function handleSaveTemplateQuestions(e: FormEvent) {
    e.preventDefault();
    if (questions.length === 0) {
      setTemplateMsg({ kind: 'err', text: copy.errors.keepOneQuestion });
      return;
    }
    const sanitized: TemplateQuestion[] = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const prompt = q.prompt.trim();
      if (!prompt) {
        setEditingQuestionId(q.id);
        setTemplateMsg({ kind: 'err', text: copy.errors.questionNeedsPrompt(i + 1) });
        return;
      }
      if (q.type === 'choice') {
        const opts = (q.options ?? DEFAULT_CHOICE_OPTIONS).map((o) => ({
          ...o,
          label: o.label.trim(),
        }));
        if (opts.some((o) => !o.label)) {
          setEditingQuestionId(q.id);
          setTemplateMsg({
            kind: 'err',
            text: copy.errors.fillAllOptionLabels(i + 1),
          });
          return;
        }
        sanitized.push({
          id: q.id,
          prompt,
          type: 'choice',
          options: opts,
        });
      } else {
        sanitized.push({
          id: q.id,
          prompt,
          type: 'text',
          optional: Boolean(q.optional),
        });
      }
    }

    setTemplateSaving(true);
    setTemplateMsg(null);
    try {
      await onSaveConfig({
        ...config,
        templateQuestions: sanitized,
      });
      lastSyncedTemplateSigRef.current = JSON.stringify(sanitized);
      setQuestions(sanitized);
      setEditingQuestionId(null);
      setTemplateMsg({
        kind: 'ok',
        text: copy.errors.questionsSavedCount(sanitized.length),
      });
    } catch (err) {
      setTemplateMsg({
        kind: 'err',
        text: extractErrorMessage(err, copy.errors.saveQuestionsFailed),
      });
    } finally {
      setTemplateSaving(false);
    }
  }

  const maxDay = daysInMonth(cycleStartMonth);
  const safeDay = Math.min(cycleStartDay, maxDay);
  const cyclePreview = computeCycleBounds(today, cycleStartMonth, safeDay);
  const isCustomStart = cycleStartMonth !== 1 || safeDay !== 1;

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const cleaned = handle.trim();
    if (!cleaned) {
      setProfileMsg({ kind: 'err', text: copy.errors.handleEmpty });
      return;
    }
    setProfileSaving(true);
    setProfileMsg(null);
    try {
      await onSaveConfig({
        ...config,
        handle: cleaned,
        cycleStartMonth,
        cycleStartDay: safeDay,
      });
      setProfileMsg({ kind: 'ok', text: copy.errors.profileSavedLocal });
    } catch (err) {
      setProfileMsg({
        kind: 'err',
        text: extractErrorMessage(err, copy.errors.saveProfileFailed),
      });
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSaveGoalProfile(e: FormEvent) {
    e.preventDefault();
    const cleanedGoals = goalInputs.map((g) => g.trim()).filter(Boolean).slice(0, 3);
    const cleanedRecovery = recovery.trim() || undefined;
    const cleanedDistraction = distraction.trim() || undefined;
    setGoalSaving(true);
    setGoalMsg(null);
    try {
      await onSaveConfig({
        ...config,
        goals: cleanedGoals.length > 0 ? cleanedGoals : undefined,
        recovery: cleanedRecovery,
        distraction: cleanedDistraction,
      });
      setGoalInputs([
        cleanedGoals[0] ?? '',
        cleanedGoals[1] ?? '',
        cleanedGoals[2] ?? '',
      ]);
      setRecovery(cleanedRecovery ?? '');
      setDistraction(cleanedDistraction ?? '');
      const hasAny =
        cleanedGoals.length > 0 || Boolean(cleanedRecovery) || Boolean(cleanedDistraction);
      setGoalMsg({
        kind: 'ok',
        text: hasAny ? copy.settings.goalProfileSaved : copy.settings.goalProfileCleared,
      });
    } catch (err) {
      setGoalMsg({
        kind: 'err',
        text: extractErrorMessage(err, copy.errors.saveGoalProfileFailed),
      });
    } finally {
      setGoalSaving(false);
    }
  }

  const isOllama = provider === 'ollama';
  const providerOptions: { value: AiProvider; label: string }[] = [
    ...PROVIDER_OPTIONS,
    { value: 'ollama', label: copy.settings.ollamaOption },
  ];

  async function handleSaveAi(e: FormEvent) {
    e.preventDefault();
    setAiSaving(true);
    setAiMsg(null);
    const savedKey = isOllama ? '' : apiKey.trim();
    try {
      await onSaveConfig({
        ...config,
        ai: {
          provider,
          apiKey: savedKey,
          model: model.trim() || DEFAULT_MODELS[provider],
        },
      });
      setAiMsg({
        kind: 'ok',
        text: isOllama
          ? copy.settings.ollamaSaved
          : savedKey
            ? copy.settings.aiSaved
            : copy.settings.aiKeyCleared,
      });
    } catch (err) {
      setAiMsg({
        kind: 'err',
        text: extractErrorMessage(err, copy.errors.saveAiFailed),
      });
    } finally {
      setAiSaving(false);
    }
  }

  async function handleTestConnection() {
    const trimmedKey = isOllama ? '' : apiKey.trim();
    if (!isOllama && !trimmedKey) {
      setAiMsg({ kind: 'err', text: copy.settings.enterKeyBeforeTest });
      return;
    }
    const trimmedModel = model.trim() || DEFAULT_MODELS[provider];
    setAiTesting(true);
    setAiMsg(null);
    try {
      const okMsg = await testAiConnection({
        provider,
        apiKey: trimmedKey,
        model: trimmedModel,
      });
      setAiMsg({ kind: 'ok', text: okMsg });
    } catch (err) {
      setAiMsg({
        kind: 'err',
        text: extractErrorMessage(err, copy.errors.testConnectionFailed),
      });
    } finally {
      setAiTesting(false);
    }
  }

  async function handleOpenFolder() {
    setFolderErr(null);
    try {
      await openDataDir();
    } catch (err) {
      setFolderErr(extractErrorMessage(err, copy.errors.openFolderFailed));
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
              {copy.settings.appearanceTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
              {copy.settings.appearanceDesc}
            </p>
          </div>

          <div
            role="group"
            aria-label={copy.settings.themeLabel}
            className="inline-flex rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] p-0.5"
          >
            {([
              { id: 'dark' as const, label: copy.settings.dark, Icon: MoonIcon },
              { id: 'light' as const, label: copy.settings.light, Icon: SunIcon },
            ]).map(({ id, label, Icon }) => {
              const active = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectTheme(id)}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-ink)]'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                  ].join(' ')}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border-subtle)] pt-3">
          <span className="text-xs font-medium text-[var(--color-ink-secondary)]">
            {copy.settings.languageLabel}
          </span>
          <div
            role="group"
            aria-label={copy.settings.languageLabel}
            className="inline-flex rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] p-0.5"
          >
            {([
              { id: 'en' as const, label: copy.settings.english },
              { id: 'id' as const, label: copy.settings.indonesian },
            ]).map(({ id, label }) => {
              const active = language === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void onSelectLanguage(id)}
                  className={[
                    'rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-ink)]'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                  ].join(' ')}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4"
        noValidate
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
            {copy.settings.profileTitle}
          </h2>
          {isCustomStart && (
            <button
              type="button"
              onClick={() => {
                setCycleStartMonth(1);
                setCycleStartDay(1);
              }}
              className="rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink-primary)]"
            >
              Reset to Jan 1
            </button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="settings-handle"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.settings.nameLabel}
            </label>
            <input
              id="settings-handle"
              type="text"
              maxLength={40}
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className="w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="settings-month"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              Custom cycle start month
            </label>
            <select
              id="settings-month"
              value={cycleStartMonth}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCycleStartMonth(next);
                setCycleStartDay((d) => Math.min(d, daysInMonth(next)));
              }}
              className="jt-select w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)]"
            >
              {FULL_MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-day"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              Custom cycle start day
            </label>
            <select
              id="settings-day"
              value={safeDay}
              onChange={(e) => setCycleStartDay(Number(e.target.value))}
              className="jt-select w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)] tabular-nums"
            >
              {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="mt-2.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
          Active cycle: {formatShortDate(cyclePreview.startDate)} to{' '}
          {formatShortDate(cyclePreview.endDate)} ({cyclePreview.totalDays} days &middot;{' '}
          {cyclePreview.cycleLabel}). Defaults to January 1 for a standard calendar year.
        </p>

        {profileMsg && (
          <p
            role={profileMsg.kind === 'err' ? 'alert' : 'status'}
            className={[
              'mt-2.5 rounded-[8px] border px-3 py-2 text-xs',
              profileMsg.kind === 'err'
                ? 'border-[var(--color-error-border)] bg-[var(--color-error-bg)] text-[var(--color-error)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-primary)]',
            ].join(' ')}
          >
            {profileMsg.text}
          </p>
        )}

        <div className="mt-3 flex justify-end">
          <button
            type="submit"
            disabled={profileSaving}
            className="rounded-[8px] bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-55"
          >
            {profileSaving ? copy.settings.saving : copy.settings.saveProfile}
          </button>
        </div>
      </form>

      <form
        onSubmit={handleSaveGoalProfile}
        className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4"
        noValidate
      >
        <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
          {copy.settings.goalProfileTitle}
        </h2>
        <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
          {copy.settings.goalProfileDesc}
        </p>

        <div className="mt-3 space-y-3">
          <div>
            <span className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]">
              {copy.settings.goalsLabel}
            </span>
            <div className="space-y-2">
              {goalInputs.map((goal, idx) => (
                <input
                  key={idx}
                  id={`settings-goal-${idx + 1}`}
                  type="text"
                  maxLength={120}
                  aria-label={copy.settings.goalPlaceholder(idx + 1)}
                  value={goal}
                  onChange={(e) => {
                    const value = e.target.value;
                    setGoalInputs((prev) => {
                      const next: [string, string, string] = [...prev];
                      next[idx] = value;
                      return next;
                    });
                    setGoalMsg(null);
                  }}
                  placeholder={copy.settings.goalPlaceholder(idx + 1)}
                  className="w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)]"
                />
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-recovery"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.settings.recoveryLabel}
            </label>
            <textarea
              id="settings-recovery"
              rows={2}
              maxLength={300}
              value={recovery}
              onChange={(e) => {
                setRecovery(e.target.value);
                setGoalMsg(null);
              }}
              placeholder={copy.settings.recoveryPlaceholder}
              className="w-full resize-none rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)]"
            />
          </div>

          <div>
            <label
              htmlFor="settings-distraction"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.settings.distractionLabel}
            </label>
            <textarea
              id="settings-distraction"
              rows={2}
              maxLength={300}
              value={distraction}
              onChange={(e) => {
                setDistraction(e.target.value);
                setGoalMsg(null);
              }}
              placeholder={copy.settings.distractionPlaceholder}
              className="w-full resize-none rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)]"
            />
          </div>
        </div>

        {goalMsg && (
          <p
            role={goalMsg.kind === 'err' ? 'alert' : 'status'}
            className={[
              'mt-2.5 rounded-[8px] border px-3 py-2 text-xs',
              goalMsg.kind === 'err'
                ? 'border-[var(--color-error-border)] bg-[var(--color-error-bg)] text-[var(--color-error)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-primary)]',
            ].join(' ')}
          >
            {goalMsg.text}
          </p>
        )}

        <div className="mt-3 flex justify-end">
          <button
            type="submit"
            disabled={goalSaving}
            className="rounded-[8px] bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-55"
          >
            {goalSaving ? copy.settings.saving : copy.settings.saveGoalProfile}
          </button>
        </div>
      </form>

      <form
        onSubmit={handleSaveAi}
        className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4"
        noValidate
      >
        <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
          {copy.settings.aiTitle}
        </h2>
        <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
          {copy.settings.aiDesc}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="settings-provider"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.settings.providerLabel}
            </label>
            <select
              id="settings-provider"
              value={provider}
              onChange={(e) => {
                const next = e.target.value as AiProvider;
                setProvider(next);
                setModel(DEFAULT_MODELS[next]);
                setAiMsg(null);
              }}
              className="jt-select w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)]"
            >
              {providerOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-model"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.settings.modelLabel}
            </label>
            <input
              id="settings-model"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={DEFAULT_MODELS[provider]}
              className="w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)]"
            />
          </div>
        </div>

        {isOllama ? (
          <p className="mt-3 rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-xs text-[var(--color-ink-muted)]">
            {copy.settings.ollamaLocalNote}
          </p>
        ) : (
          <div className="mt-3">
            <label
              htmlFor="settings-api-key"
              className="mb-1 block text-xs font-medium text-[var(--color-ink-secondary)]"
            >
              {copy.settings.apiKeyLabel}
            </label>
            <div className="flex gap-2">
              <input
                id="settings-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={copy.settings.apiKeyPlaceholder}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)]"
              />
              <button
                type="button"
                aria-pressed={showKey}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                onClick={() => setShowKey((prev) => !prev)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-3 py-2 text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink-primary)]"
              >
                {showKey ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                <span>{showKey ? copy.settings.hideKey : copy.settings.showKey}</span>
              </button>
            </div>
          </div>
        )}

        {aiMsg && (
          <p
            role={aiMsg.kind === 'err' ? 'alert' : 'status'}
            className={[
              'mt-2.5 break-words rounded-[8px] border px-3 py-2 text-xs',
              aiMsg.kind === 'err'
                ? 'border-[var(--color-error-border)] bg-[var(--color-error-bg)] text-[var(--color-error)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-primary)]',
            ].join(' ')}
          >
            {aiMsg.text}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {!isOllama && apiKey.trim() && (
            <button
              type="button"
              onClick={() => {
                setApiKey('');
                setAiMsg(null);
              }}
              className="rounded-[8px] border border-[var(--color-border-subtle)] px-3 py-1.5 text-xs text-[var(--color-ink-secondary)] hover:bg-[var(--color-card)]"
            >
              {copy.settings.clearKey}
            </button>
          )}
          <button
            type="button"
            disabled={aiTesting || aiSaving}
            onClick={() => void handleTestConnection()}
            className="rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)] disabled:opacity-55"
          >
            {aiTesting ? copy.settings.testing : copy.settings.testConnection}
          </button>
          <button
            type="submit"
            disabled={aiSaving || aiTesting}
            className="rounded-[8px] bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-55"
          >
            {aiSaving ? copy.settings.saving : copy.settings.saveAi}
          </button>
        </div>
      </form>

      <form
        onSubmit={handleSaveTemplateQuestions}
        className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4"
        noValidate
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
              {copy.settings.questionsTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
              {copy.settings.questionsDesc}
            </p>
          </div>
          <button
            type="button"
            onClick={resetQuestionsToDefault}
            className="rounded-[6px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-secondary)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink-primary)]"
          >
            {copy.settings.resetDefault}
          </button>
        </div>

        <ol className="mt-3 space-y-2">
          {questions.map((q, idx) => {
            const isEditing = editingQuestionId === q.id;
            const canDelete = questions.length > 1;
            return (
              <li
                key={q.id}
                className="rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-[var(--color-ink-muted)] tabular-nums">
                        {idx + 1}.
                      </span>
                      <span className="rounded border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-secondary)]">
                        {q.type === 'choice' ? copy.settings.choiceBadge : copy.settings.textBadge}
                      </span>
                      {q.type === 'text' && q.optional && (
                        <span className="text-[10px] text-[var(--color-ink-muted)]">
                          Optional
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs font-medium text-[var(--color-ink-primary)]">
                      {q.prompt.trim() || 'Untitled question'}
                    </p>
                    {!isEditing && q.type === 'choice' && q.options && (
                      <p className="mt-1 truncate text-[11px] text-[var(--color-ink-muted)]">
                        {q.options.map((o) => `${o.key}: ${o.label}`).join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`Move question ${idx + 1} up`}
                      title="Move up"
                      onClick={() => moveQuestion(idx, -1)}
                      className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)] hover:text-[var(--color-ink-primary)] disabled:opacity-30"
                    >
                      <ChevronUpIcon size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === questions.length - 1}
                      aria-label={`Move question ${idx + 1} down`}
                      title="Move down"
                      onClick={() => moveQuestion(idx, 1)}
                      className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)] hover:text-[var(--color-ink-primary)] disabled:opacity-30"
                    >
                      <ChevronDownIcon size={13} />
                    </button>
                    <button
                      type="button"
                      aria-expanded={isEditing}
                      aria-label={isEditing ? `Close editor for question ${idx + 1}` : `Edit question ${idx + 1}`}
                      onClick={() => setEditingQuestionId(isEditing ? null : q.id)}
                      className={[
                        'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium',
                        isEditing
                          ? 'bg-[var(--color-tile-active)] text-[var(--color-ink-primary)]'
                          : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)] hover:text-[var(--color-ink-primary)]',
                      ].join(' ')}
                    >
                      <EditIcon size={12} />
                      <span>{isEditing ? copy.settings.done : copy.settings.edit}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canDelete}
                      aria-label={`Delete question ${idx + 1}`}
                      title={canDelete ? 'Delete question' : 'Keep at least 1 question'}
                      onClick={() => deleteQuestion(q.id)}
                      className="rounded p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-tile)] hover:text-[var(--color-ink-primary)] disabled:opacity-30"
                    >
                      <TrashIcon size={13} />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-3 space-y-3 border-t border-[var(--color-border-subtle)] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--color-ink-secondary)]">
                        Question type
                      </span>
                      <div
                        role="group"
                        aria-label={`Question ${idx + 1} type`}
                        className="inline-flex rounded-[7px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-0.5"
                      >
                        {([
                          { value: 'choice' as const, label: 'Choice (A/B/C)' },
                          { value: 'text' as const, label: 'Free Text' },
                        ]).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={q.type === opt.value}
                            onClick={() => switchQuestionType(q.id, opt.value)}
                            className={[
                              'rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors',
                              q.type === opt.value
                                ? 'bg-[var(--color-accent)] text-[var(--color-accent-ink)]'
                                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
                            ].join(' ')}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`q-prompt-${q.id}`}
                        className="mb-1 block text-[11px] font-medium text-[var(--color-ink-secondary)]"
                      >
                        Prompt
                      </label>
                      <input
                        id={`q-prompt-${q.id}`}
                        type="text"
                        maxLength={140}
                        value={q.prompt}
                        onChange={(e) => {
                          const value = e.currentTarget.value;
                          updateQuestion(q.id, (curr) => ({ ...curr, prompt: value }));
                        }}
                        placeholder="e.g., Did you stay focused during deep work?"
                        className="w-full rounded-[7px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-2.5 py-1.5 text-xs text-[var(--color-ink-primary)] placeholder:text-[var(--color-ink-muted)]"
                      />
                    </div>

                    {q.type === 'choice' ? (
                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-medium text-[var(--color-ink-secondary)]">
                          Options (scored A = 3, B = 2, C = 1 for offline fallback)
                        </span>
                        {(q.options ?? DEFAULT_CHOICE_OPTIONS).map((opt) => (
                          <div key={opt.key} className="flex items-center gap-2">
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[var(--color-tile-active)] text-[11px] font-semibold text-[var(--color-ink-primary)]">
                              {opt.key}
                            </span>
                            <input
                              id={`q-opt-${q.id}-${opt.key}`}
                              type="text"
                              maxLength={60}
                              aria-label={`Option ${opt.key} label`}
                              value={opt.label}
                              onChange={(e) => {
                                const value = e.currentTarget.value;
                                updateQuestion(q.id, (curr) => ({
                                  ...curr,
                                  options: (curr.options ?? DEFAULT_CHOICE_OPTIONS).map((o) =>
                                    o.key === opt.key ? { ...o, label: value } : o
                                  ),
                                }));
                              }}
                              className="w-full rounded-[7px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] px-2.5 py-1.5 text-xs text-[var(--color-ink-primary)]"
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--color-ink-secondary)]">
                        <input
                          type="checkbox"
                          checked={Boolean(q.optional)}
                          onChange={(e) =>
                            updateQuestion(q.id, (curr) => ({
                              ...curr,
                              optional: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                        />
                        <span>Allow clicking Skip in chat</span>
                      </label>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {templateMsg && (
          <p
            role={templateMsg.kind === 'err' ? 'alert' : 'status'}
            className={[
              'mt-2.5 break-words rounded-[8px] border px-3 py-2 text-xs',
              templateMsg.kind === 'err'
                ? 'border-[var(--color-error-border)] bg-[var(--color-error-bg)] text-[var(--color-error)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-card)] text-[var(--color-ink-primary)]',
            ].join(' ')}
          >
            {templateMsg.text}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={questions.length >= 20}
              onClick={() => addQuestion('choice')}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)] disabled:opacity-45"
            >
              <PlusIcon size={13} />
              <span>Add Choice</span>
            </button>
            <button
              type="button"
              disabled={questions.length >= 20}
              onClick={() => addQuestion('text')}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)] disabled:opacity-45"
            >
              <PlusIcon size={13} />
              <span>Add Text</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={templateSaving}
            className="rounded-[8px] bg-[var(--color-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-accent-ink)] disabled:opacity-55"
          >
            {templateSaving ? copy.settings.saving : copy.settings.saveQuestions}
          </button>
        </div>
      </form>

      <div className="rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-tile)] p-4">
        <h2 className="text-sm font-semibold text-[var(--color-ink-primary)]">
          {copy.settings.storageTitle}
        </h2>
        <p className="mt-1 break-all text-xs text-[var(--color-ink-muted)]">
          {dataDir}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-card)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-primary)] hover:border-[var(--color-accent)]"
          >
            <FolderIcon size={14} />
            {copy.settings.openDataFolder}
          </button>
          {folderErr && (
            <span className="text-xs text-[var(--color-error)]" role="alert">
              {folderErr}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
