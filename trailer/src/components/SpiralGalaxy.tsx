import React, { useMemo } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import type { ThemeMode } from '../theme';

type SpiralGalaxyProps = {
  mode?: ThemeMode;
  starCount?: number;
  rotationSpeed?: number;
  tilt?: number;
  radiusScale?: number;
  opacity?: number;
  centerOffsetY?: number;
};

type StarPoint = {
  angle: number;
  radius: number;
  zOffset: number;
  size: number;
  brightness: number;
  isHighlight: boolean;
  phase: number;
};

const seeded = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

export const SpiralGalaxy: React.FC<SpiralGalaxyProps> = ({
  mode = 'dark',
  starCount = 440,
  rotationSpeed = 0.0062,
  tilt = 0.54,
  radiusScale = 1,
  opacity = 1,
  centerOffsetY = 0,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const isWide = width > height;

  const stars = useMemo<StarPoint[]>(() => {
    const out: StarPoint[] = [];
    const maxR = (isWide ? 620 : 490) * radiusScale;
    for (let i = 0; i < starCount; i++) {
      const arm = i % 3;
      const rNorm = Math.pow(seeded(i + 1), 0.78);
      const radius = 16 + rNorm * maxR;
      const armAngle = (arm * Math.PI * 2) / 3;
      const spiralTwist = rNorm * 4.35;
      const scatter = (seeded(i + 301) - 0.5) * (0.36 + rNorm * 0.72);
      const isHighlight = i % 29 === 0 && rNorm > 0.14 && rNorm < 0.88;
      out.push({
        angle: armAngle + spiralTwist + scatter,
        radius,
        zOffset: (seeded(i + 601) - 0.5) * (82 + rNorm * 40),
        size: isHighlight ? 2.6 + seeded(i + 901) * 1.4 : 1.0 + seeded(i + 901) * 2.3,
        brightness: 0.24 + (1 - rNorm * 0.52) * 0.76,
        isHighlight,
        phase: seeded(i + 1201) * Math.PI * 2,
      });
    }
    return out;
  }, [isWide, radiusScale, starCount]);

  const cx = width / 2;
  const cy = height / 2 + centerOffsetY;
  const rot = frame * rotationSpeed;
  const starColor = mode === 'light' ? '#09090B' : '#FAFAFA';
  const haloColor = mode === 'light' ? '#18181B' : '#FFFFFF';
  const gradId = `spiralCore_${mode}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{
        position: 'absolute',
        inset: 0,
        opacity,
        transform: 'translateZ(-220px)',
        pointerEvents: 'none',
      }}
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={haloColor} stopOpacity={mode === 'light' ? 0.14 : 0.30} />
          <stop offset="32%" stopColor={haloColor} stopOpacity={mode === 'light' ? 0.05 : 0.10} />
          <stop offset="100%" stopColor={haloColor} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Volumetric central core glow */}
      <ellipse
        cx={cx}
        cy={cy}
        rx={(isWide ? 460 : 370) * radiusScale}
        ry={(isWide ? 240 : 210) * radiusScale}
        fill={`url(#${gradId})`}
      />

      {stars.map((s, idx) => {
        const theta = s.angle + rot;
        const x3 = Math.cos(theta) * s.radius;
        const z3 = Math.sin(theta) * s.radius;
        const y3 = s.zOffset;

        const depth = 940 + z3;
        const persp = 940 / Math.max(240, depth);
        const px = cx + x3 * persp;
        const py = cy + (z3 * tilt + y3) * persp;
        const r = s.size * persp;
        const pulse = 0.74 + Math.sin(frame * 0.1 + s.phase) * 0.26;
        const depthAlpha = Math.max(0.22, Math.min(1, 1.15 - (depth - 450) / 1150));
        const alpha = Math.min(1, s.brightness * pulse * depthAlpha * (s.isHighlight ? 1.15 : 0.85));

        return (
          <g key={idx}>
            {s.isHighlight && (
              <>
                <circle
                  cx={px}
                  cy={py}
                  r={r * (4.2 + Math.sin(frame * 0.12 + s.phase) * 1.0)}
                  fill={haloColor}
                  opacity={alpha * (mode === 'light' ? 0.12 : 0.18)}
                />
                <circle
                  cx={px}
                  cy={py}
                  r={r * 2.1}
                  fill={haloColor}
                  opacity={alpha * (mode === 'light' ? 0.22 : 0.34)}
                />
              </>
            )}
            <circle cx={px} cy={py} r={r} fill={starColor} opacity={alpha} />
          </g>
        );
      })}
    </svg>
  );
};
