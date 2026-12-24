import type { AppLanguage } from '../types/schema';
import { formatShortDate } from '../lib/cycleMath';
import { useGlassSurface } from '../lib/glassRegistry';
import { formatGreeting, getCopy } from '../lib/i18n';
import type { ThemeMode } from '../lib/theme';
import { JustTraceMark, MoonIcon, PanelIcon, SunIcon } from './Icons';

interface TopBarProps {
  handle: string;
  dayIndex: number;
  cycleLabel: string;
  today: string;
  wide?: boolean;
  panelVisible: boolean;
  onTogglePanel: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  language: AppLanguage;
}

export function TopBar({
  handle,
  dayIndex,
  cycleLabel,
  today,
  wide = false,
  panelVisible,
  onTogglePanel,
  theme,
  onToggleTheme,
  language,
}: TopBarProps) {
  const themeBtnRef = useGlassSurface<HTMLButtonElement>('top-theme', 3, 999, 20);
  const panelBtnRef = useGlassSurface<HTMLButtonElement>('top-panel', 3, 999, 22);

  const isLight = theme === 'light';
  const copy = getCopy(language);

  return (
    <header
      className={[
        'pointer-events-none relative z-10 mx-auto flex w-full flex-wrap items-center justify-between gap-3 px-1 transition-[max-width] duration-300 ease-out',
        wide ? 'max-w-[960px] pb-2 pt-4 sm:pt-5' : 'max-w-[700px] pb-4 pt-7 sm:pt-9',
      ].join(' ')}
    >
      <div className="pointer-events-auto flex items-center gap-2.5">
        <JustTraceMark size={24} />
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--color-ink-primary)] sm:text-[20px]">
            {formatGreeting(handle, language)}
          </h1>
          <p className="text-xs text-[var(--color-ink-muted)] tabular-nums">
            {copy.topBar.dayOfCycle(dayIndex, cycleLabel)} &middot; {formatShortDate(today)}
          </p>
        </div>
      </div>

      <div className="pointer-events-auto flex items-center gap-2">
        <button
          ref={themeBtnRef}
          type="button"
          onClick={onToggleTheme}
          aria-label={isLight ? copy.topBar.switchToDark : copy.topBar.switchToLight}
          title={isLight ? copy.topBar.switchToDark : copy.topBar.switchToLight}
          className="jt-glass-pill inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-ink-secondary)] transition-colors hover:text-[var(--color-ink-primary)]"
        >
          {isLight ? <MoonIcon size={14} /> : <SunIcon size={14} />}
        </button>

        <button
          ref={panelBtnRef}
          type="button"
          aria-expanded={panelVisible}
          aria-controls="just-trace-center-panel"
          onClick={onTogglePanel}
          className={[
            'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
            panelVisible
              ? 'jt-glass-pill text-[var(--color-ink-primary)]'
              : 'jt-glass-pill-solid',
          ].join(' ')}
        >
          <PanelIcon size={14} />
          <span>{panelVisible ? copy.topBar.hidePanel : copy.topBar.showPanel}</span>
        </button>
      </div>
    </header>
  );
}
