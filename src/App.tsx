import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  isAiConfigured,
  type AddTraceInput,
  AnnualRecapCache,
  AppLanguage,
  AuditLevel,
  BootstrapPayload,
  CheckInAnswers,
  DayRecord,
  TemplateAnswerPair,
  TemplateQuestion,
  UpdateTraceInput,
  UserConfig,
} from './types/schema';
import {
  buildCycleCalendar,
  computeCycleBounds,
  computeOverviewStats,
  formatShortDate,
  type HeatmapCell,
  type RangeFilter,
} from './lib/cycleMath';
import {
  buildCheckInAnswersFromResponses,
  inferLevelFromResponses,
  resolveTemplateQuestions,
  type ChoiceKey,
} from './lib/templateMath';
import {
  addTrace,
  bootstrap,
  deleteTrace,
  runDailyAudit,
  saveConfig,
  sendChatMessage,
  setManualLevel,
  updateTrace,
} from './lib/ipc';
import {
  isDateLaunchLocked,
  useLaunchCountdown,
  useMidnightClock,
} from './hooks/useMidnightClock';
import { GlassRegistry, GlassRegistryContext } from './lib/glassRegistry';
import { applyTheme, readStoredTheme, type ThemeMode } from './lib/theme';
import {
  applyLanguage,
  formatAuditLabel,
  getCopy,
  normalizeLanguage,
  readStoredLanguage,
} from './lib/i18n';
import { GalaxyCanvas } from './components/GalaxyCanvas';
import { LiquidGlassLayer, type LiquidGlassHandle } from './components/LiquidGlassLayer';
import { LiquidTabBar } from './components/LiquidTabBar';
import { TopBar } from './components/TopBar';
import { OnboardingModal } from './components/OnboardingModal';
import { BirthdayUnlockModal } from './components/BirthdayUnlockModal';
import { OverviewCard } from './components/OverviewCard';
import { CalendarView, type CalendarMode } from './components/CalendarView';
import { TracesView } from './components/TracesView';
import { RecapView } from './components/RecapView';
import { SettingsView } from './components/SettingsView';
import { DayDetailDrawer } from './components/DayDetailDrawer';
import { ChatStream, type ChatItem } from './components/ChatStream';
import { FloatingInputBar } from './components/FloatingInputBar';
import { CloseIcon } from './components/Icons';

type TabId = 'overview' | 'calendar' | 'traces' | 'recap' | 'settings';

const EMPTY_ANSWERS: CheckInAnswers = {
  accomplished: '',
  sleep: '',
  nutrition: '',
  highlightOrBlocker: '',
  overallVibe: '',
};

type FlowStage =
  | { kind: 'idle' }
  | { kind: 'confirm-template-overwrite' }
  | { kind: 'confirm-audit-overwrite' }
  | {
      kind: 'template-step';
      questions: TemplateQuestion[];
      index: number;
      responses: TemplateAnswerPair[];
    };

function buildInitialTodayChat(day: DayRecord | undefined): ChatItem[] {
  if (!day) return [];
  const list: ChatItem[] = [];
  for (const t of day.traces) {
    list.push({
      id: `trace-${t.id}`,
      role: 'user',
      kind: 'trace',
      text: t.content,
      timestamp: t.createdAt,
      highlighted: t.highlighted,
      tags: t.tags,
      attachments: t.attachments,
    });
  }
  for (const m of day.chatMessages ?? []) {
    list.push({
      id: `chat-${m.id}`,
      role: m.role,
      kind: 'chat',
      text: m.content,
      timestamp: m.timestamp,
    });
  }
  list.sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? ''));
  if (day.audit) {
    list.push({
      id: `audit-init-${day.audit.createdAt}`,
      role: 'assistant',
      audit: day.audit,
      timestamp: day.audit.createdAt,
    });
  }
  return list;
}

