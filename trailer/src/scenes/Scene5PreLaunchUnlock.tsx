import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { SpiralGalaxy } from '../components/SpiralGalaxy';
import { DARK_THEME, FONTS, glassSurfaceStyle } from '../theme';

type Scene5PreLaunchUnlockProps = {
  durationInFrames: number;
};

export const S5_TIMING = {
  tick1Frame: 28,
  tick0Frame: 56,
  flipFrame: 78,
} as const;

export const Scene5PreLaunchUnlock: React.FC<Scene5PreLaunchUnlockProps> = ({
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const { tick1Frame, tick0Frame, flipFrame } = S5_TIMING;

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 175, mass: 0.88 },
  });

  // Countdown tick string: 00:00:02 -> 00:00:01 -> 00:00:00
  const countdownText =
    frame < tick1Frame ? '00:00:02' : frame < tick0Frame ? '00:00:01' : '00:00:00';

  const flipSpring = spring({
    frame: Math.max(0, frame - flipFrame),
    fps,
    config: { damping: 14, stiffness: 165, mass: 0.88 },
  });
  const isUnlocked = frame >= flipFrame;

  // Peek of the monochrome Birthday Unlock modal card right below the pill after flip
  const cardPeek = spring({
    frame: Math.max(0, frame - (flipFrame + 14)),
    fps,
    config: { damping: 16, stiffness: 155, mass: 0.9 },
  });

  // Diagonal shimmer sweep on unlock
  const shimmerProgress = interpolate(frame, [flipFrame, flipFrame + 38], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const shimmerActive = frame >= flipFrame && frame <= flipFrame + 40;

  // Continuous 3D macro tilt & dolly push
  const camScale = interpolate(frame, [0, durationInFrames], [0.94, 1.07], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const camRotX = interpolate(frame, [0, flipFrame, durationInFrames], [14, 5, 2], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const camRotY = interpolate(frame, [0, durationInFrames], [-10, 7], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Dissolve cleanly into Scene 6 starlight dust
  const exitCollapse = interpolate(frame, [durationInFrames - 18, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.cubic),
  });

  const unlockPulse = interpolate(frame, [flipFrame, flipFrame + 36], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const unlockGlow = isUnlocked ? Math.sin(unlockPulse * Math.PI) : 0;

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        transformStyle: 'preserve-3d',
        opacity: 1 - exitCollapse,
        filter: exitCollapse > 0.05 ? `blur(${exitCollapse * 10}px)` : undefined,
      }}
    >
      <SpiralGalaxy mode="dark" starCount={220} rotationSpeed={0.0042} opacity={0.38} />

      {/* Volumetric silver unlock halo */}
      <div
        style={{
          position: 'absolute',
          width: 720,
          height: 380,
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(255,255,255,0.24) 0%, rgba(255,255,255,0.06) 40%, rgba(5,5,6,0) 72%)',
          opacity: 0.42 + unlockGlow * 0.58,
          transform: `scale(${0.95 + unlockPulse * 0.24})`,
          filter: 'blur(24px)',
          pointerEvents: 'none',
        }}
      />

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 22,
          transform: `translateY(${interpolate(enter, [0, 1], [32, 0]) - cardPeek * 18}px) scale(${camScale * interpolate(enter, [0, 1], [0.88, 1])}) rotateX(${camRotX}deg) rotateY(${camRotY}deg)`,
          transformStyle: 'preserve-3d',
          opacity: enter,
        }}
      >
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 14,
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: DARK_THEME.textMuted,
          }}
        >
          Pre-Launch Gate · Local Clock
        </span>

        {/* Macro Countdown -> Unlocked Pill */}
        <div style={{ position: 'relative' }}>
          {unlockGlow > 0.01 && (
            <div
              style={{
                position: 'absolute',
                inset: -5,
                borderRadius: 999,
                border: `1.5px solid rgba(255,255,255,${unlockGlow * 0.78})`,
                transform: `scale(${1 + unlockPulse * 0.09}, ${1 + unlockPulse * 0.36})`,
                pointerEvents: 'none',
              }}
            />
          )}

          <div
            style={{
              ...glassSurfaceStyle(999, true, 'dark'),
              width: 680,
              height: 112,
              padding: '0 30px',
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            {shimmerActive && (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  width: 240,
                  left: interpolate(shimmerProgress, [0, 1], [-240, 720]),
                  background:
                    'linear-gradient(90deg, transparent, rgba(255,255,255,0.36), transparent)',
                  transform: 'skewX(-20deg)',
                  pointerEvents: 'none',
                }}
              />
            )}

            {/* Lock -> Unlocked badge */}
            <div
              style={{
                width: 54,
                height: 54,
                borderRadius: '50%',
                backgroundColor: isUnlocked ? '#FAFAFA' : 'rgba(255,255,255,0.07)',
                border: `1px solid ${isUnlocked ? '#FFFFFF' : DARK_THEME.glassBorder}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: isUnlocked ? '0 0 28px rgba(255,255,255,0.65)' : undefined,
                transform: `scale(${1 + unlockGlow * 0.14})`,
                flexShrink: 0,
              }}
            >
              {isUnlocked ? (
                <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
                  <rect x="5" y="11" width="14" height="9" rx="2.5" stroke="#050506" strokeWidth="2" />
                  <path
                    d="M8 11V7.5C8 5.29 9.79 3.5 12 3.5C13.85 3.5 15.4 4.76 15.86 6.46"
                    stroke="#050506"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
                  <rect x="5" y="11" width="14" height="9" rx="2.5" stroke="#FAFAFA" strokeWidth="1.9" />
                  <path
                    d="M8 11V7.5C8 5.29 9.79 3.5 12 3.5C14.21 3.5 16 5.29 16 7.5V11"
                    stroke="#FAFAFA"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </div>

            {/* Flipping Slot: "2026-12-26 · 00:00:02..00" -> "2026-12-26 · Unlocked" */}
            <div
              style={{
                position: 'relative',
                flex: 1,
                height: 62,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  fontFamily: FONTS.mono,
                  fontSize: 30,
                  fontWeight: 500,
                  letterSpacing: '-0.02em',
                  fontVariantNumeric: 'tabular-nums',
                  color: DARK_THEME.textPrimary,
                  transform: `translateY(${interpolate(flipSpring, [0, 1], [0, -64])}px)`,
                  opacity: interpolate(flipSpring, [0, 0.55], [1, 0], { extrapolateRight: 'clamp' }),
                }}
              >
                <span>2026-12-26</span>
                <span style={{ color: DARK_THEME.textMuted }}>·</span>
                <span style={{ color: DARK_THEME.textSecondary }}>{countdownText}</span>
              </div>

              <div
                style={{
                  position: 'absolute',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  transform: `translateY(${interpolate(flipSpring, [0, 1], [64, 0])}px)`,
                  opacity: interpolate(flipSpring, [0.35, 1], [0, 1], { extrapolateLeft: 'clamp' }),
                }}
              >
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 23,
                    color: DARK_THEME.textSecondary,
                  }}
                >
                  2026-12-26
                </span>
                <span style={{ color: DARK_THEME.textMuted, fontSize: 22 }}>·</span>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: 600,
                    letterSpacing: '-0.03em',
                    color: '#FFFFFF',
                    textShadow: '0 0 26px rgba(255,255,255,0.48)',
                  }}
                >
                  Unlocked
                </span>
              </div>
            </div>

            <div
              style={{
                width: 13,
                height: 13,
                borderRadius: '50%',
                backgroundColor: isUnlocked ? '#FFFFFF' : 'rgba(255,255,255,0.22)',
                boxShadow: isUnlocked ? '0 0 18px #FFFFFF' : undefined,
                marginRight: 6,
                flexShrink: 0,
              }}
            />
          </div>
        </div>

        {/* Clean Peek of Monochrome Birthday Unlock Card */}
        {frame >= flipFrame + 10 && (
          <div
            style={{
              ...glassSurfaceStyle(24, true, 'dark'),
              width: 560,
              padding: '22px 26px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 18,
              opacity: cardPeek,
              transform: `translateY(${interpolate(cardPeek, [0, 1], [28, 0])}px) scale(${interpolate(cardPeek, [0, 1], [0.94, 1])})`,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span
                style={{
                  fontSize: 20,
                  fontWeight: 600,
                  letterSpacing: '-0.02em',
                  color: '#FFFFFF',
                }}
              >
                Officially unlocked.
              </span>
              <span style={{ fontSize: 13.5, color: DARK_THEME.textSecondary }}>
                Happy birthday efter, your app is ready to trace.
              </span>
            </div>

            <div
              style={{
                padding: '10px 18px',
                borderRadius: 999,
                backgroundColor: '#FAFAFA',
                color: '#09090B',
                fontSize: 13.5,
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              Start Tracing
            </div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
