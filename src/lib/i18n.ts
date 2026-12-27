import type { AppLanguage, AuditLabel, HeatmapLevel } from '../types/schema';

export const LANGUAGE_STORAGE_KEY = 'just-trace-language';

export function normalizeLanguage(raw?: string | null): AppLanguage {
  return raw === 'id' ? 'id' : 'en';
}

export function readStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'en';
  }
}

export function applyLanguage(lang: AppLanguage): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }
}

export function formatGreeting(handle: string, lang: AppLanguage, now = new Date()): string {
  const hour = now.getHours();
  const name = handle.trim() || (lang === 'id' ? 'kamu' : 'there');
  if (lang === 'id') {
    if (hour < 11) return `Selamat pagi, ${name}`;
    if (hour < 15) return `Selamat siang, ${name}`;
    if (hour < 18) return `Selamat sore, ${name}`;
    return `Selamat malam, ${name}`;
  }
  if (hour < 12) return `Good morning, ${name}`;
  if (hour < 18) return `Good afternoon, ${name}`;
  return `Good evening, ${name}`;
}

export function formatLevelLabel(level: HeatmapLevel, lang: AppLanguage): string {
  if (lang === 'id') {
    if (level === 0) return 'Kosong';
    if (level === 1) return 'Rendah';
    if (level === 2) return 'Sedang';
    return 'Optimal';
  }
  if (level === 0) return 'Empty';
  if (level === 1) return 'Low';
  if (level === 2) return 'Medium';
  return 'Optimal';
}

export function formatAuditLabel(label: AuditLabel, lang: AppLanguage): string {
  if (lang === 'id') {
    if (label === 'Low') return 'Rendah';
    if (label === 'Medium') return 'Sedang';
    return 'Optimal';
  }
  return label;
}

