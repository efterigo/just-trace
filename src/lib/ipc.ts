import { invoke } from '@tauri-apps/api/core';
import {
  SCHEMA_VERSION,
  isAiConfigured,
  type AddTraceInput,
  type AiConfig,
  type AttachmentRef,
  type AuditLevel,
  type BootstrapPayload,
  type CycleData,
  type DailyAuditOutcome,
  type DayRecord,
  type RecapOutcome,
  type RunDailyAuditInput,
  type SaveImageInput,
  type SavePngOutcome,
  type SendChatMessageInput,
  type SendChatOutcome,
  type UpdateTraceInput,
  type UserConfig,
} from '../types/schema';
import {
  computeCycleBounds,
  daysInMonth,
  formatCycleLabel,
  getLocalTodayFallback,
} from './cycleMath';
import { LAUNCH_UNLOCK_DATE, isDateLaunchLocked } from './launchLock';

const PREVIEW_CONFIG_KEY = 'just-trace-preview-config-v1';
const PREVIEW_CYCLE_PREFIX = 'just-trace-preview-cycle-v1:';
const PREVIEW_IMG_PREFIX = 'just-trace-preview-img-v1:';

function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim().length > 0) {
    return err.trim();
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (
    err &&
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as { message: unknown }).message === 'string' &&
    (err as { message: string }).message.trim().length > 0
  ) {
    return (err as { message: string }).message.trim();
  }
  return fallback;
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    throw new Error(extractErrorMessage(err, `Command '${cmd}' failed.`));
  }
}

function defaultConfig(): UserConfig {
  return {
    schemaVersion: SCHEMA_VERSION,
    onboarded: false,
    handle: '',
    cycleStartMonth: 1,
    cycleStartDay: 1,
    ai: {
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-3.5-flash-lite',
    },
  };
}

type LegacyConfigShape = Partial<UserConfig> & {
  birthMonth?: number;
  birthDay?: number;
};

export function normalizeConfig(raw: LegacyConfigShape): UserConfig {
  const base = defaultConfig();
  const rawMonth = raw.cycleStartMonth ?? raw.birthMonth ?? 1;
  const safeMonth =
    Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 1;
  const rawDay = raw.cycleStartDay ?? raw.birthDay ?? 1;
  const maxDay = daysInMonth(safeMonth);
  const safeDay =
    Number.isInteger(rawDay) && rawDay >= 1 ? Math.min(rawDay, maxDay) : 1;

  const goals = Array.isArray(raw.goals)
    ? raw.goals
        .filter((g): g is string => typeof g === 'string')
        .map((g) => g.trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const recovery =
    typeof raw.recovery === 'string' && raw.recovery.trim().length > 0
      ? raw.recovery.trim()
      : undefined;
  const distraction =
    typeof raw.distraction === 'string' && raw.distraction.trim().length > 0
      ? raw.distraction.trim()
      : undefined;

  return {
    schemaVersion: SCHEMA_VERSION,
    onboarded: Boolean(raw.onboarded),
    handle: typeof raw.handle === 'string' ? raw.handle : base.handle,
    cycleStartMonth: safeMonth,
    cycleStartDay: safeDay,
    ai: {
      provider: raw.ai?.provider ?? base.ai.provider,
      apiKey: raw.ai?.apiKey ?? base.ai.apiKey,
      model: raw.ai?.model ?? base.ai.model,
    },
    language: raw.language === 'en' || raw.language === 'id' ? raw.language : undefined,
    birthdayUnlockSeen:
      typeof raw.birthdayUnlockSeen === 'boolean' ? raw.birthdayUnlockSeen : undefined,
    templateQuestions: Array.isArray(raw.templateQuestions)
      ? raw.templateQuestions
      : undefined,
    goals: goals.length > 0 ? goals : undefined,
    recovery,
    distraction,
  };
}

function readPreviewConfig(): UserConfig {
  const raw = localStorage.getItem(PREVIEW_CONFIG_KEY);
  if (!raw) return defaultConfig();
  try {
    return normalizeConfig(JSON.parse(raw) as LegacyConfigShape);
  } catch {
    return defaultConfig();
  }
}

function readOrInitPreviewCycle(config: UserConfig, today: string): CycleData {
  const bounds = computeCycleBounds(today, config.cycleStartMonth, config.cycleStartDay);
  const expectedYear = Number(bounds.startDate.slice(0, 4));
  const raw = localStorage.getItem(PREVIEW_CYCLE_PREFIX + bounds.cycleId);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<CycleData> & { yearLabel?: number };
      const rawYear = parsed.cycleYear ?? parsed.yearLabel ?? expectedYear;
      return {
        schemaVersion: SCHEMA_VERSION,
        cycleId: parsed.cycleId ?? bounds.cycleId,
        startDate: parsed.startDate ?? bounds.startDate,
        endDate: parsed.endDate ?? bounds.endDate,
        cycleYear: rawYear >= 1900 ? rawYear : expectedYear,
        days: parsed.days ?? {},
        recap: parsed.recap,
      };
    } catch {
      // Re-initialize below if localStorage preview data was malformed.
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    cycleId: bounds.cycleId,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    cycleYear: expectedYear,
    days: {},
  };
}

