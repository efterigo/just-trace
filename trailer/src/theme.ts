import type { CSSProperties } from 'react';

export type ThemeMode = 'dark' | 'light';

export const DARK_THEME = {
  bg: '#060607',
  canvasBg: '#050506',
  glassFill: 'rgba(18, 18, 21, 0.72)',
  glassFillSoft: 'rgba(255, 255, 255, 0.045)',
  glassFillActive: 'rgba(255, 255, 255, 0.11)',
  glassBorder: 'rgba(255, 255, 255, 0.13)',
  glassBorderSoft: 'rgba(255, 255, 255, 0.08)',
  glassRimTop: 'rgba(255, 255, 255, 0.28)',
  textPrimary: '#FAFAFA',
  textSecondary: '#B4B4BC',
  textMuted: '#787882',
  accent: '#FFFFFF',
  accentInk: '#09090B',
  level0: 'rgba(255, 255, 255, 0.055)',
  level1: '#3F3F46',
  level2: '#A1A1AA',
  level3: '#FAFAFA',
} as const;

export const LIGHT_THEME = {
  bg: '#F5F5F7',
  canvasBg: '#F5F5F7',
  glassFill: 'rgba(255, 255, 255, 0.78)',
  glassFillSoft: 'rgba(9, 9, 11, 0.04)',
  glassFillActive: 'rgba(9, 9, 11, 0.085)',
  glassBorder: 'rgba(9, 9, 11, 0.12)',
  glassBorderSoft: 'rgba(9, 9, 11, 0.075)',
  glassRimTop: 'rgba(255, 255, 255, 0.94)',
  textPrimary: '#09090B',
  textSecondary: '#52525B',
  textMuted: '#71717A',
  accent: '#09090B',
  accentInk: '#FAFAFA',
  level0: '#E4E4E7',
  level1: '#A1A1AA',
  level2: '#52525B',
  level3: '#09090B',
} as const;

export const COLORS = DARK_THEME;

export const getPalette = (mode: ThemeMode) => (mode === 'light' ? LIGHT_THEME : DARK_THEME);

export const FONTS = {
  sans: '"Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
  mono: '"JetBrains Mono", "Cascadia Code", "Consolas", monospace',
} as const;

export const glassSurfaceStyle = (
  radius: number,
  elevated = false,
  mode: ThemeMode = 'dark'
): CSSProperties => {
  if (mode === 'light') {
    return {
      background: elevated
        ? 'linear-gradient(165deg, rgba(255,255,255,0.92) 0%, rgba(246,246,249,0.80) 55%, rgba(255,255,255,0.88) 100%)'
        : 'linear-gradient(165deg, rgba(255,255,255,0.82) 0%, rgba(244,244,247,0.72) 100%)',
      border: `1px solid ${LIGHT_THEME.glassBorder}`,
      borderRadius: radius,
      boxShadow: [
        'inset 0 1px 0 rgba(255, 255, 255, 0.96)',
        'inset 0 -1px 0 rgba(9, 9, 11, 0.05)',
        '0 24px 64px rgba(9, 9, 11, 0.14)',
        '0 2px 10px rgba(9, 9, 11, 0.06)',
      ].join(', '),
      backdropFilter: 'blur(22px)',
      WebkitBackdropFilter: 'blur(22px)',
    };
  }

  return {
    background: elevated
      ? 'linear-gradient(165deg, rgba(255,255,255,0.115) 0%, rgba(16,16,20,0.82) 48%, rgba(255,255,255,0.055) 100%)'
      : 'linear-gradient(165deg, rgba(255,255,255,0.08) 0%, rgba(12,12,15,0.78) 55%, rgba(255,255,255,0.045) 100%)',
    border: `1px solid ${DARK_THEME.glassBorder}`,
    borderRadius: radius,
    boxShadow: [
      'inset 0 1px 0 rgba(255, 255, 255, 0.26)',
      'inset 0 -1px 0 rgba(255, 255, 255, 0.05)',
      '0 28px 80px rgba(0, 0, 0, 0.78)',
      '0 0 0 0.5px rgba(255, 255, 255, 0.06)',
    ].join(', '),
    backdropFilter: 'blur(24px)',
    WebkitBackdropFilter: 'blur(24px)',
  };
};