export interface UiCopy {
  tabs: {
    overview: string;
    calendar: string;
    traces: string;
    recap: string;
    settings: string;
  };
  topBar: {
    dayOfCycle: (dayIndex: number, cycleLabel: string) => string;
    switchToDark: string;
    switchToLight: string;
    hidePanel: string;
    showPanel: string;
  };
  overview: {
    allTags: string;
    fullYear: string;
    last30d: string;
    last7d: string;
    activeDays: string;
    currentStreak: string;
    totalTraces: string;
    highlights: string;
    consistency: string;
    topTag: string;
    none: string;
    bestPrefix: (days: number) => string;
    footer: (daysRemaining: number, cycleLabel: string) => string;
    levelDistribution: string;
    activeDaysCount: (n: number) => string;
    levelShort: readonly [string, string, string];
    noActivityYet: string;
    weekdayRhythm: string;
    peakDay: (dayShort: string) => string;
    avgIntensity: string;
    weekdayAvgReadout: (dayShort: string, avg: number) => string;
    dayLetters: readonly string[];
    sparkToday: (count: number) => string;
    sparkDate: (dateShort: string, count: number) => string;
  };
  heatmap: {
    today: string;
    future: string;
    readOnly: string;
    selectHint: string;
    traceCount: (n: number) => string;
    empty: string;
    optimal: string;
  };
  calendar: {
    month: string;
    year: string;
    today: string;
    sun: string;
    mon: string;
    weekdaysSun: readonly string[];
    weekdaysMon: readonly string[];
    monthsLong: readonly string[];
    monthsShort: readonly string[];
    legendEmpty: string;
    legendOptimal: string;
    legendToday: string;
    legendHighlight: string;
    loadingYear: string;
    openToday: string;
    readOnlyDay: string;
  };
  traces: {
    searchPlaceholder: string;
    allTags: string;
    pinnedOnly: string;
    noTracesYet: string;
    noMatchingTraces: string;
    todayEditable: string;
    readOnly: string;
    dailyAudit: string;
    offline: string;
    noTraceLogged: string;
    openDay: string;
  };
  recap: {
    title: (cycleLabel: string) => string;
    to: string;
    unlocksOn: (dateText: string) => string;
    daysRemaining: (n: number) => string;
    lockedDesc: string;
    slides: readonly [string, string, string, string, string];
    theNumbers: string;
    numbersSub: (cycleLabel: string) => string;
    bestStreak: string;
    fullYearHeatmap: string;
    exportDesc: string;
    exportPng: string;
    exporting: string;
    didYouGrow: string;
    generating: string;
    refreshSummary: string;
    generateComparison: string;
    growthPlaceholder: string;
    sourceAi: string;
    sourceLocal: string;
    coreMemories: string;
    memoriesSub: (cycleLabel: string) => string;
    noHighlights: string;
    personaLabel: (cycleLabel: string) => string;
    closingPlaceholder: string;
    exportHeatmapPng: string;
  };
  settings: {
    profileTitle: string;
    profileDesc: string;
    nameLabel: string;
    namePlaceholder: string;
    cycleStartLabel: string;
    saveProfile: string;
    saving: string;
    profileSaved: string;
    goalProfileTitle: string;
    goalProfileDesc: string;
    goalsLabel: string;
    goalPlaceholder: (num: number) => string;
    recoveryLabel: string;
    recoveryPlaceholder: string;
    distractionLabel: string;
    distractionPlaceholder: string;
    saveGoalProfile: string;
    goalProfileSaved: string;
    goalProfileCleared: string;
    appearanceTitle: string;
    appearanceDesc: string;
    themeLabel: string;
    dark: string;
    light: string;
    languageLabel: string;
    english: string;
    indonesian: string;
    questionsTitle: string;
    questionsDesc: string;
    addQuestion: string;
    resetDefault: string;
    saveQuestions: string;
    questionsSaved: string;
    resetDone: string;
    choiceBadge: string;
    textBadge: string;
    edit: string;
    done: string;
    deleteLabel: string;
    promptLabel: string;
    typeLabel: string;
    choiceType: string;
    textType: string;
    optionsLabel: string;
    allowSkip: string;
    aiTitle: string;
    aiDesc: string;
    providerLabel: string;
    ollamaOption: string;
    ollamaLocalNote: string;
    ollamaSaved: string;
    modelLabel: string;
    apiKeyLabel: string;
    apiKeyPlaceholder: string;
    showKey: string;
    hideKey: string;
    clearKey: string;
    enterKeyBeforeTest: string;
    saveAi: string;
    testConnection: string;
    testing: string;
    aiSaved: string;
    aiKeyCleared: string;
    storageTitle: string;
    storageDesc: string;
    openDataFolder: string;
  };
  inputBar: {
    placeholderTrace: string;
    placeholderChat: string;
    placeholderTextAnswer: (optional: boolean) => string;
    placeholderChoice: string;
    chatModeLabel: string;
    chatModeHint: string;
    exitChatAria: string;
    openActionsAria: string;
    uploadImage: string;
    chatWithAi: string;
    dailyTemplate: string;
    runAiAudit: string;
    pinHighlightAria: string;
    sendAria: string;
    slashCommands: {
      chat: { label: string; description: string };
      template: { label: string; description: string };
      audit: { label: string; description: string };
      pin: { label: string; description: string };
    };
  };
  chatStream: {
    showStream: (count: number) => string;
    todayStream: (count: number) => string;
    clearView: string;
    youChat: string;
    aiChat: string;
    saved: string;
    pinned: string;
    dailyAudit: string;
    offline: string;
    openSettings: string;
    overwriteAudit: string;
    cancel: string;
    skip: string;
    thinking: string;
    runningAudit: string;
    savingOfflineCheckin: string;
    savingChatMessage: string;
    chatSavedOffline: string;
    auditRequiresEntry: string;
    confirmAuditOverwrite: (label: string, level: number) => string;
    confirmTemplateOverwrite: (label: string, level: number) => string;
    templateTextHintOptional: string;
    templateTextHintRequired: string;
    aiRequestFailed: (warning: string) => string;
    savedOfflineFallbackNote: string;
    unableToRunAudit: string;
    unableToSendChat: string;
  };
  drawer: {
    todayBadge: string;
    readOnlyBadge: string;
    lockedNotice: string;
    emptyDay: string;
    dailyAudit: string;
    tracesHeading: string;
    chatHeading: string;
    manualLevelLabel: string;
    auto: string;
    closeAria: string;
  };
  onboarding: {
    welcome: string;
    subtitle: string;
    nameLabel: string;
    namePlaceholder: string;
    startButton: string;
    saving: string;
    localNote: string;
  };
  app: {
    loading: string;
    loadErrorTitle: string;
    retry: string;
    skipToMain: string;
    midnightNotice: (dateText: string) => string;
    dismiss: string;
  };
  launchLock: {
    countdown: (days: number, hours: number, minutes: number) => string;
    settingsOpenHint: string;
    lockedPlaceholder: string;
    lockedActionNotice: string;
    birthdayTitle: string;
    birthdaySubtitle: string;
    birthdayCta: string;
    opening: string;
  };
  errors: {
    onlyPngJpegWebp: string;
    imageTooLarge: string;
    saveImageFailed: string;
    enterAnswer: string;
    writeMessage: string;
    sendChatFailed: string;
    writeNoteOrImage: string;
    saveTraceFailed: string;
    updateTraceFailed: string;
    updateHighlightFailed: string;
    deleteTraceFailed: string;
    enterHandle: string;
    handleTooLong: string;
    saveSetupFailed: string;
    saveStateFailed: string;
    exportPngFailed: string;
    generateRecapFailed: string;
    keepOneQuestion: string;
    questionNeedsPrompt: (num: number) => string;
    fillAllOptionLabels: (num: number) => string;
    saveQuestionsFailed: string;
    questionsSavedCount: (count: number) => string;
    handleEmpty: string;
    profileSavedLocal: string;
    saveProfileFailed: string;
    saveGoalProfileFailed: string;
    saveAiFailed: string;
    testConnectionFailed: string;
    openFolderFailed: string;
  };
}

