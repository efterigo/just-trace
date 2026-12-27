export const SCHEMA_VERSION = 1;

export type AiProvider = 'gemini' | 'groq' | 'openrouter' | 'ollama';
export type AppLanguage = 'en' | 'id';
export type Mood = 'Focused' | 'Flow' | 'Chill' | 'Tired';
export type HeatmapLevel = 0 | 1 | 2 | 3;
export type AuditLevel = 1 | 2 | 3;
export type AuditLabel = 'Low' | 'Medium' | 'Optimal';
export type PresetTag = '#build' | '#study' | '#health' | '#life';

export const PRESET_TAGS: readonly PresetTag[] = ['#build', '#study', '#health', '#life'];
export const MOODS: readonly Mood[] = ['Focused', 'Flow', 'Chill', 'Tired'];

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  gemini: 'gemini-3.5-flash-lite',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  ollama: 'qwen3.5:4b',
};

export function isAiConfigured(ai: AiConfig): boolean {
  return ai.provider === 'ollama' || ai.apiKey.trim().length > 0;
}

export interface AiConfig {
  provider: AiProvider;
  apiKey: string;
  model: string;
}

export type TemplateChoiceKey = 'A' | 'B' | 'C';
export type TemplateQuestionType = 'choice' | 'text';

export interface TemplateOption {
  key: TemplateChoiceKey;
  label: string;
  score: AuditLevel;
}

export interface TemplateQuestion {
  id: string;
  prompt: string;
  type: TemplateQuestionType;
  options?: TemplateOption[];
  optional?: boolean;
}

export interface TemplateAnswerPair {
  question: string;
  answer: string;
  score?: AuditLevel;
}

export interface UserConfig {
  schemaVersion: number;
  onboarded: boolean;
  handle: string;
  cycleStartMonth: number;
  cycleStartDay: number;
  ai: AiConfig;
  language?: AppLanguage;
  birthdayUnlockSeen?: boolean;
  templateQuestions?: TemplateQuestion[];
  goals?: string[];
  recovery?: string;
  distraction?: string;
}

export interface AttachmentRef {
  id: string;
  relativePath: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  createdAt: string;
}

export interface TraceEntry {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  mood?: Mood;
  tags: string[];
  highlighted: boolean;
  attachments: AttachmentRef[];
}

export interface CheckInAnswers {
  accomplished: string;
  sleep: string;
  nutrition: string;
  highlightOrBlocker: string;
  overallVibe: string;
  responses?: TemplateAnswerPair[];
}

export interface DailyAudit {
  level: AuditLevel;
  label: AuditLabel;
  summary: string;
  tags: string[];
  mood: Mood;
  source: 'ai' | 'offline';
  provider?: AiProvider;
  createdAt: string;
  answers: CheckInAnswers;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface DayRecord {
  date: string;
  traces: TraceEntry[];
  manualLevel?: AuditLevel;
  audit?: DailyAudit;
  chatMessages?: ChatMessage[];
}

export interface AnnualRecapCache {
  cycleId: string;
  generatedAt: string;
  growthComparison: string;
  personaTitle: string;
  closingNote: string;
  source: 'ai' | 'offline';
}

export interface CycleData {
  schemaVersion: number;
  cycleId: string;
  startDate: string;
  endDate: string;
  cycleYear: number;
  days: Record<string, DayRecord>;
  recap?: AnnualRecapCache;
}

export interface BootstrapPayload {
  today: string;
  config: UserConfig;
  cycle: CycleData;
  dataDir: string;
}

export interface AddTraceInput {
  date: string;
  content: string;
  mood?: Mood;
  tags: string[];
  highlighted: boolean;
  attachments: AttachmentRef[];
}

export interface UpdateTraceInput {
  date: string;
  traceId: string;
  content: string;
  mood?: Mood;
  tags: string[];
  highlighted: boolean;
}

export interface SaveImageInput {
  date: string;
  dataBase64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
}

export interface RunDailyAuditInput {
  date: string;
  answers: CheckInAnswers;
  manualLevel?: AuditLevel;
}

export interface DailyAuditOutcome {
  day: DayRecord;
  warning?: string;
}

export interface RecapOutcome {
  recap: AnnualRecapCache;
  warning?: string;
}

export interface SavePngOutcome {
  savedPath: string;
}

export interface SendChatMessageInput {
  date: string;
  message: string;
}

export interface SendChatOutcome {
  day: DayRecord;
  reply?: ChatMessage;
  warning?: string;
}
