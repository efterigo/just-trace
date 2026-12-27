import React, { useMemo } from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { DARK_THEME, FONTS } from '../theme';

type Scene6OutroWordmarkProps = {
  durationInFrames: number;
};

const seeded = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

export const Scene6OutroWordmark: React.FC<Scene6OutroWordmarkProps> = ({
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  // Dissolving fine starlight dust drifting gently outward on pure pitch black
  const dust = useMemo(() => {
    return Array.from({ length: 84 }, (_, i) => {
      const angle = seeded(i + 7) * Math.PI * 2;
      const baseDist = 40 + seeded(i + 71) * 340;
      return {
        angle,
        baseDist,
        speed: 0.45 + seeded(i + 151) * 1.1,
        r: 0.8 + seeded(i + 223) * 1.8,
        alpha: 0.14 + seeded(i + 313) * 0.48,
        phase: seeded(i + 401) * Math.PI * 2,
      };
    });
  }, []);

  const titleIn = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 17, stiffness: 145, mass: 0.95 },
  });

  const captionIn = spring({
    frame: Math.max(0, frame - 24),
    fps,
    config: { damping: 18, stiffness: 145, mass: 0.9 },
  });

  const bloomScale = 1 + Math.sin(frame * 0.065) * 0.07;
  const driftScale = interpolate(frame, [0, durationInFrames], [0.96, 1.045], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const fadeOut = interpolate(frame, [durationInFrames - 22, durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.quad),
  });

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#050506',
        opacity: fadeOut,
      }}
    >
      {/* Fine dissolving starlight dust */}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {dust.map((d, idx) => {
          const dist = d.baseDist + frame * d.speed;
          const x = width / 2 + Math.cos(d.angle) * dist;
          const y = height / 2 + Math.sin(d.angle) * dist * 0.72;
          const twinkle = 0.65 + 0.35 * Math.sin(frame * 0.09 + d.phase);
          return (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r={d.r}
              fill="#FFFFFF"
              opacity={d.alpha * twinkle * Math.min(1, frame / 20)}
            />
          );
        })}
      </svg>

      {/* Soft radial silver bloom */}
      <div
        style={{
          position: 'absolute',
          width: 720,
          height: 380,
          borderRadius: '50%',
          transform: `scale(${bloomScale})`,
          background:
            'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.065) 36%, rgba(5,5,6,0) 70%)',
          opacity: titleIn,
          filter: 'blur(26px)',
          pointerEvents: 'none',
        }}
      />

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 20,
          transform: `scale(${driftScale})`,
        }}
      >
        {/* Minimal 3x3 monochrome glyph */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 9px)',
            gap: 4,
            marginBottom: 4,
            opacity: titleIn * 0.94,
            transform: `translateY(${interpolate(titleIn, [0, 1], [16, 0])}px)`,
          }}
        >
          {[0, 0, 0, 0, 0, 1, 0, 1, 2].map((tier, idx) => (
            <span
              key={idx}
              style={{
                width: 9,
                height: 9,
                borderRadius: 2.5,
                backgroundColor:
                  tier === 2
                    ? '#FFFFFF'
                    : tier === 1
                      ? 'rgba(212,212,220,0.45)'
                      : 'rgba(255,255,255,0.14)',
                boxShadow: tier === 2 ? '0 0 14px rgba(255,255,255,0.92)' : undefined,
              }}
            />
          ))}
        </div>

        {/* Crisp white glowing wordmark */}
        <div
          style={{
            fontFamily: FONTS.sans,
            fontSize: 96,
            fontWeight: 600,
            letterSpacing: '-0.045em',
            lineHeight: 1.02,
            color: '#FFFFFF',
            opacity: titleIn,
            transform: `translateY(${interpolate(titleIn, [0, 1], [24, 0])}px)`,
            filter: titleIn < 0.98 ? `blur(${interpolate(titleIn, [0, 1], [10, 0])}px)` : undefined,
            textShadow:
              '0 0 40px rgba(255,255,255,0.36), 0 0 92px rgba(255,255,255,0.18)',
          }}
        >
          Just Trace
        </div>

        {/* Minimal caption */}
        <div
          style={{
            fontFamily: FONTS.mono,
            fontSize: 17.5,
            fontWeight: 400,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            color: DARK_THEME.textSecondary,
            opacity: captionIn,
            transform: `translateY(${interpolate(captionIn, [0, 1], [14, 0])}px)`,
          }}
        >
          v1.0.0 · Local-First · Windows
        </div>
      </div>
    </AbsoluteFill>
  );
};