const EN_COPY: UiCopy = {
  tabs: {
    overview: 'Overview',
    calendar: 'Calendar',
    traces: 'Traces',
    recap: 'Recap',
    settings: 'Settings',
  },
  topBar: {
    dayOfCycle: (dayIndex, cycleLabel) => `Day ${dayIndex} of ${cycleLabel}`,
    switchToDark: 'Switch to dark mode',
    switchToLight: 'Switch to light mode',
    hidePanel: 'Hide Panel',
    showPanel: 'Show Panel',
  },
  overview: {
    allTags: 'All Tags',
    fullYear: 'Full Year',
    last30d: '30d',
    last7d: '7d',
    activeDays: 'Active Days',
    currentStreak: 'Current Streak',
    totalTraces: 'Total Traces',
    highlights: 'Highlights',
    consistency: 'Consistency',
    topTag: 'Top Tag',
    none: 'None',
    bestPrefix: (days) => `Best ${days}d`,
    footer: (daysRemaining, cycleLabel) => {
      const countdown =
        daysRemaining === 0
          ? `Final day of ${cycleLabel}`
          : daysRemaining === 1
            ? `1 day left in ${cycleLabel}`
            : `${daysRemaining} days left in ${cycleLabel}`;
      return `${countdown} · Local-only storage · Auto-locks at midnight`;
    },
    levelDistribution: 'Level Distribution',
    activeDaysCount: (n) => (n === 1 ? '1 active day' : `${n} active days`),
    levelShort: ['Low', 'Med', 'Opt'],
    noActivityYet: 'No active days yet',
    weekdayRhythm: 'Weekday Rhythm',
    peakDay: (dayShort) => `Peak: ${dayShort}`,
    avgIntensity: 'Avg intensity',
    weekdayAvgReadout: (dayShort, avg) => `${dayShort} · avg ${avg.toFixed(1)}/3`,
    dayLetters: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    sparkToday: (count) => `Today · ${count === 1 ? '1 trace' : `${count} traces`}`,
    sparkDate: (dateShort, count) =>
      `${dateShort} · ${count === 1 ? '1 trace' : `${count} traces`}`,
  },
  heatmap: {
    today: 'Today',
    future: 'Future',
    readOnly: 'Read-only',
    selectHint: 'Select any past day or today to inspect details.',
    traceCount: (n) => (n === 1 ? '1 trace' : `${n} traces`),
    empty: 'Empty',
    optimal: 'Optimal',
  },
  calendar: {
    month: 'Month',
    year: 'Year',
    today: 'Today',
    sun: 'Sun',
    mon: 'Mon',
    weekdaysSun: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    weekdaysMon: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    monthsLong: [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ],
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    legendEmpty: 'Empty',
    legendOptimal: 'Optimal',
    legendToday: 'Today',
    legendHighlight: 'Highlight',
    loadingYear: 'Loading year...',
    openToday: 'Today (editable)',
    readOnlyDay: 'Read-only',
  },
  traces: {
    searchPlaceholder: 'Search traces and summaries...',
    allTags: 'All Tags',
    pinnedOnly: 'Highlights',
    noTracesYet: 'No traces logged in this cycle yet. Start by typing in the bar below.',
    noMatchingTraces: 'No traces match your current filter.',
    todayEditable: 'Today',
    readOnly: 'Read-only',
    dailyAudit: 'Daily Audit',
    offline: 'Offline',
    noTraceLogged: 'No trace left on this day.',
    openDay: 'Inspect',
  },
  recap: {
    title: (cycleLabel) => `${cycleLabel} Recap`,
    to: 'to',
    unlocksOn: (dateText) => `Annual Recap unlocks ${dateText}`,
    daysRemaining: (n) =>
      n === 1 ? '1 day remaining in this cycle.' : `${n} days remaining in this cycle.`,
    lockedDesc: 'Your 5-slide annual review opens automatically on the final day of the cycle.',
    slides: ['Numbers', 'Heatmap', 'Growth', 'Memories', 'Persona'],
    theNumbers: 'The Numbers',
    numbersSub: (cycleLabel) => `Calculated locally from your ${cycleLabel} entries.`,
    bestStreak: 'Best Streak',
    fullYearHeatmap: 'Full-Year Heatmap',
    exportDesc: 'Export renders at 2x resolution (2560x1360) with title, stats, and full grid.',
    exportPng: 'Export PNG (2x)',
    exporting: 'Exporting...',
    didYouGrow: 'Did You Grow?',
    generating: 'Generating...',
    refreshSummary: 'Refresh summary',
    generateComparison: 'Generate AI comparison',
    growthPlaceholder:
      'Generate a comparison of early-cycle and late-cycle summaries. Runs offline if no API key is configured.',
    sourceAi: 'Source: AI audit',
    sourceLocal: 'Source: Local summary',
    coreMemories: 'Core Memories',
    memoriesSub: (cycleLabel) => `Pinned Highlight traces across ${cycleLabel}.`,
    noHighlights: 'No traces were pinned as Highlights during this cycle.',
    personaLabel: (cycleLabel) => `${cycleLabel} Persona`,
    closingPlaceholder:
      'Generate the recap on Slide 3 to produce a closing note from your cycle records.',
    exportHeatmapPng: 'Export heatmap PNG (2x)',
  },
  settings: {
    profileTitle: 'Profile & Cycle',
    profileDesc: 'Stored locally in config.json. No account or cloud sync.',
    nameLabel: 'Name / Handle',
    namePlaceholder: 'Your name or handle',
    cycleStartLabel: 'Cycle Start Date',
    saveProfile: 'Save profile',
    saving: 'Saving...',
    profileSaved: 'Profile saved.',
    goalProfileTitle: 'Goal Profile',
    goalProfileDesc:
      'Optional context shared with AI chat and daily audit. Leave blank to use the standard scoring rubric.',
    goalsLabel: 'Main goals (up to 3)',
    goalPlaceholder: (num) => `Goal ${num} (optional)`,
    recoveryLabel: 'Intentional recovery / rest',
    recoveryPlaceholder: 'e.g. full rest day, light walks, catching up on sleep',
    distractionLabel: 'Main distractions',
    distractionPlaceholder: 'e.g. doomscrolling, endless YouTube, gaming all afternoon',
    saveGoalProfile: 'Save goal profile',
    goalProfileSaved: 'Goal profile saved locally.',
    goalProfileCleared: 'Goal profile cleared. Standard audit rubric active.',
    appearanceTitle: 'Appearance & Language',
    appearanceDesc: 'Monochrome theme and interface language. Custom questions stay untouched.',
    themeLabel: 'Theme',
    dark: 'Dark',
    light: 'Light',
    languageLabel: 'Language',
    english: 'English',
    indonesian: 'Bahasa Indonesia',
    questionsTitle: 'Daily Check-in Questions',
    questionsDesc: 'Customize the questions asked when you run /template.',
    addQuestion: 'Add question',
    resetDefault: 'Reset to default',
    saveQuestions: 'Save questions',
    questionsSaved: 'Questions saved.',
    resetDone: 'Restored default questions. Click Save questions to persist.',
    choiceBadge: 'Choice',
    textBadge: 'Text',
    edit: 'Edit',
    done: 'Done',
    deleteLabel: 'Delete',
    promptLabel: 'Prompt',
    typeLabel: 'Type',
    choiceType: 'Choice (A/B/C)',
    textType: 'Free Text',
    optionsLabel: 'Options (A/B/C)',
    allowSkip: 'Optional (allow Skip)',
    aiTitle: 'AI Daily Audit (BYOK / Local)',
    aiDesc: 'Optional API key stored locally, or use Ollama on your device without a key. Works 100% offline.',
    providerLabel: 'Provider',
    ollamaOption: 'Ollama (Local)',
    ollamaLocalNote: 'Runs locally via http://localhost:11434/api/chat. No API key required. Make sure Ollama is running and the model is pulled (e.g. ollama pull qwen3.5:4b).',
    ollamaSaved: 'Ollama settings saved locally. No API key required.',
    modelLabel: 'Model ID',
    apiKeyLabel: 'API key (leave blank for offline mode)',
    apiKeyPlaceholder: 'Paste your provider API key',
    showKey: 'Show',
    hideKey: 'Hide',
    clearKey: 'Clear key',
    enterKeyBeforeTest: 'Enter an API key before testing.',
    saveAi: 'Save AI settings',
    testConnection: 'Test connection',
    testing: 'Testing...',
    aiSaved: 'AI settings saved locally in config.json.',
    aiKeyCleared: 'API key cleared. Daily Audit will run offline.',
    storageTitle: 'Local Storage',
    storageDesc: 'All JSON logs and pasted images stay on this device.',
    openDataFolder: 'Open local data folder',
  },
  inputBar: {
    placeholderTrace: 'Leave a trace today... or type /',
    placeholderChat: 'Chat with AI... (type /exit to leave)',
    placeholderTextAnswer: (optional) =>
      optional ? 'Type your answer and press Enter (or click Skip)...' : 'Type your answer and press Enter...',
    placeholderChoice: 'Press A, B, or C (or click an option above)...',
    chatModeLabel: 'Chat mode',
    chatModeHint: 'Type /exit or press × to return to traces',
    exitChatAria: 'Exit chat mode',
    openActionsAria: 'Open trace actions',
    uploadImage: 'Upload image',
    chatWithAi: 'Chat with AI',
    dailyTemplate: 'Daily Template (/template)',
    runAiAudit: 'Run AI Audit (/audit)',
    pinHighlightAria: 'Toggle Highlight pin',
    sendAria: 'Save trace',
    slashCommands: {
      chat: {
        label: 'Chat with AI',
        description: 'Talk casually with AI; saved automatically for today',
      },
      template: {
        label: 'Daily Template',
        description: 'Run your customizable daily check-in',
      },
      audit: {
        label: 'Run AI Audit',
        description: 'Score today from your traces, chat, and template',
      },
      pin: {
        label: 'Toggle Highlight',
        description: 'Pin or unpin the current trace',
      },
    },
  },
  chatStream: {
    showStream: (count) => `Show today's stream (${count})`,
    todayStream: (count) => `Today's stream (${count})`,
    clearView: 'Clear view',
    youChat: 'You · /chat',
    aiChat: 'AI · /chat',
    saved: 'Saved',
    pinned: 'Pinned',
    dailyAudit: 'Daily Audit',
    offline: 'Offline',
    openSettings: 'Open Settings',
    overwriteAudit: "Overwrite today's audit",
    cancel: 'Cancel',
    skip: 'Skip',
    thinking: 'Thinking...',
    runningAudit: "Running Daily Audit on today's entries...",
    savingOfflineCheckin: 'Saving offline check-in for today...',
    savingChatMessage: 'Saving your message to today...',
    chatSavedOffline: 'Message saved locally without an AI reply.',
    auditRequiresEntry:
      'Write at least one trace, send a /chat note, or run /template first so there is something to audit today.',
    confirmAuditOverwrite: (label, level) =>
      `Today already has an audit (${label}, ${level}/3). Re-run /audit and overwrite it from today's entries?`,
    confirmTemplateOverwrite: (label, level) =>
      `Today already has an audit (${label}, ${level}/3). Start a fresh /template check-in and overwrite it?`,
    templateTextHintOptional: 'Type below and press Enter, or click Skip.',
    templateTextHintRequired: 'Type your answer below and press Enter.',
    aiRequestFailed: (warning) => `AI request failed: ${warning}`,
    savedOfflineFallbackNote: 'Saved offline so your answers were not lost.',
    unableToRunAudit: 'Unable to run Daily Audit.',
    unableToSendChat: 'Unable to send chat message.',
  },
  drawer: {
    todayBadge: 'Today · Editable',
    readOnlyBadge: 'Locked · Read-only',
    lockedNotice: 'Past dates are locked to prevent backfilling.',
    emptyDay: 'No trace left on this day.',
    dailyAudit: 'Daily Audit',
    tracesHeading: 'Traces',
    chatHeading: 'Chat notes',
    manualLevelLabel: 'Manual level override',
    auto: 'Auto',
    closeAria: 'Close day details',
  },
  onboarding: {
    welcome: 'Welcome to Just Trace',
    subtitle: 'Local-first daily life audit. One trace at a time.',
    nameLabel: 'Name / Handle',
    namePlaceholder: 'e.g. efterigo',
    startButton: 'Start tracking',
    saving: 'Setting up...',
    localNote: 'Stored locally on your device. No account required.',
  },
  app: {
    loading: 'Loading your local cycle...',
    loadErrorTitle: 'Unable to load local data',
    retry: 'Retry',
    skipToMain: 'Skip to main content',
    midnightNotice: (dateText) =>
      `Day locked at midnight. Active composer shifted to ${dateText}.`,
    dismiss: 'Dismiss',
  },
  launchLock: {
    countdown: (days, hours, minutes) =>
      days > 0
        ? `Opens Dec 26, 2026 · ${days}d ${hours}h left`
        : `Opens Dec 26, 2026 · ${hours}h ${minutes}m left`,
    settingsOpenHint: 'Settings open',
    lockedPlaceholder: 'Opens Dec 26, 2026 at 00:00 · Configure Settings anytime',
    lockedActionNotice: 'Locked until Dec 26, 2026 at 00:00.',
    birthdayTitle: 'Happy birthday efter, your app is officially unlocked.',
    birthdaySubtitle: 'Your new cycle is open. Leave your first trace whenever you are ready.',
    birthdayCta: 'Start Tracing',
    opening: 'Opening...',
  },
  errors: {
    onlyPngJpegWebp: 'Only PNG, JPEG, and WebP images are supported.',
    imageTooLarge: 'Image exceeds the 10 MB limit.',
    saveImageFailed: 'Failed to save pasted image.',
    enterAnswer: 'Enter an answer for this question before continuing.',
    writeMessage: 'Write a message before sending.',
    sendChatFailed: 'Failed to send chat message.',
    writeNoteOrImage: 'Write a note or paste an image before saving.',
    saveTraceFailed: 'Failed to save trace.',
    updateTraceFailed: 'Failed to update trace.',
    updateHighlightFailed: 'Failed to update highlight.',
    deleteTraceFailed: 'Failed to delete trace.',
    enterHandle: 'Enter a name or handle to personalize your log.',
    handleTooLong: 'Handle must be 40 characters or fewer.',
    saveSetupFailed: 'Failed to save setup.',
    saveStateFailed: 'Unable to save state.',
    exportPngFailed: 'Failed to export PNG.',
    generateRecapFailed: 'Failed to generate recap.',
    keepOneQuestion: 'Keep at least 1 check-in question.',
    questionNeedsPrompt: (num) => `Question ${num} needs a prompt.`,
    fillAllOptionLabels: (num) => `Fill in all option labels for question ${num}.`,
    saveQuestionsFailed: 'Failed to save check-in questions.',
    questionsSavedCount: (count) =>
      `Saved ${count} daily check-in ${count === 1 ? 'question' : 'questions'} to config.json.`,
    handleEmpty: 'Handle cannot be empty.',
    profileSavedLocal: 'Profile and tracking cycle saved locally.',
    saveProfileFailed: 'Failed to save profile.',
    saveGoalProfileFailed: 'Failed to save goal profile.',
    saveAiFailed: 'Failed to save AI settings.',
    testConnectionFailed: 'Connection test failed.',
    openFolderFailed: 'Unable to open local data folder.',
  },
};