function savePreviewCycle(cycle: CycleData): void {
  localStorage.setItem(PREVIEW_CYCLE_PREFIX + cycle.cycleId, JSON.stringify(cycle));
}

function isPreviewId(): boolean {
  return readPreviewConfig().language === 'id';
}

function previewMsg(en: string, id: string): string {
  return isPreviewId() ? id : en;
}

function ensurePreviewToday(date: string): string {
  const today = getLocalTodayFallback();
  if (date !== today) {
    throw new Error(
      previewMsg(
        `Past and future dates are locked. Changes are only allowed for today (${today}).`,
        `Tanggal lampau dan masa depan dikunci. Perubahan hanya diizinkan untuk hari ini (${today}).`
      )
    );
  }
  const config = readPreviewConfig();
  if (isDateLaunchLocked(today)) {
    if (config.language === 'id') {
      throw new Error(
        `Just Trace akan resmi dibuka pada ${LAUNCH_UNLOCK_DATE} pukul 00:00. Pengaturan tetap dapat diubah sekarang.`
      );
    }
    throw new Error(
      `Just Trace officially unlocks on ${LAUNCH_UNLOCK_DATE} at 00:00. Settings remain available now.`
    );
  }
  return today;
}

export async function getLocalToday(): Promise<string> {
  if (isTauri()) return invokeTauri<string>('get_local_today');
  return getLocalTodayFallback();
}

export async function bootstrap(): Promise<BootstrapPayload> {
  if (isTauri()) return invokeTauri<BootstrapPayload>('bootstrap');
  const today = getLocalTodayFallback();
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  return {
    today,
    config,
    cycle,
    dataDir: 'Browser preview storage (localStorage)',
  };
}

export async function getCalendarYear(year: number): Promise<Record<string, DayRecord>> {
  if (isTauri()) return invokeTauri<Record<string, DayRecord>>('get_calendar_year', { year });
  const prefix = `${year}-`;
  const merged: Record<string, DayRecord> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(PREVIEW_CYCLE_PREFIX)) continue;
    try {
      const cycle = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<CycleData>;
      for (const [date, day] of Object.entries(cycle.days ?? {})) {
        if (date.startsWith(prefix)) merged[date] = day;
      }
    } catch {
      // Skip malformed preview entries.
    }
  }
  return merged;
}

export async function saveConfig(config: UserConfig): Promise<BootstrapPayload> {
  if (isTauri()) return invokeTauri<BootstrapPayload>('save_config', { config });
  const today = getLocalTodayFallback();
  const trimmed: UserConfig = {
    ...config,
    schemaVersion: SCHEMA_VERSION,
    handle: config.handle.trim(),
  };
  if (!trimmed.handle) throw new Error(previewMsg('Handle is required.', 'Nama tidak boleh kosong.'));
  localStorage.setItem(PREVIEW_CONFIG_KEY, JSON.stringify(trimmed));
  const cycle = readOrInitPreviewCycle(trimmed, today);
  savePreviewCycle(cycle);
  return {
    today,
    config: trimmed,
    cycle,
    dataDir: 'Browser preview storage (localStorage)',
  };
}

export async function addTrace(input: AddTraceInput): Promise<DayRecord> {
  if (isTauri()) return invokeTauri<DayRecord>('add_trace', { input });
  const today = ensurePreviewToday(input.date);
  const content = input.content.trim();
  if (!content && input.attachments.length === 0) {
    throw new Error(
      previewMsg(
        'Write a note or attach an image before saving.',
        'Tulis catatan atau lampirkan gambar sebelum menyimpan.'
      )
    );
  }
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  const now = new Date().toISOString();
  const day = cycle.days[today] ?? { date: today, traces: [] };
  day.traces.push({
    id: crypto.randomUUID(),
    content,
    createdAt: now,
    updatedAt: now,
    mood: input.mood,
    tags: Array.from(new Set(input.tags)),
    highlighted: input.highlighted,
    attachments: input.attachments,
  });
  cycle.days[today] = day;
  savePreviewCycle(cycle);
  return day;
}

