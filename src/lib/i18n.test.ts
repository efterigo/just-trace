import { describe, expect, it } from 'vitest';
import { DEFAULT_MODELS, isAiConfigured } from '../types/schema';
import { normalizeConfig } from './ipc';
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

  it('supports ollama provider defaults and localized copy without api key', () => {
    expect(DEFAULT_MODELS.ollama).toBe('qwen3.5:4b');
    expect(isAiConfigured({ provider: 'ollama', apiKey: '', model: 'qwen3.5:4b' })).toBe(true);
    expect(isAiConfigured({ provider: 'gemini', apiKey: '', model: 'gemini-3.5-flash-lite' })).toBe(
      false
    );
    expect(getCopy('en').settings.ollamaOption).toContain('Ollama');
    expect(getCopy('id').settings.ollamaOption).toContain('Ollama');
    expect(getCopy('id').settings.ollamaLocalNote).toContain('localhost:11434');
    expect(getCopy('en').errors.writeMessage).toBe('Write a message before sending.');
    expect(getCopy('id').errors.writeMessage).toBe('Tulis pesan sebelum mengirim.');
  });

  it('translates audit overwrite confirmation labels and preserves goal profile in normalizeConfig', () => {
    const idCopy = getCopy('id');
    expect(idCopy.chatStream.confirmAuditOverwrite('Low', 1)).toContain('Rendah, 1/3');
    expect(idCopy.chatStream.confirmTemplateOverwrite('Medium', 2)).toContain('Sedang, 2/3');
    expect(idCopy.settings.goalProfileTitle).toBe('Profil Tujuan');
    expect(getCopy('en').settings.goalProfileTitle).toBe('Goal Profile');

    const normalized = normalizeConfig({
      onboarded: true,
      handle: 'efter',
      language: 'id',
      goals: ['  Goal 1 ', '', 'Goal 2', 'Goal 3', 'Goal 4'],
      recovery: '  Rest day ',
      distraction: '  Scrolling ',
    });
    expect(normalized.goals).toEqual(['Goal 1', 'Goal 2', 'Goal 3']);
    expect(normalized.recovery).toBe('Rest day');
    expect(normalized.distraction).toBe('Scrolling');
    expect(normalized.language).toBe('id');
  });
});