const ID_COPY: UiCopy = {
  tabs: {
    overview: 'Ringkasan',
    calendar: 'Kalender',
    traces: 'Jejak',
    recap: 'Rekap',
    settings: 'Pengaturan',
  },
  topBar: {
    dayOfCycle: (dayIndex, cycleLabel) => `Hari ${dayIndex} dari ${cycleLabel}`,
    switchToDark: 'Ubah ke mode gelap',
    switchToLight: 'Ubah ke mode terang',
    hidePanel: 'Sembunyikan Panel',
    showPanel: 'Tampilkan Panel',
  },
  overview: {
    allTags: 'Semua Tag',
    fullYear: 'Setahun',
    last30d: '30h',
    last7d: '7h',
    activeDays: 'Hari Aktif',
    currentStreak: 'Runtunan Saat Ini',
    totalTraces: 'Total Jejak',
    highlights: 'Sorotan',
    consistency: 'Konsistensi',
    topTag: 'Tag Teratas',
    none: 'Belum ada',
    bestPrefix: (days) => `Terbaik ${days}h`,
    footer: (daysRemaining, cycleLabel) => {
      const countdown =
        daysRemaining === 0
          ? `Hari terakhir di ${cycleLabel}`
          : `${daysRemaining} hari tersisa di ${cycleLabel}`;
      return `${countdown} · Penyimpanan lokal · Terkunci otomatis tengah malam`;
    },
    levelDistribution: 'Distribusi Level',
    activeDaysCount: (n) => `${n} hari aktif`,
    levelShort: ['Rendah', 'Sedang', 'Optimal'],
    noActivityYet: 'Belum ada hari aktif',
    weekdayRhythm: 'Ritme Harian',
    peakDay: (dayShort) => `Puncak: ${dayShort}`,
    avgIntensity: 'Rata-rata level',
    weekdayAvgReadout: (dayShort, avg) => `${dayShort} · rata ${avg.toFixed(1)}/3`,
    dayLetters: ['M', 'S', 'S', 'R', 'K', 'J', 'S'],
    sparkToday: (count) => `Hari ini · ${count} jejak`,
    sparkDate: (dateShort, count) => `${dateShort} · ${count} jejak`,
  },
  heatmap: {
    today: 'Hari ini',
    future: 'Mendatang',
    readOnly: 'Hanya baca',
    selectHint: 'Pilih tanggal lalu atau hari ini untuk melihat detail.',
    traceCount: (n) => `${n} jejak`,
    empty: 'Kosong',
    optimal: 'Optimal',
  },
  calendar: {
    month: 'Bulan',
    year: 'Tahun',
    today: 'Hari ini',
    sun: 'Min',
    mon: 'Sen',
    weekdaysSun: ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'],
    weekdaysMon: ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'],
    monthsLong: [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ],
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
    legendEmpty: 'Kosong',
    legendOptimal: 'Optimal',
    legendToday: 'Hari ini',
    legendHighlight: 'Sorotan',
    loadingYear: 'Memuat tahun...',
    openToday: 'Hari ini (bisa diedit)',
    readOnlyDay: 'Hanya baca',
  },
  traces: {
    searchPlaceholder: 'Cari jejak dan ringkasan...',
    allTags: 'Semua Tag',
    pinnedOnly: 'Sorotan',
    noTracesYet: 'Belum ada jejak di siklus ini. Mulai dengan menulis di bilah bawah.',
    noMatchingTraces: 'Tidak ada jejak yang cocok dengan filter saat ini.',
    todayEditable: 'Hari ini',
    readOnly: 'Hanya baca',
    dailyAudit: 'Audit Harian',
    offline: 'Offline',
    noTraceLogged: 'Tidak ada jejak pada hari ini.',
    openDay: 'Lihat',
  },
  recap: {
    title: (cycleLabel) => `Rekap ${cycleLabel}`,
    to: 'hingga',
    unlocksOn: (dateText) => `Rekap Tahunan terbuka ${dateText}`,
    daysRemaining: (n) => `${n} hari tersisa dalam siklus ini.`,
    lockedDesc: 'Ulasan tahunan 5-slide terbuka otomatis pada hari terakhir siklus.',
    slides: ['Angka', 'Peta', 'Tumbuh', 'Memori', 'Persona'],
    theNumbers: 'Ringkasan Angka',
    numbersSub: (cycleLabel) => `Dihitung secara lokal dari catatan ${cycleLabel} kamu.`,
    bestStreak: 'Runtunan Terbaik',
    fullYearHeatmap: 'Heatmap Setahun Penuh',
    exportDesc: 'Ekspor dirender 2x resolusi (2560x1360) berisi judul, statistik, dan grid penuh.',
    exportPng: 'Ekspor PNG (2x)',
    exporting: 'Mengekspor...',
    didYouGrow: 'Apakah Kamu Bertumbuh?',
    generating: 'Membuat...',
    refreshSummary: 'Perbarui ringkasan',
    generateComparison: 'Buat perbandingan AI',
    growthPlaceholder:
      'Buat perbandingan ringkasan awal dan akhir siklus. Berjalan offline jika API key belum diisi.',
    sourceAi: 'Sumber: Audit AI',
    sourceLocal: 'Sumber: Ringkasan lokal',
    coreMemories: 'Memori Inti',
    memoriesSub: (cycleLabel) => `Jejak Sorotan yang disematkan sepanjang ${cycleLabel}.`,
    noHighlights: 'Belum ada jejak yang disematkan sebagai Sorotan di siklus ini.',
    personaLabel: (cycleLabel) => `Persona ${cycleLabel}`,
    closingPlaceholder:
      'Buat rekap di Slide 3 untuk menghasilkan catatan penutup dari catatan siklusmu.',
    exportHeatmapPng: 'Ekspor PNG heatmap (2x)',
  },
  settings: {
    profileTitle: 'Profil & Siklus',
    profileDesc: 'Disimpan lokal di config.json. Tanpa akun atau sinkronisasi cloud.',
    nameLabel: 'Nama / Panggilan',
    namePlaceholder: 'Nama atau panggilanmu',
    cycleStartLabel: 'Tanggal Mulai Siklus',
    saveProfile: 'Simpan profil',
    saving: 'Menyimpan...',
    profileSaved: 'Profil tersimpan.',
    goalProfileTitle: 'Profil Tujuan',
    goalProfileDesc:
      'Konteks opsional untuk chat dan audit harian AI. Kosongkan untuk memakai rubrik penilaian standar.',
    goalsLabel: 'Target utama (maks. 3)',
    goalPlaceholder: (num) => `Target ${num} (opsional)`,
    recoveryLabel: 'Pemulihan / istirahat yang disengaja',
    recoveryPlaceholder: 'mis. hari istirahat total, jalan santai, tidur cukup tanpa kerja',
    distractionLabel: 'Distraksi utama',
    distractionPlaceholder: 'mis. doomscrolling, YouTube tanpa henti, main game seharian',
    saveGoalProfile: 'Simpan profil tujuan',
    goalProfileSaved: 'Profil tujuan tersimpan lokal.',
    goalProfileCleared: 'Profil tujuan dikosongkan. Rubrik audit standar aktif.',
    appearanceTitle: 'Tampilan & Bahasa',
    appearanceDesc: 'Tema monokrom dan bahasa antarmuka. Pertanyaan kustom tetap aman.',
    themeLabel: 'Tema',
    dark: 'Gelap',
    light: 'Terang',
    languageLabel: 'Bahasa',
    english: 'English',
    indonesian: 'Bahasa Indonesia',
    questionsTitle: 'Pertanyaan Check-in Harian',
    questionsDesc: 'Atur pertanyaan yang muncul saat kamu menjalankan /template.',
    addQuestion: 'Tambah pertanyaan',
    resetDefault: 'Kembalikan bawaan',
    saveQuestions: 'Simpan pertanyaan',
    questionsSaved: 'Pertanyaan tersimpan.',
    resetDone: 'Pertanyaan bawaan dipulihkan. Klik Simpan pertanyaan untuk menerapkan.',
    choiceBadge: 'Pilihan',
    textBadge: 'Teks',
    edit: 'Ubah',
    done: 'Selesai',
    deleteLabel: 'Hapus',
    promptLabel: 'Pertanyaan',
    typeLabel: 'Tipe',
    choiceType: 'Pilihan (A/B/C)',
    textType: 'Teks Bebas',
    optionsLabel: 'Opsi (A/B/C)',
    allowSkip: 'Opsional (boleh Lewati)',
    aiTitle: 'Audit Harian AI (BYOK / Lokal)',
    aiDesc: 'API key opsional disimpan lokal, atau gunakan Ollama di perangkatmu tanpa key. Tetap berjalan 100% offline.',
    providerLabel: 'Penyedia',
    ollamaOption: 'Ollama (Lokal)',
    ollamaLocalNote: 'Berjalan lokal lewat http://localhost:11434/api/chat. Tidak perlu API key. Pastikan Ollama aktif dan model sudah diunduh (mis. ollama pull qwen3.5:4b).',
    ollamaSaved: 'Pengaturan Ollama tersimpan lokal. Tidak perlu API key.',
    modelLabel: 'ID Model',
    apiKeyLabel: 'API key (kosongkan untuk mode offline)',
    apiKeyPlaceholder: 'Tempel API key penyedia kamu',
    showKey: 'Lihat',
    hideKey: 'Sembunyi',
    clearKey: 'Hapus key',
    enterKeyBeforeTest: 'Masukkan API key sebelum menguji koneksi.',
    saveAi: 'Simpan pengaturan AI',
    testConnection: 'Uji koneksi',
    testing: 'Menguji...',
    aiSaved: 'Pengaturan AI tersimpan lokal di config.json.',
    aiKeyCleared: 'API key dihapus. Audit Harian akan berjalan offline.',
    storageTitle: 'Penyimpanan Lokal',
    storageDesc: 'Semua log JSON dan gambar tetap tersimpan di perangkat ini.',
    openDataFolder: 'Buka folder data lokal',
  },
  inputBar: {
    placeholderTrace: 'Tulis jejak hari ini... atau ketik /',
    placeholderChat: 'Ngobrol dengan AI... (ketik /exit untuk keluar)',
    placeholderTextAnswer: (optional) =>
      optional ? 'Tulis jawabanmu lalu tekan Enter (atau klik Lewati)...' : 'Tulis jawabanmu lalu tekan Enter...',
    placeholderChoice: 'Tekan A, B, atau C (atau klik opsi di atas)...',
    chatModeLabel: 'Mode obrolan',
    chatModeHint: 'Ketik /exit atau tekan × untuk kembali ke jejak',
    exitChatAria: 'Keluar dari mode obrolan',
    openActionsAria: 'Buka aksi jejak',
    uploadImage: 'Unggah gambar',
    chatWithAi: 'Ngobrol dengan AI',
    dailyTemplate: 'Template Harian (/template)',
    runAiAudit: 'Jalankan Audit AI (/audit)',
    pinHighlightAria: 'Sematkan sebagai Sorotan',
    sendAria: 'Simpan jejak',
    slashCommands: {
      chat: {
        label: 'Ngobrol dengan AI',
        description: 'Ngobrol santai dengan AI; tersimpan otomatis untuk hari ini',
      },
      template: {
        label: 'Template Harian',
        description: 'Jalankan check-in harian sesuai pertanyaanmu',
      },
      audit: {
        label: 'Jalankan Audit AI',
        description: 'Nilai hari ini dari jejak, obrolan, dan template',
      },
      pin: {
        label: 'Sematkan Sorotan',
        description: 'Sematkan atau lepas sematan jejak saat ini',
      },
    },
  },
  chatStream: {
    showStream: (count) => `Tampilkan alur hari ini (${count})`,
    todayStream: (count) => `Alur hari ini (${count})`,
    clearView: 'Bersihkan tampilan',
    youChat: 'Kamu · /chat',
    aiChat: 'AI · /chat',
    saved: 'Tersimpan',
    pinned: 'Disematkan',
    dailyAudit: 'Audit Harian',
    offline: 'Offline',
    openSettings: 'Buka Pengaturan',
    overwriteAudit: 'Timpa audit hari ini',
    cancel: 'Batal',
    skip: 'Lewati',
    thinking: 'Berpikir...',
    runningAudit: 'Menjalankan Audit Harian pada catatan hari ini...',
    savingOfflineCheckin: 'Menyimpan check-in offline untuk hari ini...',
    savingChatMessage: 'Menyimpan pesanmu ke hari ini...',
    chatSavedOffline: 'Pesan tersimpan secara lokal tanpa balasan AI.',
    auditRequiresEntry:
      'Tulis setidaknya satu jejak, kirim catatan /chat, atau jalankan /template terlebih dahulu agar ada yang bisa diaudit hari ini.',
    confirmAuditOverwrite: (label, level) => {
      const localized =
        label === 'Low' || label === 'Medium' || label === 'Optimal'
          ? formatAuditLabel(label, 'id')
          : label;
      return `Hari ini sudah memiliki audit (${localized}, ${level}/3). Jalankan ulang /audit dan timpa dengan catatan hari ini?`;
    },
    confirmTemplateOverwrite: (label, level) => {
      const localized =
        label === 'Low' || label === 'Medium' || label === 'Optimal'
          ? formatAuditLabel(label, 'id')
          : label;
      return `Hari ini sudah memiliki audit (${localized}, ${level}/3). Mulai check-in /template baru dan timpa?`;
    },
    templateTextHintOptional: 'Ketik di bawah lalu tekan Enter, atau klik Lewati.',
    templateTextHintRequired: 'Ketik jawabanmu di bawah lalu tekan Enter.',
    aiRequestFailed: (warning) => `Permintaan AI gagal: ${warning}`,
    savedOfflineFallbackNote: 'Disimpan offline agar jawabanmu tidak hilang.',
    unableToRunAudit: 'Gagal menjalankan Audit Harian.',
    unableToSendChat: 'Gagal mengirim pesan obrolan.',
  },
  drawer: {
    todayBadge: 'Hari ini · Bisa diedit',
    readOnlyBadge: 'Terkunci · Hanya baca',
    lockedNotice: 'Tanggal lampau dikunci agar tidak bisa diisi mundur.',
    emptyDay: 'Tidak ada jejak pada hari ini.',
    dailyAudit: 'Audit Harian',
    tracesHeading: 'Jejak',
    chatHeading: 'Catatan obrolan',
    manualLevelLabel: 'Atur level manual',
    auto: 'Otomatis',
    closeAria: 'Tutup detail hari',
  },
  onboarding: {
    welcome: 'Selamat datang di Just Trace',
    subtitle: 'Audit harian lokal-pertama. Satu jejak setiap hari.',
    nameLabel: 'Nama / Panggilan',
    namePlaceholder: 'mis. efterigo',
    startButton: 'Mulai mencatat',
    saving: 'Menyiapkan...',
    localNote: 'Tersimpan lokal di perangkatmu. Tidak perlu akun.',
  },
  app: {
    loading: 'Memuat siklus lokalmu...',
    loadErrorTitle: 'Gagal memuat data lokal',
    retry: 'Coba lagi',
    skipToMain: 'Lompat ke konten utama',
    midnightNotice: (dateText) =>
      `Hari dikunci saat tengah malam. Bilah input berpindah ke ${dateText}.`,
    dismiss: 'Tutup',
  },
  launchLock: {
    countdown: (days, hours, minutes) =>
      days > 0
        ? `Dibuka 26 Des 2026 · ${days}h ${hours}j tersisa`
        : `Dibuka 26 Des 2026 · ${hours}j ${minutes}m tersisa`,
    settingsOpenHint: 'Pengaturan terbuka',
    lockedPlaceholder: 'Dibuka 26 Des 2026 pukul 00:00 · Atur Pengaturan sekarang',
    lockedActionNotice: 'Terkunci hingga 26 Des 2026 pukul 00:00.',
    birthdayTitle: 'Happy birthday efter, aplikasi mu sudah resmi dibuka.',
    birthdaySubtitle: 'Siklus barumu sudah terbuka. Tulis jejak pertamamu kapan pun kamu siap.',
    birthdayCta: 'Mulai Jejak',
    opening: 'Membuka...',
  },
  errors: {
    onlyPngJpegWebp: 'Hanya gambar PNG, JPEG, dan WebP yang didukung.',
    imageTooLarge: 'Ukuran gambar melebihi batas 10 MB.',
    saveImageFailed: 'Gagal menyimpan gambar.',
    enterAnswer: 'Tulis jawaban untuk pertanyaan ini sebelum melanjutkan.',
    writeMessage: 'Tulis pesan sebelum mengirim.',
    sendChatFailed: 'Gagal mengirim pesan obrolan.',
    writeNoteOrImage: 'Tulis catatan atau tempel gambar sebelum menyimpan.',
    saveTraceFailed: 'Gagal menyimpan jejak.',
    updateTraceFailed: 'Gagal memperbarui jejak.',
    updateHighlightFailed: 'Gagal memperbarui sorotan.',
    deleteTraceFailed: 'Gagal menghapus jejak.',
    enterHandle: 'Masukkan nama atau panggilan untuk mempersonalisasi log kamu.',
    handleTooLong: 'Nama maksimal 40 karakter.',
    saveSetupFailed: 'Gagal menyimpan pengaturan awal.',
    saveStateFailed: 'Gagal menyimpan status.',
    exportPngFailed: 'Gagal mengekspor PNG.',
    generateRecapFailed: 'Gagal membuat rekap.',
    keepOneQuestion: 'Sisakan minimal 1 pertanyaan check-in.',
    questionNeedsPrompt: (num) => `Pertanyaan ${num} harus memiliki isi.`,
    fillAllOptionLabels: (num) => `Isi semua label opsi untuk pertanyaan ${num}.`,
    saveQuestionsFailed: 'Gagal menyimpan pertanyaan check-in.',
    questionsSavedCount: (count) =>
      `Berhasil menyimpan ${count} pertanyaan check-in harian ke config.json.`,
    handleEmpty: 'Nama tidak boleh kosong.',
    profileSavedLocal: 'Profil dan siklus pelacakan tersimpan lokal.',
    saveProfileFailed: 'Gagal menyimpan profil.',
    saveGoalProfileFailed: 'Gagal menyimpan profil tujuan.',
    saveAiFailed: 'Gagal menyimpan pengaturan AI.',
    testConnectionFailed: 'Uji koneksi gagal.',
    openFolderFailed: 'Gagal membuka folder data lokal.',
  },
};

export function getCopy(lang: AppLanguage): UiCopy {
  return lang === 'id' ? ID_COPY : EN_COPY;
}