export async function updateTrace(input: UpdateTraceInput): Promise<DayRecord> {
  if (isTauri()) return invokeTauri<DayRecord>('update_trace', { input });
  const today = ensurePreviewToday(input.date);
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  const day = cycle.days[today];
  if (!day) throw new Error(previewMsg('No traces found for today.', 'Belum ada jejak untuk hari ini.'));
  const target = day.traces.find((t) => t.id === input.traceId);
  if (!target) throw new Error(previewMsg('Trace entry not found.', 'Jejak tidak ditemukan.'));
  target.content = input.content.trim();
  target.mood = input.mood;
  target.tags = Array.from(new Set(input.tags));
  target.highlighted = input.highlighted;
  target.updatedAt = new Date().toISOString();
  savePreviewCycle(cycle);
  return day;
}

export async function deleteTrace(date: string, traceId: string): Promise<DayRecord> {
  if (isTauri()) return invokeTauri<DayRecord>('delete_trace', { date, traceId });
  const today = ensurePreviewToday(date);
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  const day = cycle.days[today];
  if (!day) throw new Error(previewMsg('No traces found for today.', 'Belum ada jejak untuk hari ini.'));
  day.traces = day.traces.filter((t) => t.id !== traceId);
  if (day.traces.length === 0 && !day.manualLevel && !day.audit) {
    delete cycle.days[today];
    savePreviewCycle(cycle);
    return { date: today, traces: [] };
  }
  savePreviewCycle(cycle);
  return day;
}

export async function setManualLevel(date: string, level: AuditLevel | null): Promise<DayRecord> {
  if (isTauri()) return invokeTauri<DayRecord>('set_manual_level', { date, level });
  const today = ensurePreviewToday(date);
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  const day = cycle.days[today] ?? { date: today, traces: [] };
  day.manualLevel = level ?? undefined;
  if (day.traces.length === 0 && !day.manualLevel && !day.audit) {
    delete cycle.days[today];
    savePreviewCycle(cycle);
    return { date: today, traces: [] };
  }
  cycle.days[today] = day;
  savePreviewCycle(cycle);
  return day;
}

export async function saveImageAttachment(input: SaveImageInput): Promise<AttachmentRef> {
  if (isTauri()) return invokeTauri<AttachmentRef>('save_image_attachment', { input });
  const today = ensurePreviewToday(input.date);
  const ext = input.mimeType === 'image/jpeg' ? 'jpg' : input.mimeType === 'image/webp' ? 'webp' : 'png';
  const id = crypto.randomUUID();
  const relativePath = `${today}/${id}.${ext}`;
  localStorage.setItem(
    PREVIEW_IMG_PREFIX + relativePath,
    `data:${input.mimeType};base64,${input.dataBase64}`
  );
  return {
    id,
    relativePath,
    mimeType: input.mimeType,
    width: input.width,
    height: input.height,
    createdAt: new Date().toISOString(),
  };
}

export async function readImageDataUrl(relativePath: string): Promise<string> {
  if (isTauri()) return invokeTauri<string>('read_image_data_url', { relativePath });
  const data = localStorage.getItem(PREVIEW_IMG_PREFIX + relativePath);
  if (!data) {
    throw new Error(
      previewMsg(
        'Image attachment not found in browser preview storage.',
        'Lampiran gambar tidak ditemukan di penyimpanan pratinjau browser.'
      )
    );
  }
  return data;
}

export async function openDataDir(): Promise<void> {
  if (isTauri()) return invokeTauri<void>('open_data_dir');
  throw new Error(
    previewMsg(
      'Opening the local folder is available in the Windows desktop app.',
      'Membuka folder lokal tersedia di aplikasi desktop Windows.'
    )
  );
}