export function App() {
  const [payload, setPayload] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [panelVisible, setPanelVisible] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [range, setRange] = useState<RangeFilter>('year');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedExtra, setSelectedExtra] = useState<DayRecord | undefined>(undefined);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('month');
  const [midnightNotice, setMidnightNotice] = useState<string | null>(null);
  const [burstTrigger, setBurstTrigger] = useState(0);
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [language, setLanguage] = useState<AppLanguage>(readStoredLanguage);

  const glassRegistry = useMemo(() => new GlassRegistry(), []);
  const glassLayerRef = useRef<LiquidGlassHandle | null>(null);
  const bentoPanelRef = useRef<HTMLElement | null>(null);
  const inputWrapRef = useRef<HTMLDivElement | null>(null);
  const [streamMaxHeight, setStreamMaxHeight] = useState<number | null>(null);

  const handleGalaxyAfterRender = useCallback((sourceCanvas: HTMLCanvasElement) => {
    glassLayerRef.current?.renderFromBackdrop(sourceCanvas);
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyLanguage(language);
  }, [language]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const copy = useMemo(() => getCopy(language), [language]);
  const localizedTabs = useMemo(
    () => [
      { id: 'overview' as const, label: copy.tabs.overview },
      { id: 'calendar' as const, label: copy.tabs.calendar },
      { id: 'traces' as const, label: copy.tabs.traces },
      { id: 'recap' as const, label: copy.tabs.recap },
      { id: 'settings' as const, label: copy.tabs.settings },
    ],
    [copy]
  );

  const [chatItems, setChatItems] = useState<ChatItem[]>([]);
  // Keep historical chat collapsed on initial open so the centered Bento card stays unobstructed.
  const [chatCollapsed, setChatCollapsed] = useState(true);
  const [flow, setFlow] = useState<FlowStage>({ kind: 'idle' });
  const [auditing, setAuditing] = useState(false);
  const [chatMode, setChatMode] = useState(false);
  const [chatting, setChatting] = useState(false);

  // Measure available vertical space below the centered Bento card so ChatStream never overlaps it.
  useEffect(() => {
    const recompute = () => {
      const vh = window.innerHeight;
      if (!panelVisible) {
        setStreamMaxHeight(Math.round(vh * 0.45));
        return;
      }
      const panelEl = bentoPanelRef.current;
      const inputEl = inputWrapRef.current;
      if (!panelEl || !inputEl) {
        setStreamMaxHeight(Math.round(vh * 0.24));
        return;
      }
      const panelRect = panelEl.getBoundingClientRect();
      const inputRect = inputEl.getBoundingClientRect();
      const clearanceFromCard = 16;
      const streamHeaderAndGap = 44; // "Today's stream (N)" row (~28px) + margins (16px).
      const available = Math.floor(
        inputRect.top - panelRect.bottom - clearanceFromCard - streamHeaderAndGap
      );
      setStreamMaxHeight(Math.max(0, Math.min(available, Math.round(vh * 0.45))));
    };

    recompute();
    const ro = new ResizeObserver(recompute);
    if (bentoPanelRef.current) ro.observe(bentoPanelRef.current);
    if (inputWrapRef.current) ro.observe(inputWrapRef.current);
    window.addEventListener('resize', recompute);
    window.addEventListener('scroll', recompute, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recompute);
      window.removeEventListener('scroll', recompute);
    };
  }, [panelVisible, activeTab, calendarMode, chatCollapsed, chatItems.length, chatMode, payload]);

  const setBentoPanelNode = useCallback(
    (node: HTMLElement | null) => {
      if (bentoPanelRef.current && bentoPanelRef.current !== node) {
        glassRegistry.unregister('bento-panel');
      }
      bentoPanelRef.current = node;
      if (node) {
        glassRegistry.register({
          id: 'bento-panel',
          element: node,
          kind: 0,
          radius: 16,
          order: 10,
        });
      }
    },
    [glassRegistry]
  );

  const pushChat = useCallback((item: Omit<ChatItem, 'id'>) => {
    setChatCollapsed(false);
    setChatItems((prev) => [...prev, { ...item, id: crypto.randomUUID() }]);
  }, []);

  const clearInteractivePrompts = useCallback(() => {
    setChatItems((prev) =>
      prev.map((item) =>
        item.options || item.confirmKind || item.showSkip || item.showCancelOnly
          ? {
              ...item,
              options: undefined,
              confirmKind: undefined,
              showSkip: undefined,
              showCancelOnly: undefined,
            }
          : item
      )
    );
  }, []);

  const loadApp = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await bootstrap();
      setPayload(data);
      if (data.config.language) {
        setLanguage(normalizeLanguage(data.config.language));
      }
      setChatItems(buildInitialTodayChat(data.cycle.days[data.today]));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load local data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApp();
  }, [loadApp]);

  // Pressing Escape hides the centered panel when no drawer or form input is active.
  useEffect(() => {
    if (!panelVisible || selectedDate) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      setPanelVisible(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panelVisible, selectedDate]);

  const handleMidnightRollover = useCallback(async (newToday: string) => {
    try {
      const next = await bootstrap();
      setPayload(next);
      setChatItems(buildInitialTodayChat(next.cycle.days[next.today]));
      setFlow({ kind: 'idle' });
      setMidnightNotice(
        `Day locked at midnight. Active composer shifted to ${formatShortDate(newToday)}.`
      );
    } catch {
      setPayload((prev) => (prev ? { ...prev, today: newToday } : prev));
    }
  }, []);

  useMidnightClock(payload?.today ?? null, handleMidnightRollover);
  const isLaunchLocked = isDateLaunchLocked(payload?.today);
  const launchCountdown = useLaunchCountdown(isLaunchLocked);

  function applyDayUpdate(day: DayRecord) {
    setPayload((prev) => {
      if (!prev) return prev;
      const nextDays = { ...prev.cycle.days };
      if (
        day.traces.length === 0 &&
        !day.manualLevel &&
        !day.audit &&
        (day.chatMessages?.length ?? 0) === 0
      ) {
        delete nextDays[day.date];
      } else {
        nextDays[day.date] = day;
      }
      return {
        ...prev,
        cycle: { ...prev.cycle, days: nextDays },
      };
    });
  }

  async function handleSaveConfig(config: UserConfig) {
    const next = await saveConfig(config);
    setPayload(next);
  }

  async function handleAddTrace(input: AddTraceInput) {
    const updatedDay = await addTrace(input);
    applyDayUpdate(updatedDay);
    const newest = updatedDay.traces[updatedDay.traces.length - 1];
    if (newest) {
      pushChat({
        role: 'user',
        text: newest.content,
        timestamp: newest.createdAt,
        highlighted: newest.highlighted,
        tags: newest.tags,
        attachments: newest.attachments,
      });
    }
    setBurstTrigger((n) => n + 1);
  }

  async function handleUpdateTrace(input: UpdateTraceInput) {
    const updatedDay = await updateTrace(input);
    applyDayUpdate(updatedDay);
  }

  async function handleDeleteTrace(date: string, traceId: string) {
    const updatedDay = await deleteTrace(date, traceId);
    applyDayUpdate(updatedDay);
  }

  async function handleSetManualLevel(level: AuditLevel | null) {
    if (!payload) return;
    const updatedDay = await setManualLevel(payload.today, level);
    applyDayUpdate(updatedDay);
  }

  const runAuditInChat = useCallback(
    async (answers: CheckInAnswers, manualLevel?: AuditLevel) => {
      if (!payload) return;
      clearInteractivePrompts();
      setFlow({ kind: 'idle' });
      setAuditing(true);
      const pendingId = crypto.randomUUID();
      setChatCollapsed(false);
      setChatItems((prev) => [
        ...prev,
        {
          id: pendingId,
          role: 'assistant',
          text: isAiConfigured(payload.config.ai)
            ? copy.chatStream.runningAudit
            : copy.chatStream.savingOfflineCheckin,
        },
      ]);

      try {
        const outcome = await runDailyAudit({
          date: payload.today,
          answers,
          manualLevel,
        });
        applyDayUpdate(outcome.day);
        setBurstTrigger((n) => n + 1);
        const saved = outcome.day.audit;
        setChatItems((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? {
                  id: pendingId,
                  role: 'assistant',
                  audit: saved,
                  warning: outcome.warning,
                  showSettingsAction: Boolean(outcome.warning),
                  timestamp: saved?.createdAt,
                }
              : item
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : copy.chatStream.unableToRunAudit;
        setChatItems((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? {
                  id: pendingId,
                  role: 'assistant',
                  text: msg,
                }
              : item
          )
        );
      } finally {
        setAuditing(false);
      }
    },
    [clearInteractivePrompts, copy.chatStream, payload]
  );

  const promptTemplateQuestion = useCallback(
    (questions: TemplateQuestion[], index: number, responses: TemplateAnswerPair[]) => {
      const q = questions[index];
      if (!q) return;
      const total = questions.length;
      setFlow({ kind: 'template-step', questions, index, responses });
      if (q.type === 'choice' && q.options && q.options.length > 0) {
        pushChat({
          role: 'assistant',
          text: `${index + 1}/${total} · ${q.prompt}`,
          options: q.options,
        });
      } else {
        const hint = q.optional
          ? copy.chatStream.templateTextHintOptional
          : copy.chatStream.templateTextHintRequired;
        pushChat({
          role: 'assistant',
          text: `${index + 1}/${total} · ${q.prompt} ${hint}`,
          showSkip: Boolean(q.optional),
          showCancelOnly: !q.optional,
        });
      }
    },
    [copy.chatStream, pushChat]
  );

  const beginTemplateQuestions = useCallback(() => {
    if (!payload) return;
    clearInteractivePrompts();
    const questions = resolveTemplateQuestions(payload.config.templateQuestions, language);
    promptTemplateQuestion(questions, 0, []);
  }, [clearInteractivePrompts, language, payload, promptTemplateQuestion]);

  const handleStartTemplate = useCallback(() => {
    if (!payload || auditing) return;
    const existing = payload.cycle.days[payload.today]?.audit;
    clearInteractivePrompts();
    if (existing) {
      setFlow({ kind: 'confirm-template-overwrite' });
      pushChat({
        role: 'assistant',
        text: copy.chatStream.confirmTemplateOverwrite(
          formatAuditLabel(existing.label, language),
          existing.level
        ),
        confirmKind: 'template-overwrite',
      });
      return;
    }
    beginTemplateQuestions();
  }, [auditing, beginTemplateQuestions, clearInteractivePrompts, copy.chatStream, payload, pushChat]);

  const handleSendChat = useCallback(
    async (message: string) => {
      if (!payload || chatting) return;
      const cleaned = message.trim();
      if (!cleaned) return;
      const nowIso = new Date().toISOString();
      const pendingId = crypto.randomUUID();
      setChatCollapsed(false);
      setChatting(true);
      setChatItems((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'user',
          kind: 'chat',
          text: cleaned,
          timestamp: nowIso,
        },
        {
          id: pendingId,
          role: 'assistant',
          kind: 'chat',
          text: isAiConfigured(payload.config.ai)
            ? copy.chatStream.thinking
            : copy.chatStream.savingChatMessage,
        },
      ]);

      try {
        const outcome = await sendChatMessage({
          date: payload.today,
          message: cleaned,
        });
        applyDayUpdate(outcome.day);
        setBurstTrigger((n) => n + 1);
        setChatItems((prev) =>
          prev.map((item) => {
            if (item.id !== pendingId) return item;
            if (outcome.reply) {
              return {
                id: `chat-${outcome.reply.id}`,
                role: 'assistant',
                kind: 'chat',
                text: outcome.reply.content,
                timestamp: outcome.reply.timestamp,
              };
            }
            return {
              id: pendingId,
              role: 'assistant',
              kind: 'chat',
              warning: outcome.warning ?? copy.chatStream.chatSavedOffline,
              showSettingsAction: true,
            };
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : copy.chatStream.unableToSendChat;
        setChatItems((prev) =>
          prev.map((item) =>
            item.id === pendingId
              ? {
                  id: pendingId,
                  role: 'assistant',
                  kind: 'chat',
                  warning: msg,
                  showSettingsAction: true,
                }
              : item
          )
        );
      } finally {
        setChatting(false);
      }
    },
    [chatting, copy.chatStream, payload]
  );

  const handleEnterChatMode = useCallback(
    (initialMessage?: string) => {
      clearInteractivePrompts();
      setFlow({ kind: 'idle' });
      setChatMode(true);
      setChatCollapsed(false);
      if (initialMessage && initialMessage.trim()) {
        void handleSendChat(initialMessage);
      }
    },
    [clearInteractivePrompts, handleSendChat]
  );

  const handleExitChatMode = useCallback(() => {
    setChatMode(false);
  }, []);

  const handleRunDirectAudit = useCallback(() => {
    if (!payload || auditing) return;
    const todayRecord = payload.cycle.days[payload.today];
    const hasTraces = (todayRecord?.traces.length ?? 0) > 0;
    const hasChat = (todayRecord?.chatMessages?.length ?? 0) > 0;
    const existing = todayRecord?.audit;
    clearInteractivePrompts();

    if (!hasTraces && !hasChat && !existing) {
      pushChat({
        role: 'assistant',
        text: copy.chatStream.auditRequiresEntry,
      });
      return;
    }
    if (existing) {
      setFlow({ kind: 'confirm-audit-overwrite' });
      pushChat({
        role: 'assistant',
        text: copy.chatStream.confirmAuditOverwrite(
          formatAuditLabel(existing.label, language),
          existing.level
        ),
        confirmKind: 'audit-overwrite',
      });
      return;
    }
    void runAuditInChat(EMPTY_ANSWERS, todayRecord?.manualLevel);
  }, [auditing, clearInteractivePrompts, copy.chatStream, payload, pushChat, runAuditInChat]);

  const handleConfirmOverwrite = useCallback(
    (kind: 'template-overwrite' | 'audit-overwrite') => {
      if (!payload) return;
      if (kind === 'template-overwrite') {
        beginTemplateQuestions();
      } else {
        const todayRecord = payload.cycle.days[payload.today];
        void runAuditInChat(
          todayRecord?.audit?.answers ?? EMPTY_ANSWERS,
          todayRecord?.manualLevel
        );
      }
    },
    [beginTemplateQuestions, payload, runAuditInChat]
  );

  const handleCancelFlow = useCallback(() => {
    clearInteractivePrompts();
    setFlow({ kind: 'idle' });
  }, [clearInteractivePrompts]);

  const advanceTemplateStep = useCallback(
    (
      questions: TemplateQuestion[],
      currentIndex: number,
      nextResponses: TemplateAnswerPair[]
    ) => {
      if (currentIndex + 1 < questions.length) {
        promptTemplateQuestion(questions, currentIndex + 1, nextResponses);
      } else {
        const answers = buildCheckInAnswersFromResponses(nextResponses);
        const level = inferLevelFromResponses(nextResponses);
        void runAuditInChat(answers, level);
      }
    },
    [promptTemplateQuestion, runAuditInChat]
  );

  const handlePickTemplateChoice = useCallback(
    (key: ChoiceKey) => {
      if (flow.kind !== 'template-step') return;
      const q = flow.questions[flow.index];
      if (!q || q.type !== 'choice' || !q.options) return;
      const opt = q.options.find((o) => o.key === key);
      if (!opt) return;

      clearInteractivePrompts();
      pushChat({
        role: 'user',
        text: `${opt.key} · ${opt.label}`,
      });

      const nextResponses: TemplateAnswerPair[] = [
        ...flow.responses,
        {
          question: q.prompt,
          answer: `${opt.key}: ${opt.label}`,
          score: opt.score,
        },
      ];
      advanceTemplateStep(flow.questions, flow.index, nextResponses);
    },
    [advanceTemplateStep, clearInteractivePrompts, flow, pushChat]
  );

  const handleSubmitTextAnswer = useCallback(
    (text: string) => {
      if (flow.kind !== 'template-step') return;
      const q = flow.questions[flow.index];
      if (!q || q.type !== 'text') return;
      const cleaned = text.trim();
      clearInteractivePrompts();
      if (cleaned) {
        pushChat({ role: 'user', text: cleaned });
      } else {
        pushChat({ role: 'user', text: 'Skipped' });
      }
      const nextResponses: TemplateAnswerPair[] = [
        ...flow.responses,
        ...(cleaned ? [{ question: q.prompt, answer: cleaned }] : []),
      ];
      advanceTemplateStep(flow.questions, flow.index, nextResponses);
    },
    [advanceTemplateStep, clearInteractivePrompts, flow, pushChat]
  );

  const handleSkipTextPrompt = useCallback(() => {
    if (flow.kind !== 'template-step') return;
    const q = flow.questions[flow.index];
    if (!q || q.type !== 'text' || !q.optional) return;
    clearInteractivePrompts();
    pushChat({ role: 'user', text: 'Skipped' });
    advanceTemplateStep(flow.questions, flow.index, flow.responses);
  }, [advanceTemplateStep, clearInteractivePrompts, flow, pushChat]);

  function handleRecapUpdated(recap: AnnualRecapCache) {
    setPayload((prev) =>
      prev ? { ...prev, cycle: { ...prev.cycle, recap } } : prev
    );
  }

  const cycleBounds = useMemo(() => {
    if (!payload) return null;
    return computeCycleBounds(
      payload.today,
      payload.config.cycleStartMonth,
      payload.config.cycleStartDay
    );
  }, [payload]);

  const calendarCells = useMemo(() => {
    if (!payload) return [];
    return buildCycleCalendar(payload.cycle, payload.today, selectedTag, range);
  }, [payload, selectedTag, range]);

  const overviewStats = useMemo(() => {
    if (!payload) return null;
    return computeOverviewStats(calendarCells, payload.today, range, payload.cycle);
  }, [calendarCells, payload, range]);

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-6">
        <p className="text-sm text-[var(--color-ink-muted)]" role="status">
          {copy.app.loading}
        </p>
      </main>
    );
  }

  if (loadError || !payload || !cycleBounds || !overviewStats) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-6">
        <section className="w-full max-w-md rounded-[16px] border border-[var(--color-border-strong)] bg-[var(--color-card)] p-6 text-center">
          <h1 className="text-lg font-semibold text-[var(--color-ink-primary)]">
            {copy.app.loadErrorTitle}
          </h1>
          <p className="mt-2 text-sm text-[var(--color-error)]" role="alert">
            {loadError ?? 'Unexpected empty state.'}
          </p>
          <button
            type="button"
            onClick={() => void loadApp()}
            className="mt-4 rounded-[8px] bg-[var(--color-accent)] px-4 py-2 text-sm font-semibold text-[var(--color-accent-ink)]"
          >
            {copy.app.retry}
          </button>
        </section>
      </main>
    );
  }

  if (!payload.config.onboarded) {
    return (
      <GlassRegistryContext.Provider value={glassRegistry}>
        <div className="relative min-h-dvh">
          <GalaxyCanvas
            cycle={payload.cycle}
            today={payload.today}
            burstTrigger={0}
            theme={theme}
            onAfterRender={handleGalaxyAfterRender}
          />
          <LiquidGlassLayer ref={glassLayerRef} registry={glassRegistry} theme={theme} />
          <div className="relative z-10">
            <OnboardingModal
              today={payload.today}
              initialConfig={payload.config}
              language={language}
              onComplete={handleSaveConfig}
            />
          </div>
        </div>
      </GlassRegistryContext.Provider>
    );
  }

  const todayRecord = payload.cycle.days[payload.today];
  const activeTemplateQuestion =
    flow.kind === 'template-step' ? flow.questions[flow.index] : undefined;
  const awaitingChoice = activeTemplateQuestion?.type === 'choice';
  const awaitingTextAnswer = activeTemplateQuestion?.type === 'text';
  const textAnswerOptional = awaitingTextAnswer && Boolean(activeTemplateQuestion?.optional);
  const textStepKey =
    flow.kind === 'template-step' && awaitingTextAnswer
      ? `${flow.index}-${activeTemplateQuestion?.id}`
      : null;
  const showBottomDock =
    !panelVisible ||
    activeTab === 'overview' ||
    activeTab === 'calendar' ||
    activeTab === 'traces';

  const wideLayout = panelVisible && activeTab === 'calendar' && calendarMode === 'year';

  return (
    <GlassRegistryContext.Provider value={glassRegistry}>
      <div className="relative min-h-dvh">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-[var(--color-accent)] focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--color-accent-ink)]"
        >
          Skip to main content
        </a>

        <GalaxyCanvas
          cycle={payload.cycle}
          today={payload.today}
          burstTrigger={burstTrigger}
          theme={theme}
          onAfterRender={handleGalaxyAfterRender}
        />
        <LiquidGlassLayer ref={glassLayerRef} registry={glassRegistry} theme={theme} />

        <div
          className={[
            'pointer-events-none relative z-10 min-h-dvh px-4',
            showBottomDock ? (activeTab === 'calendar' && !wideLayout ? 'pb-48' : 'pb-32') : 'pb-12',
          ].join(' ')}
        >
          <TopBar
            handle={payload.config.handle}
            dayIndex={cycleBounds.dayIndex}
            cycleLabel={cycleBounds.cycleLabel}
            today={payload.today}
            wide={wideLayout}
            panelVisible={panelVisible}
            onTogglePanel={() => setPanelVisible((prev) => !prev)}
            theme={theme}
            onToggleTheme={toggleTheme}
            language={language}
          />

          <main
            id="main-content"
            tabIndex={-1}
            className={[
              'mx-auto w-full transition-[max-width] duration-300 ease-out',
              wideLayout ? 'max-w-[960px]' : 'max-w-[700px]',
            ].join(' ')}
          >
            {midnightNotice && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-auto mb-3 flex items-center justify-between gap-3 rounded-[10px] border border-[var(--color-border-strong)] bg-[var(--glass-popover-bg)] px-3.5 py-2.5 text-xs text-[var(--color-ink-secondary)] backdrop-blur-md"
              >
                <span>{midnightNotice}</span>
                <button
                  type="button"
                  onClick={() => setMidnightNotice(null)}
                  aria-label="Dismiss notice"
                  className="rounded p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]"
                >
                  <CloseIcon size={14} />
                </button>
              </div>
            )}

            <section
              ref={setBentoPanelNode}
              id="just-trace-center-panel"
              aria-hidden={!panelVisible}
              className={[
                'jt-glass-panel rounded-[16px] transition-opacity duration-200',
                wideLayout ? 'p-3 sm:p-4' : 'p-4 sm:p-5',
                panelVisible
                  ? 'pointer-events-auto opacity-100'
                  : 'pointer-events-none opacity-0 select-none',
              ].join(' ')}
            >
              <LiquidTabBar
                tabs={localizedTabs}
                activeTab={activeTab}
                panelVisible={panelVisible}
                compact={wideLayout}
                onSelectTab={setActiveTab}
              />

            <div
              role="tabpanel"
              id="panel-overview"
              aria-labelledby="tab-overview"
              hidden={activeTab !== 'overview'}
            >
              <OverviewCard
                cells={calendarCells}
                stats={overviewStats}
                today={payload.today}
                cycleLabel={cycleBounds.cycleLabel}
                daysRemaining={cycleBounds.daysRemaining}
                selectedTag={selectedTag}
                onSelectTag={setSelectedTag}
                range={range}
                onSelectRange={setRange}
                todayRecord={todayRecord}
                onSetManualLevel={handleSetManualLevel}
                onSelectCell={(cell: HeatmapCell) => setSelectedDate(cell.date)}
                language={language}
                launchLocked={isLaunchLocked}
              />
            </div>

            <div
              role="tabpanel"
              id="panel-calendar"
              aria-labelledby="tab-calendar"
              hidden={activeTab !== 'calendar'}
            >
              <CalendarView
                today={payload.today}
                liveDays={payload.cycle.days}
                onModeChange={setCalendarMode}
                onOpenDay={(date, record) => {
                  setSelectedExtra(record);
                  setSelectedDate(date);
                }}
                language={language}
              />
            </div>

            <div
              role="tabpanel"
              id="panel-traces"
              aria-labelledby="tab-traces"
              hidden={activeTab !== 'traces'}
            >
              <TracesView
                cycle={payload.cycle}
                today={payload.today}
                allTags={overviewStats.allTags}
                onOpenDay={(date) => setSelectedDate(date)}
                language={language}
              />
            </div>

            <div
              role="tabpanel"
              id="panel-recap"
              aria-labelledby="tab-recap"
              hidden={activeTab !== 'recap'}
            >
              <RecapView
                config={payload.config}
                cycle={payload.cycle}
                today={payload.today}
                daysRemaining={cycleBounds.daysRemaining}
                theme={theme}
                language={language}
                onRecapUpdated={handleRecapUpdated}
              />
            </div>

            <div
              role="tabpanel"
              id="panel-settings"
              aria-labelledby="tab-settings"
              hidden={activeTab !== 'settings'}
            >
              <SettingsView
                config={payload.config}
                today={payload.today}
                dataDir={payload.dataDir}
                theme={theme}
                language={language}
                onSelectTheme={setTheme}
                onSelectLanguage={async (nextLang) => {
                  setLanguage(nextLang);
                  await handleSaveConfig({
                    ...payload.config,
                    language: nextLang,
                  });
                }}
                onSaveConfig={handleSaveConfig}
              />
            </div>
          </section>
        </main>
      </div>

      {showBottomDock && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex justify-center px-3">
          <div className="pointer-events-auto w-full max-w-[700px]">
            <ChatStream
              items={chatItems}
              collapsed={chatCollapsed}
              panelVisible={panelVisible}
              maxListHeight={streamMaxHeight}
              onToggleCollapsed={() => setChatCollapsed((prev) => !prev)}
              onClearStream={() => {
                setChatItems([]);
                setFlow({ kind: 'idle' });
              }}
              onPickTemplateChoice={handlePickTemplateChoice}
              onSkipWorkPrompt={handleSkipTextPrompt}
              onConfirmOverwrite={handleConfirmOverwrite}
              onCancelFlow={handleCancelFlow}
              onOpenSettings={() => {
                setActiveTab('settings');
                setPanelVisible(true);
              }}
              language={language}
            />

            <div ref={inputWrapRef}>
              <FloatingInputBar
                today={payload.today}
                auditing={auditing}
                chatMode={chatMode}
                chatting={chatting}
                awaitingChoice={awaitingChoice}
                awaitingTextAnswer={awaitingTextAnswer}
                textAnswerOptional={textAnswerOptional}
                textStepKey={textStepKey}
                onTemplateShortcut={handlePickTemplateChoice}
                onSubmitTextAnswer={handleSubmitTextAnswer}
                onAddTrace={handleAddTrace}
                onEnterChatMode={handleEnterChatMode}
                onExitChatMode={handleExitChatMode}
                onSendChat={handleSendChat}
                onStartTemplate={handleStartTemplate}
                onRunDirectAudit={handleRunDirectAudit}
                language={language}
                launchLocked={isLaunchLocked}
                launchCountdown={launchCountdown}
              />
            </div>
          </div>
        </div>
      )}

      {selectedDate && (
        <DayDetailDrawer
          date={selectedDate}
          isToday={selectedDate === payload.today}
          record={
            payload.cycle.days[selectedDate] ??
            (selectedDate === payload.today ? undefined : selectedExtra)
          }
          onClose={() => {
            setSelectedDate(null);
            setSelectedExtra(undefined);
          }}
          onUpdateTrace={handleUpdateTrace}
          onDeleteTrace={handleDeleteTrace}
          onSetManualLevel={handleSetManualLevel}
          language={language}
          launchLocked={isLaunchLocked}
        />
      )}

      {!isLaunchLocked && !payload.config.birthdayUnlockSeen && (
        <BirthdayUnlockModal
          language={language}
          onAcknowledge={async () => {
            await handleSaveConfig({
              ...payload.config,
              birthdayUnlockSeen: true,
            });
          }}
        />
      )}
    </div>
    </GlassRegistryContext.Provider>
  );
}
