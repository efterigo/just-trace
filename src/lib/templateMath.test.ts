import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEMPLATE_QUESTIONS,
  buildCheckInAnswersFromResponses,
  filterSlashCommands,
  inferLevelFromResponses,
  resolveTemplateQuestions,
} from './templateMath';

describe('filterSlashCommands', () => {
  it('returns all commands on bare slash and narrows by prefix', () => {
    expect(filterSlashCommands('/').map((c) => c.id)).toEqual(['chat', 'template', 'audit', 'pin']);
    expect(filterSlashCommands('/c').map((c) => c.id)).toEqual(['chat']);
    expect(filterSlashCommands('/te').map((c) => c.id)).toEqual(['template']);
    expect(filterSlashCommands('/a').map((c) => c.id)).toEqual(['audit']);
    expect(filterSlashCommands('/p').map((c) => c.id)).toEqual(['pin']);
  });

  it('returns empty once whitespace appears or input does not start with slash', () => {
    expect(filterSlashCommands('hello /audit')).toEqual([]);
    expect(filterSlashCommands('/pin hello')).toEqual([]);
  });
});

describe('resolveTemplateQuestions', () => {
  it('falls back to the 4 default questions when missing or empty', () => {
    expect(resolveTemplateQuestions(undefined)).toEqual(DEFAULT_TEMPLATE_QUESTIONS);
    expect(resolveTemplateQuestions([])).toEqual(DEFAULT_TEMPLATE_QUESTIONS);
  });

  it('preserves custom choice and text questions cleanly', () => {
    const custom = resolveTemplateQuestions([
      {
        id: 'focus',
        prompt: 'Did you hit deep focus today?',
        type: 'choice',
        options: [
          { key: 'A', label: '3+ hours', score: 3 },
          { key: 'B', label: '1-2 hours', score: 2 },
          { key: 'C', label: 'Distracted', score: 1 },
        ],
      },
      {
        id: 'win',
        prompt: 'One win from today?',
        type: 'text',
        optional: false,
      },
    ]);
    expect(custom).toHaveLength(2);
    expect(custom[0].type).toBe('choice');
    expect(custom[1].optional).toBe(false);
  });
});

describe('inferLevelFromResponses & buildCheckInAnswersFromResponses', () => {
  it('averages choice scores into levels 1, 2, and 3', () => {
    expect(
      inferLevelFromResponses([
        { question: 'Q1', answer: 'A: Solid', score: 3 },
        { question: 'Q2', answer: 'A: Good', score: 3 },
      ])
    ).toBe(3);
    expect(
      inferLevelFromResponses([
        { question: 'Q1', answer: 'B: Steady', score: 2 },
        { question: 'Q2', answer: 'A: Good', score: 3 },
        { question: 'Q3', answer: 'C: Rough', score: 1 },
      ])
    ).toBe(2);
    expect(
      inferLevelFromResponses([
        { question: 'Q1', answer: 'C: Rough', score: 1 },
        { question: 'Q2', answer: 'C: Late', score: 1 },
        { question: 'Q3', answer: 'B: Minimal', score: 2 },
      ])
    ).toBe(1);
    expect(inferLevelFromResponses([{ question: 'Free text', answer: 'Shipped feature' }])).toBe(2);
  });

  it('drops skipped blank answers when building CheckInAnswers', () => {
    const answers = buildCheckInAnswersFromResponses([
      { question: 'How was your day overall?', answer: 'A: Solid / Productive', score: 3 },
      { question: 'Optional note?', answer: '   ' },
      { question: 'What did you ship?', answer: 'Custom template editor' },
    ]);
    expect(answers.responses).toEqual([
      { question: 'How was your day overall?', answer: 'A: Solid / Productive', score: 3 },
      { question: 'What did you ship?', answer: 'Custom template editor', score: undefined },
    ]);
  });
});