export async function runDailyAudit(input: RunDailyAuditInput): Promise<DailyAuditOutcome> {
  if (isTauri()) return invokeTauri<DailyAuditOutcome>('run_daily_audit', { input });
  const today = ensurePreviewToday(input.date);
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  const day = cycle.days[today] ?? { date: today, traces: [] };
  const responsePairs = (input.answers.responses ?? []).filter(
    (r) => r.question.trim().length > 0 && r.answer.trim().length > 0
  );
  const legacyText = [
    input.answers.accomplished,
    input.answers.sleep,
    input.answers.nutrition,
    input.answers.highlightOrBlocker,
    input.answers.overallVibe,
  ].some((v) => v.trim().length > 0);
  const hasTemplateText = responsePairs.length > 0 || legacyText;
  const userChatMsgs = (day.chatMessages ?? []).filter(
    (m) => m.role === 'user' && m.content.trim().length > 0
  );
  if (!hasTemplateText && day.traces.length === 0 && userChatMsgs.length === 0) {
    throw new Error(
      previewMsg(
        'Write at least one trace, send a /chat note, or complete /template before running an audit.',
        'Tulis setidaknya satu jejak, kirim catatan /chat, atau lengkapi /template sebelum menjalankan audit.'
      )
    );
  }
  const scoredResponses = responsePairs
    .map((r) => r.score)
    .filter((s): s is AuditLevel => s === 1 || s === 2 || s === 3);
  const inferredFromResponses: AuditLevel | undefined =
    scoredResponses.length > 0
      ? (Math.max(
          1,
          Math.min(
            3,
            Math.round(scoredResponses.reduce((a, b) => a + b, 0) / scoredResponses.length)
          )
        ) as AuditLevel)
      : undefined;
  const activityCount = day.traces.length + userChatMsgs.length;
  const level: AuditLevel =
    input.manualLevel ??
    inferredFromResponses ??
    day.manualLevel ??
    (activityCount === 0 ? 2 : activityCount === 1 ? 1 : activityCount === 2 ? 2 : 3);
  const label = level === 1 ? 'Low' : level === 2 ? 'Medium' : 'Optimal';
  const acc = input.answers.accomplished.trim();
  const vibe = input.answers.overallVibe.trim();
  const sleep = input.answers.sleep.trim();
  const meals = input.answers.nutrition.trim();
  const isId = config.language === 'id';
  let summary = isId
    ? 'Check-in offline tersimpan secara lokal tanpa penilaian AI.'
    : 'Saved offline check-in locally without AI scoring.';
  if (responsePairs.length > 0) {
    const prioritized = [
      ...responsePairs.filter((r) => r.score === undefined),
      ...responsePairs.filter((r) => r.score !== undefined),
    ];
    const parts = prioritized
      .slice(0, 4)
      .map((r) => `${r.question.trim()} ${r.answer.trim().slice(0, 80)}`);
    summary = isId
      ? `Check-in offline tersimpan. ${parts.join(' | ')}.`
      : `Saved offline check-in. ${parts.join(' | ')}.`;
  } else if (acc && vibe) {
    summary = isId
      ? `Dikerjakan: ${acc.slice(0, 120)}. Check-in harian: ${vibe.slice(0, 80)}.`
      : `Worked on: ${acc.slice(0, 120)}. Day check-in: ${vibe.slice(0, 80)}.`;
  } else if (acc) {
    summary = isId
      ? `Check-in offline tersimpan. Dikerjakan: ${acc.slice(0, 160)}.`
      : `Saved offline check-in. Worked on: ${acc.slice(0, 160)}.`;
  } else if (hasTemplateText) {
    const parts = [
      vibe ? (isId ? `Keseluruhan: ${vibe}` : `Overall: ${vibe}`) : '',
      sleep ? (isId ? `Tidur: ${sleep}` : `Sleep: ${sleep}`) : '',
      meals ? (isId ? `Makan: ${meals}` : `Meals: ${meals}`) : '',
    ].filter(Boolean);
    summary = isId
      ? `Check-in template offline tersimpan. ${parts.join('. ')}.`
      : `Saved offline template check-in. ${parts.join('. ')}.`;
  } else if (day.traces.length > 0) {
    const noun = day.traces.length === 1 ? 'trace' : 'traces';
    const latest = day.traces[day.traces.length - 1]?.content.trim().slice(0, 120) ?? '';
    summary = isId
      ? latest
        ? `Audit offline dari ${day.traces.length} jejak hari ini. Catatan terbaru: ${latest}.`
        : `Audit offline dari ${day.traces.length} jejak yang dicatat hari ini.`
      : latest
        ? `Offline audit from ${day.traces.length} ${noun} today. Latest note: ${latest}.`
        : `Offline audit from ${day.traces.length} ${noun} logged today.`;
  } else if (userChatMsgs.length > 0) {
    const noun = userChatMsgs.length === 1 ? 'chat note' : 'chat notes';
    const latest = userChatMsgs[userChatMsgs.length - 1]?.content.trim().slice(0, 120) ?? '';
    summary = isId
      ? `Audit offline dari ${userChatMsgs.length} catatan obrolan hari ini. Terbaru: ${latest}.`
      : `Offline audit from ${userChatMsgs.length} ${noun} today. Latest: ${latest}.`;
  }
  if (userChatMsgs.length > 0 && (hasTemplateText || day.traces.length > 0)) {
    const latest = userChatMsgs[userChatMsgs.length - 1]?.content.trim().slice(0, 120) ?? '';
    if (latest) {
      summary = isId
        ? `${summary} Catatan obrolan: ${latest}.`
        : `${summary} Chat note: ${latest}.`;
    }
  }
  const warning = isAiConfigured(config.ai)
    ? 'Live AI requests run inside the Windows desktop app. Your check-in was saved offline for preview.'
    : undefined;
  day.audit = {
    level,
    label,
    summary,
    tags: Array.from(new Set(day.traces.flatMap((t) => t.tags))).slice(0, 6),
    mood: day.traces[day.traces.length - 1]?.mood ?? 'Focused',
    source: 'offline',
    createdAt: new Date().toISOString(),
    answers: input.answers,
  };
  cycle.days[today] = day;
  savePreviewCycle(cycle);
  return { day, warning };
}

