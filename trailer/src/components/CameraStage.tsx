import React, { useMemo } from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { DARK_THEME, FONTS } from '../theme';

type CameraStageProps = {
  children: React.ReactNode;
  ambientStrength?: number;
  cameraDrift?: number;
};

const seeded = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

export const CameraStage: React.FC<CameraStageProps> = ({
  children,
  ambientStrength = 1,
  cameraDrift = 1,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  // Continuous silky micro-drift so no frame is ever motionless
  const driftX = Math.sin(frame * 0.017) * 8 * cameraDrift;
  const driftY = Math.cos(frame * 0.013) * 6 * cameraDrift;
  const driftRotX = Math.sin(frame * 0.014) * 0.8 * cameraDrift;
  const driftRotY = Math.cos(frame * 0.011) * 1.1 * cameraDrift;
  const driftScale = 1 + Math.sin(frame * 0.019) * 0.008 * cameraDrift;

  const glowSize = Math.min(width, height) * 1.05;
  const glowPulse = 0.9 + Math.sin(frame * 0.038) * 0.1;

  // Fine drifting background starlight dust across the pitch-black stage
  const dust = useMemo(() => {
    return Array.from({ length: 72 }, (_, i) => ({
      x: seeded(i + 11) * width,
      y: seeded(i + 101) * height,
      r: 0.7 + seeded(i + 211) * 1.5,
      speedX: (seeded(i + 307) - 0.5) * 0.22,
      speedY: -0.08 - seeded(i + 409) * 0.24,
      baseAlpha: 0.09 + seeded(i + 503) * 0.28,
      phase: seeded(i + 613) * Math.PI * 2,
    }));
  }, [width, height]);

  // Subtle film-grain SVG data URI (opacity: 0.03)
  const grainSeed = (frame % 12) + 1;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: DARK_THEME.canvasBg,
        fontFamily: FONTS.sans,
        color: DARK_THEME.textPrimary,
        overflow: 'hidden',
      }}
    >
      {/* Volumetric radial silver ambient glow */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: glowSize,
          height: glowSize,
          transform: `translate(-50%, -50%) translate(${driftX * -1.8}px, ${driftY * -1.8}px) scale(${glowPulse})`,
          background: `radial-gradient(circle, rgba(255,255,255,${0.09 * ambientStrength}) 0%, rgba(255,255,255,${0.032 * ambientStrength}) 34%, rgba(5,5,6,0) 70%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Fine drifting starlight dust */}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {dust.map((p, idx) => {
          const x = ((p.x + frame * p.speedX) % width + width) % width;
          const y = ((p.y + frame * p.speedY) % height + height) % height;
          const twinkle = 0.65 + 0.35 * Math.sin(frame * 0.07 + p.phase);
          return (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r={p.r}
              fill="#FFFFFF"
              opacity={p.baseAlpha * twinkle * ambientStrength}
            />
          );
        })}
      </svg>

      {/* 3D Perspective Camera Stage */}
      <AbsoluteFill
        style={{
          perspective: '1400px',
          perspectiveOrigin: '50% 50%',
        }}
      >
        <AbsoluteFill
          style={{
            transformStyle: 'preserve-3d',
            transform: `translate3d(${driftX}px, ${driftY}px, 0) scale(${driftScale}) rotateX(${driftRotX}deg) rotateY(${driftRotY}deg)`,
          }}
        >
          {children}
        </AbsoluteFill>
      </AbsoluteFill>

      {/* Subtle architectural vignette */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at 50% 50%, transparent 62%, rgba(0,0,0,0.36) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Subtle film-grain overlay (opacity 0.03) */}
      <svg
        width="100%"
        height="100%"
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.03,
          mixBlendMode: 'overlay',
          pointerEvents: 'none',
        }}
      >
        <filter id="jtFilmGrain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.82"
            numOctaves="2"
            seed={grainSeed}
            stitchTiles="stitch"
          />
        </filter>
        <rect width="100%" height="100%" filter="url(#jtFilmGrain)" />
      </svg>
    </AbsoluteFill>
  );
};
