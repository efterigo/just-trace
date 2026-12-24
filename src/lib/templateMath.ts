import type {
  AppLanguage,
  AuditLevel,
  CheckInAnswers,
  TemplateAnswerPair,
  TemplateChoiceKey,
  TemplateOption,
  TemplateQuestion,
} from '../types/schema';

export type ChoiceKey = TemplateChoiceKey;
export type { TemplateOption, TemplateQuestion };

export const DEFAULT_TEMPLATE_QUESTIONS: readonly TemplateQuestion[] = [
  {
    id: 'overall',
    prompt: 'How was your day overall?',
    type: 'choice',
    options: [
      { key: 'A', label: 'Solid / Productive', score: 3 },
      { key: 'B', label: 'Steady / Average', score: 2 },
      { key: 'C', label: 'Rough / Low energy', score: 1 },
    ],
  },
  {
    id: 'sleep',
    prompt: 'How was your sleep?',
    type: 'choice',
    options: [
      { key: 'A', label: 'Rested / Good', score: 3 },
      { key: 'B', label: 'Short / Light', score: 2 },
      { key: 'C', label: 'Late / Messed up', score: 1 },
    ],
  },
  {
    id: 'meals',
    prompt: 'How were your meals today?',
    type: 'choice',
    options: [
      { key: 'A', label: 'On track', score: 3 },
      { key: 'B', label: 'Casual / Minimal', score: 2 },
      { key: 'C', label: 'Skipped / Irregular', score: 1 },
    ],
  },
  {
    id: 'work',
    prompt: 'What did you work on or accomplish today?',
    type: 'text',
    optional: true,
  },
] as const;

export const DEFAULT_TEMPLATE_QUESTIONS_ID: readonly TemplateQuestion[] = [
  {
    id: 'overall',
    prompt: 'Bagaimana harimu secara keseluruhan?',
    type: 'choice',
    options: [
      { key: 'A', label: 'Mantap / Produktif', score: 3 },
      { key: 'B', label: 'Stabil / Biasa saja', score: 2 },
      { key: 'C', label: 'Berat / Kurang energi', score: 1 },
    ],
  },
  {
    id: 'sleep',
    prompt: 'Bagaimana tidurmu semalam?',
    type: 'choice',
    options: [
      { key: 'A', label: 'Cukup / Nyenyak', score: 3 },
      { key: 'B', label: 'Singkat / Kurang pulas', score: 2 },
      { key: 'C', label: 'Begadang / Berantakan', score: 1 },
    ],
  },
  {
    id: 'meals',
    prompt: 'Bagaimana pola makanmu hari ini?',
    type: 'choice',
    options: [
      { key: 'A', label: 'Teratur', score: 3 },
      { key: 'B', label: 'Santai / Seadanya', score: 2 },
      { key: 'C', label: 'Terlewat / Tidak teratur', score: 1 },
    ],
  },
  {
    id: 'work',
    prompt: 'Apa yang kamu kerjakan atau selesaikan hari ini?',
    type: 'text',
    optional: true,
  },
] as const;

export function getDefaultTemplateQuestions(lang: AppLanguage = 'en'): TemplateQuestion[] {
  return cloneTemplateQuestions(
    lang === 'id' ? DEFAULT_TEMPLATE_QUESTIONS_ID : DEFAULT_TEMPLATE_QUESTIONS
  );
}

export const DEFAULT_CHOICE_OPTIONS: readonly TemplateOption[] = [
  { key: 'A', label: 'Great', score: 3 },
  { key: 'B', label: 'Average', score: 2 },
  { key: 'C', label: 'Low', score: 1 },
] as const;

export function cloneTemplateQuestions(list: readonly TemplateQuestion[]): TemplateQuestion[] {
  return list.map((q) => ({
    ...q,
    options: q.options ? q.options.map((o) => ({ ...o })) : undefined,
  }));
}

export function resolveTemplateQuestions(
  configured?: TemplateQuestion[],
  lang: AppLanguage = 'en'
): TemplateQuestion[] {
  if (!configured || configured.length === 0) {
    return getDefaultTemplateQuestions(lang);
  }
  const valid = configured
    .filter((q) => q && typeof q.prompt === 'string' && q.prompt.trim().length > 0)
    .map((q) => {
      if (q.type === 'choice') {
        const opts =
          q.options && q.options.length > 0
            ? q.options.map((o) => ({
                key: o.key,
                label: o.label.trim() || o.key,
                score: (o.score === 1 || o.score === 2 || o.score === 3 ? o.score : 2) as AuditLevel,
              }))
            : DEFAULT_CHOICE_OPTIONS.map((o) => ({ ...o }));
        return {
          id: q.id || crypto.randomUUID(),
          prompt: q.prompt.trim(),
          type: 'choice' as const,
          options: opts,
        };
      }
      return {
        id: q.id || crypto.randomUUID(),
        prompt: q.prompt.trim(),
        type: 'text' as const,
        optional: q.optional ?? true,
      };
    });
  return valid.length > 0 ? valid : getDefaultTemplateQuestions(lang);
}

export type SlashCommandId = 'chat' | 'template' | 'audit' | 'pin';

export interface SlashCommandItem {
  id: SlashCommandId;
  command: string;
  label: string;
  description: string;
}

export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
  {
    id: 'chat',
    command: '/chat',
    label: 'Chat with AI',
    description: 'Talk casually with AI; saved automatically for today',
  },
  {
    id: 'template',
    command: '/template',
    label: 'Daily Template',
    description: 'Run your customizable daily check-in',
  },
  {
    id: 'audit',
    command: '/audit',
    label: 'Run AI Audit',
    description: 'Score today from your traces, chat, and template',
  },
  {
    id: 'pin',
    command: '/pin',
    label: 'Toggle Highlight',
    description: 'Pin or unpin the current trace',
  },
] as const;

export function filterSlashCommands(rawInput: string): SlashCommandItem[] {
  if (!rawInput.startsWith('/')) return [];
  // Keep slash menu scoped to a single command token before any whitespace or newline.
  if (/\s/.test(rawInput)) return [];
  const query = rawInput.toLowerCase();
  return SLASH_COMMANDS.filter((item) => item.command.startsWith(query));
}

export function inferLevelFromResponses(
  responses: readonly TemplateAnswerPair[]
): AuditLevel {
  const scores: number[] = [];
  for (const r of responses) {
    if (r.score === 1 || r.score === 2 || r.score === 3) {
      scores.push(r.score);
    }
  }
  if (scores.length === 0) return 2;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const rounded = Math.round(avg);
  if (rounded <= 1) return 1;
  if (rounded >= 3) return 3;
  return 2;
}

export function buildCheckInAnswersFromResponses(
  responses: readonly TemplateAnswerPair[]
): CheckInAnswers {
  const cleaned = responses
    .map((r) => ({
      question: r.question.trim(),
      answer: r.answer.trim(),
      score: r.score,
    }))
    .filter((r) => r.question.length > 0 && r.answer.length > 0);

  return {
    accomplished: '',
    sleep: '',
    nutrition: '',
    highlightOrBlocker: '',
    overallVibe: '',
    responses: cleaned,
  };
}