export async function sendChatMessage(input: SendChatMessageInput): Promise<SendChatOutcome> {
  if (isTauri()) return invokeTauri<SendChatOutcome>('send_chat_message', { input });
  const today = ensurePreviewToday(input.date);
  const content = input.message.trim();
  if (!content) throw new Error(previewMsg('Write a message before sending.', 'Tulis pesan sebelum mengirim.'));
  const config = readPreviewConfig();
  const cycle = readOrInitPreviewCycle(config, today);
  const day = cycle.days[today] ?? { date: today, traces: [] };
  const now = new Date().toISOString();
  const list = [...(day.chatMessages ?? [])];
  list.push({
    id: crypto.randomUUID(),
    role: 'user',
    content,
    timestamp: now,
  });
  day.chatMessages = list;
  cycle.days[today] = day;
  savePreviewCycle(cycle);

  const warning = isAiConfigured(config.ai)
    ? previewMsg(
        'Live AI chat replies run inside the Windows desktop app. Your message was saved to today.',
        'Balasan obrolan AI aktif berjalan di aplikasi desktop Windows. Pesanmu tersimpan untuk hari ini.'
      )
    : previewMsg(
        'No API key configured. Your message was saved to today; add a key in Settings to get AI replies.',
        'API key belum diatur. Pesanmu tersimpan untuk hari ini; tambahkan key di Pengaturan untuk mendapat balasan AI.'
      );
  return { day, warning };
}

export async function generateAnnualRecap(
  cycleId: string,
  forceRefresh = false
): Promise<RecapOutcome> {
  if (isTauri()) return invokeTauri<RecapOutcome>('generate_annual_recap', { cycleId, forceRefresh });
  const config = readPreviewConfig();
  const today = getLocalTodayFallback();
  const cycle = readOrInitPreviewCycle(config, today);
  if (!forceRefresh && cycle.recap) {
    return { recap: cycle.recap };
  }
  const activeDays = Object.values(cycle.days).filter(
    (d) => d.traces.length > 0 || d.audit || d.manualLevel
  ).length;
  const totalTraces = Object.values(cycle.days).reduce((acc, d) => acc + d.traces.length, 0);
  const cycleLabel = formatCycleLabel(cycle.startDate, cycle.endDate);
  const recap = {
    cycleId: cycle.cycleId,
    generatedAt: new Date().toISOString(),
    growthComparison: `Offline summary for ${cycleLabel}: ${activeDays} active days recorded with ${totalTraces} traces. Run the desktop app with a BYOK API key for an AI early-vs-late comparison.`,
    personaTitle: 'Local Archivist',
    closingNote: `You kept ${activeDays} days on record during ${cycleLabel}. All data remains stored locally.`,
    source: 'offline' as const,
  };
  cycle.recap = recap;
  savePreviewCycle(cycle);
  return { recap };
}

export async function testAiConnection(input: AiConfig): Promise<string> {
  const cleaned: AiConfig = {
    provider: input.provider,
    apiKey: input.apiKey.trim(),
    model: input.model.trim(),
  };
  if (isTauri()) return invokeTauri<string>('test_ai_connection', { input: cleaned });
  throw new Error(
    previewMsg(
      'Connection testing runs directly from the Rust backend in the Windows desktop app.',
      'Pengujian koneksi berjalan langsung dari backend Rust di aplikasi desktop Windows.'
    )
  );
}

export async function saveRecapPng(
  filename: string,
  dataBase64: string
): Promise<SavePngOutcome> {
  if (isTauri()) return invokeTauri<SavePngOutcome>('save_recap_png', { filename, dataBase64 });
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return { savedPath: `Downloads/${filename}` };
}
