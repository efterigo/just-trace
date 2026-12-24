import { describe, expect, it } from 'vitest';
import { formatGreeting, formatLevelLabel, getCopy, normalizeLanguage } from './i18n';
import { getDefaultTemplateQuestions, resolveTemplateQuestions } from './templateMath';

describe('i18n', () => {
  it('normalizes unknown languages to en', () => {
    expect(normalizeLanguage('id')).toBe('id');
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('fr')).toBe('en');
    expect(normalizeLanguage(undefined)).toBe('en');
  });

  it('returns distinct English and Indonesian copy for tabs and input bar', () => {
    const en = getCopy('en');
    const id = getCopy('id');
    expect(en.tabs.overview).toBe('Overview');
    expect(id.tabs.overview).toBe('Ringkasan');
    expect(en.inputBar.placeholderTrace).toContain('Leave a trace today');
    expect(id.inputBar.placeholderTrace).toContain('Tulis jejak hari ini');
    expect(formatLevelLabel(0, 'id')).toBe('Kosong');
    expect(formatGreeting('efterigo', 'id', new Date('2026-12-24T09:00:00'))).toBe(
      'Selamat pagi, efterigo'
    );
  });

  it('provides localized default template questions without overriding custom saved questions', () => {
    const defaultsEn = getDefaultTemplateQuestions('en');
    const defaultsId = getDefaultTemplateQuestions('id');
    expect(defaultsEn).toHaveLength(4);
    expect(defaultsId).toHaveLength(4);
    expect(defaultsEn[0].prompt).not.toBe(defaultsId[0].prompt);

    const custom = [
      { id: 'custom-1', prompt: 'My custom prompt', type: 'text' as const, optional: true },
    ];
    expect(resolveTemplateQuestions(custom, 'id')[0].prompt).toBe('My custom prompt');
  });
});
