import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { useGlassSurface } from '../lib/glassRegistry';

export interface LiquidTabItem<T extends string> {
  id: T;
  label: string;
}

interface LiquidTabBarProps<T extends string> {
  tabs: readonly LiquidTabItem<T>[];
  activeTab: T;
  panelVisible: boolean;
  compact?: boolean;
  onSelectTab: (id: T) => void;
}

interface SpringState {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  targetX: number;
  targetY: number;
  targetW: number;
  targetH: number;
  initialized: boolean;
}

export function LiquidTabBar<T extends string>({
  tabs,
  activeTab,
  panelVisible,
  compact = false,
  onSelectTab,
}: LiquidTabBarProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const lensNodeRef = useRef<HTMLDivElement | null>(null);
  const registerLens = useGlassSurface<HTMLDivElement>('tab-lens', 2, 999, 40);

  const springRef = useRef<SpringState>({
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    vx: 0,
    vy: 0,
    vw: 0,
    vh: 0,
    targetX: 0,
    targetY: 0,
    targetW: 0,
    targetH: 0,
    initialized: false,
  });
  const rafRef = useRef<number | null>(null);

  const setLensRef = (node: HTMLDivElement | null) => {
    lensNodeRef.current = node;
    registerLens(node);
  };

  useLayoutEffect(() => {
    const activeIdx = tabs.findIndex((t) => t.id === activeTab);
    const activeEl = tabRefs.current[activeIdx];
    const lensEl = lensNodeRef.current;
    if (!activeEl || !lensEl) return;

    const motionReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const s = springRef.current;

    const measureAndSetTarget = () => {
      s.targetX = activeEl.offsetLeft;
      s.targetY = activeEl.offsetTop;
      s.targetW = activeEl.offsetWidth;
      s.targetH = activeEl.offsetHeight;

      if (!s.initialized || motionReduced) {
        s.x = s.targetX;
        s.y = s.targetY;
        s.w = s.targetW;
        s.h = s.targetH;
        s.vx = 0;
        s.vy = 0;
        s.vw = 0;
        s.vh = 0;
        s.initialized = true;
        lensEl.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) scaleX(1)`;
        lensEl.style.width = `${s.w}px`;
        lensEl.style.height = `${s.h}px`;
        lensEl.dataset.glassStretch = '0';
        return;
      }

      if (rafRef.current !== null) return;
      let prevTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - prevTime) / 1000));
        prevTime = now;

        const stiffness = 340;
        const damping = 28;

        const ax = (s.targetX - s.x) * stiffness - s.vx * damping;
        const ay = (s.targetY - s.y) * stiffness - s.vy * damping;
        const aw = (s.targetW - s.w) * stiffness - s.vw * damping;
        const ah = (s.targetH - s.h) * stiffness - s.vh * damping;

        s.vx += ax * dt;
        s.vy += ay * dt;
        s.vw += aw * dt;
        s.vh += ah * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.w += s.vw * dt;
        s.h += s.vh * dt;

        const stretchNorm = Math.min(1, Math.abs(s.vx) / 900);
        const scaleX = 1 + stretchNorm * 0.035;

        lensEl.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) scaleX(${scaleX.toFixed(4)})`;
        lensEl.style.width = `${Math.max(1, s.w).toFixed(2)}px`;
        lensEl.style.height = `${Math.max(1, s.h).toFixed(2)}px`;
        lensEl.dataset.glassStretch = stretchNorm.toFixed(3);

        const settled =
          Math.abs(s.targetX - s.x) < 0.25 &&
          Math.abs(s.targetY - s.y) < 0.25 &&
          Math.abs(s.targetW - s.w) < 0.25 &&
          Math.abs(s.targetH - s.h) < 0.25 &&
          Math.abs(s.vx) < 1 &&
          Math.abs(s.vy) < 1 &&
          Math.abs(s.vw) < 1 &&
          Math.abs(s.vh) < 1;

        if (settled) {
          s.x = s.targetX;
          s.y = s.targetY;
          s.w = s.targetW;
          s.h = s.targetH;
          s.vx = 0;
          s.vy = 0;
          s.vw = 0;
          s.vh = 0;
          lensEl.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) scaleX(1)`;
          lensEl.style.width = `${s.w}px`;
          lensEl.style.height = `${s.h}px`;
          lensEl.dataset.glassStretch = '0';
          rafRef.current = null;
          return;
        }
        rafRef.current = window.requestAnimationFrame(step);
      };

      rafRef.current = window.requestAnimationFrame(step);
    };

    measureAndSetTarget();

    const observer = new ResizeObserver(measureAndSetTarget);
    if (trackRef.current) observer.observe(trackRef.current);
    observer.observe(activeEl);

    return () => {
      observer.disconnect();
    };
  }, [activeTab, tabs]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    if (nextIdx >= 0) {
      e.preventDefault();
      onSelectTab(tabs[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  }

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="Just Trace sections"
      className={[
        'relative inline-flex flex-wrap gap-1 rounded-full border border-[var(--color-border-subtle)] bg-[var(--glass-track-bg)] p-1',
        compact ? 'mb-2.5' : 'mb-4',
      ].join(' ')}
    >
      <div
        ref={setLensRef}
        aria-hidden="true"
        className="jt-glass-lens pointer-events-none absolute left-0 top-0 rounded-full will-change-transform"
      />
      {tabs.map((tab, idx) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            role="tab"
            type="button"
            id={`tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`panel-${tab.id}`}
            tabIndex={panelVisible ? (selected ? 0 : -1) : -1}
            onClick={() => onSelectTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
            className={[
              'relative z-10 rounded-full px-3.5 py-1.5 text-xs transition-colors',
              selected
                ? 'font-semibold text-[var(--color-ink-primary)]'
                : 'font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink-primary)]',
            ].join(' ')}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
