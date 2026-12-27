import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { FONTS, getPalette, glassSurfaceStyle, type ThemeMode } from '../theme';

export type TabKey = 'Overview' | 'Calendar' | 'Traces' | 'Recap' | 'Settings';

export const TABS: readonly TabKey[] = ['Overview', 'Calendar', 'Traces', 'Recap', 'Settings'];

type DesktopWindowProps = {
  mode?: ThemeMode;
  activeTabIndex: number;
  tabTransitionProgress?: number;
  previousTabIndex?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
  bodyBlur?: number;
  width?: number;
  height?: number;
  shimmerPeriod?: number;
};

export const TAB_WIDTH = 104;
export const TAB_GAP = 6;

export const DesktopWindow: React.FC<DesktopWindowProps> = ({
  mode = 'dark',
  activeTabIndex,
  tabTransitionProgress = 1,
  previousTabIndex,
  children,
  footer,
  bodyBlur = 0,
  width = 860,
  height = 670,
  shimmerPeriod = 150,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = getPalette(mode);

  // Smooth spring / interpolated pill position for LiquidTabBar lens
  const fromIdx = previousTabIndex !== undefined ? previousTabIndex : activeTabIndex;
  const lensIndex = interpolate(tabTransitionProgress, [0, 1], [fromIdx, activeTabIndex], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const lensX = lensIndex * (TAB_WIDTH + TAB_GAP);

  // Slight horizontal stretch while sliding between tabs (liquid glass droplet feel)
  const slideVelocity = Math.sin(Math.min(1, Math.max(0, tabTransitionProgress)) * Math.PI);
  const lensScaleX = 1 + slideVelocity * 0.14;
  const lensScaleY = 1 - slideVelocity * 0.05;

  // Animated specular rim-light sweep traveling along the 1px window border
  const sweepU = (frame % shimmerPeriod) / shimmerPeriod;
  const sweepX = interpolate(sweepU, [0, 1], [-260, width + 260]);

  // Subtle entrance micro-settle for active indicator
  const dotPulse = 0.78 + 0.22 * Math.sin(frame * 0.11);
  void spring;
  void fps;

  return (
    <div
      style={{
        ...glassSurfaceStyle(28, true, mode),
        width,
        height,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        color: p.textPrimary,
      }}
    >
      {/* Animated specular rim-light sweep along top edge */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: sweepX,
          width: 240,
          height: 2,
          background:
            mode === 'light'
              ? 'linear-gradient(90deg, transparent, rgba(255,255,255,0.95), transparent)'
              : 'linear-gradient(90deg, transparent, rgba(255,255,255,0.68), transparent)',
          pointerEvents: 'none',
          zIndex: 5,
        }}
      />

      {/* Minimalist Top Bar */}
      <div
        style={{
          padding: '18px 24px 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: `1px solid ${p.glassBorderSoft}`,
          filter: bodyBlur > 0.2 ? `blur(${bodyBlur * 0.7}px)` : undefined,
        }}
      >
        {/* Left: 3x3 Just Trace mark + greeting & cycle status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              border: `1px solid ${p.glassBorder}`,
              backgroundColor: p.glassFillSoft,
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 5px)',
              gap: 3,
              padding: 7,
              alignContent: 'center',
              justifyContent: 'center',
            }}
          >
            {[0, 0, 0, 0, 0, 1, 0, 1, 2].map((tier, idx) => (
              <span
                key={idx}
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: 1.5,
                  backgroundColor:
                    tier === 2
                      ? p.accent
                      : tier === 1
                        ? p.level2
                        : p.level1,
                  opacity: tier === 2 ? dotPulse : tier === 1 ? 0.72 : 0.4,
                }}
              />
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span
              style={{
                fontSize: 16,
                fontWeight: 600,
                letterSpacing: '-0.02em',
                color: p.textPrimary,
              }}
            >
              Good evening, efter
            </span>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 11.5,
                color: p.textMuted,
                letterSpacing: '0.02em',
              }}
            >
              Dec 24, 2026 · Day 358 of 2026
            </span>
          </div>
        </div>

        {/* Right: Minimalist monochrome theme & panel pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 999,
              border: `1px solid ${p.glassBorder}`,
              backgroundColor: p.glassFillSoft,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontFamily: FONTS.mono,
              color: p.textSecondary,
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                backgroundColor: p.accent,
              }}
            />
            {mode === 'light' ? 'Light' : 'Dark'}
          </div>
          <div
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 999,
              border: `1px solid ${p.glassBorder}`,
              backgroundColor: p.glassFillSoft,
              display: 'flex',
              alignItems: 'center',
              fontSize: 12,
              color: p.textSecondary,
            }}
          >
            Hide Panel
          </div>
        </div>
      </div>

      {/* Spring-Animated LiquidTabBar */}
      <div
        style={{
          padding: '12px 24px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          filter: bodyBlur > 0.2 ? `blur(${bodyBlur * 0.75}px)` : undefined,
        }}
      >
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: TAB_GAP,
            padding: 4,
            borderRadius: 999,
            border: `1px solid ${p.glassBorder}`,
            backgroundColor: mode === 'light' ? 'rgba(9,9,11,0.045)' : 'rgba(255,255,255,0.035)',
          }}
        >
          {/* Gliding Liquid Glass Lens */}
          <div
            style={{
              position: 'absolute',
              top: 4,
              left: 4,
              width: TAB_WIDTH,
              height: 34,
              borderRadius: 999,
              transform: `translateX(${lensX}px) scale(${lensScaleX}, ${lensScaleY})`,
              background:
                mode === 'light'
                  ? 'linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(238,238,243,0.92) 100%)'
                  : 'linear-gradient(180deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.08) 100%)',
              border:
                mode === 'light'
                  ? '1px solid rgba(9,9,11,0.12)'
                  : '1px solid rgba(255,255,255,0.28)',
              boxShadow:
                mode === 'light'
                  ? '0 4px 14px rgba(9,9,11,0.09), inset 0 1px 0 #FFFFFF'
                  : '0 6px 20px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.42)',
            }}
          />

          {TABS.map((tab, idx) => {
            const isActive = Math.round(lensIndex) === idx;
            return (
              <div
                key={tab}
                style={{
                  position: 'relative',
                  zIndex: 2,
                  width: TAB_WIDTH,
                  height: 34,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 13.5,
                  fontWeight: isActive ? 600 : 500,
                  letterSpacing: '-0.01em',
                  color: isActive ? p.textPrimary : p.textMuted,
                }}
              >
                {tab}
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Content Area (supports depth-of-field blur during macro bottom shots) */}
      <div
        style={{
          flex: 1,
          padding: '6px 24px 16px',
          position: 'relative',
          overflow: 'hidden',
          filter: bodyBlur > 0.2 ? `blur(${bodyBlur}px)` : undefined,
        }}
      >
        {children}
      </div>

      {/* Optional Footer / FloatingInputBar Slot (always crisp during macro shots) */}
      {footer && (
        <div
          style={{
            padding: '0 24px 20px',
            position: 'relative',
            zIndex: 10,
          }}
        >
          {footer}
        </div>
      )}
    </div>
  );
};
