import type { CycleData } from '../types/schema';
import type { ThemeMode } from './theme';
import { diffDays, getDayEffectiveLevel } from './cycleMath';

export interface GalaxyGeometryData {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  phases: Float32Array;
  alphas: Float32Array;
  totalStars: number;
  highlightCount: number;
  activeDaysCount: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ARM_COUNT = 3;
const MAX_RADIUS = 7.4;

function spiralPoint(
  rng: () => number,
  radiusNorm: number,
  armIndex: number,
  spread: number,
  verticalSpread: number
): [number, number, number] {
  const r = 0.25 + Math.pow(radiusNorm, 0.85) * MAX_RADIUS;
  const armAngle = (armIndex / ARM_COUNT) * Math.PI * 2;
  const spinAngle = r * 0.72;
  const scatterAngle = (rng() - 0.5) * spread;
  const angle = armAngle + spinAngle + scatterAngle;
  const radialJitter = (rng() - 0.5) * (0.35 + r * 0.14);
  const finalR = Math.max(0.08, r + radialJitter);
  const y = (rng() - 0.5) * verticalSpread * (1.25 - Math.min(0.85, radiusNorm * 0.7));
  return [Math.cos(angle) * finalR, y, Math.sin(angle) * finalR];
}

export function buildGalaxyStarfield(
  cycle: CycleData,
  today: string,
  theme: ThemeMode = 'dark'
): GalaxyGeometryData {
  const isLight = theme === 'light';
  const pos: number[] = [];
  const col: number[] = [];
  const sizes: number[] = [];
  const phases: number[] = [];
  const alphas: number[] = [];

  const pushStar = (
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    size: number,
    phase: number,
    alpha: number
  ) => {
    pos.push(x, y, z);
    col.push(r, g, b);
    sizes.push(size);
    phases.push(phase);
    alphas.push(alpha);
  };

  // 1. Quiet distant background field.
  const bgRng = mulberry32(hashString(cycle.cycleId) ^ 0x9e3779b9);
  for (let i = 0; i < 650; i++) {
    const u = bgRng();
    const v = bgRng();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const dist = 20 + bgRng() * 26;
    const x = dist * Math.sin(phi) * Math.cos(theta);
    const y = dist * Math.cos(phi);
    const z = dist * Math.sin(phi) * Math.sin(theta);
    if (isLight) {
      const shade = 0.48 + bgRng() * 0.16;
      pushStar(x, y, z, shade, shade, shade, 0.8 + bgRng() * 1.1, 0, 0.22 + bgRng() * 0.16);
    } else {
      const t = 0.65 + bgRng() * 0.27;
      pushStar(x, y, z, t, t, t, 0.8 + bgRng() * 1.1, 0, 0.22 + bgRng() * 0.24);
    }
  }

  // 2. Always-present monochrome core and base spiral dust so Day 1 feels quietly alive.
  const coreRng = mulberry32(hashString(cycle.startDate) ^ 0x517cc1b7);
  if (isLight) {
    pushStar(0, 0, 0, 0.14, 0.14, 0.16, 12.0, 0, 0.22);
  } else {
    pushStar(0, 0, 0, 0.96, 0.96, 0.98, 13.0, 0, 0.24);
  }
  for (let i = 0; i < 480; i++) {
    const isCore = i < 200;
    const radiusNorm = isCore ? Math.pow(coreRng(), 2.2) * 0.24 : 0.08 + coreRng() * 0.88;
    const arm = i % ARM_COUNT;
    const [x, y, z] = spiralPoint(
      coreRng,
      radiusNorm,
      arm,
      isCore ? 2.4 : 0.78,
      isCore ? 0.55 : 0.4
    );
    if (isLight) {
      if (isCore) {
        const s = 0.14 + coreRng() * 0.1;
        pushStar(x, y, z, s, s, s, 1.5 + coreRng() * 1.9, 0, 0.34 + coreRng() * 0.24);
      } else {
        const s = 0.5 + coreRng() * 0.14;
        pushStar(x, y, z, s, s, s, 1.0 + coreRng() * 1.3, 0, 0.2 + coreRng() * 0.18);
      }
    } else if (isCore) {
      const s = 0.86 + coreRng() * 0.12;
      pushStar(x, y, z, s, s, s, 1.7 + coreRng() * 2.1, 0, 0.34 + coreRng() * 0.28);
    } else {
      const s = 0.38 + coreRng() * 0.26;
      pushStar(x, y, z, s, s, s, 1.1 + coreRng() * 1.4, 0, 0.18 + coreRng() * 0.18);
    }
  }

  // 3. Data-driven stars mapped directly to CycleData days, levels, traces, and highlights.
  const totalDays = Math.max(1, diffDays(cycle.startDate, cycle.endDate) + 1);
  const dates = Object.keys(cycle.days).sort();
  let activeDaysCount = 0;
  let highlightCount = 0;

  for (const date of dates) {
    if (date > today) continue;
    const record = cycle.days[date];
    const level = getDayEffectiveLevel(record, null);
    if (level === 0 && record.traces.length === 0) continue;

    activeDaysCount += 1;
    const dayOffset = Math.max(0, Math.min(totalDays - 1, diffDays(cycle.startDate, date)));
    const radiusNorm = 0.08 + (dayOffset / totalDays) * 0.9;
    const dayRng = mulberry32(hashString(date));
    const baseArm = dayOffset % ARM_COUNT;

    const baseStars = level === 1 ? 14 : level === 2 ? 26 : 40;
    const traceBonus = Math.min(40, record.traces.length * 8);
    const count = baseStars + traceBonus;

    for (let s = 0; s < count; s++) {
      const arm = (baseArm + (s % 5 === 0 ? 1 : 0)) % ARM_COUNT;
      const spread = level === 1 ? 0.75 : level === 2 ? 0.55 : 0.42;
      const [x, y, z] = spiralPoint(dayRng, radiusNorm, arm, spread, 0.48);

      if (level === 1) {
        if (isLight) {
          const v = 0.5 + dayRng() * 0.1;
          pushStar(x, y, z, v, v, v, 1.3 + dayRng() * 1.2, 0, 0.45 + dayRng() * 0.23);
        } else {
          const v = 0.36 + dayRng() * 0.1;
          pushStar(x, y, z, v, v, v, 1.4 + dayRng() * 1.4, 0, 0.42 + dayRng() * 0.25);
        }
      } else if (level === 2) {
        if (isLight) {
          const v = 0.26 + dayRng() * 0.1;
          pushStar(x, y, z, v, v, v, 1.6 + dayRng() * 1.6, 0, 0.58 + dayRng() * 0.24);
        } else {
          const v = 0.68 + dayRng() * 0.14;
          pushStar(x, y, z, v, v, v, 1.7 + dayRng() * 1.8, 0, 0.55 + dayRng() * 0.28);
        }
      } else {
        const isNebula = s % 9 === 0;
        if (isLight) {
          if (isNebula) {
            pushStar(x, y, z, 0.28, 0.28, 0.3, 4.4 + dayRng() * 2.8, 0, 0.09 + dayRng() * 0.07);
          } else {
            const v = 0.04 + dayRng() * 0.06;
            pushStar(x, y, z, v, v, v, 1.8 + dayRng() * 1.9, 0, 0.78 + dayRng() * 0.18);
          }
        } else if (isNebula) {
          pushStar(x, y, z, 0.74, 0.74, 0.78, 5.0 + dayRng() * 3.2, 0, 0.1 + dayRng() * 0.08);
        } else {
          const v = 0.95 + dayRng() * 0.05;
          pushStar(x, y, z, v, v, v, 2.0 + dayRng() * 2.2, 0, 0.72 + dayRng() * 0.26);
        }
      }
    }

    // 4. Highlights (pinned traces) spawn pulsing monochrome pulsar nodes.
    for (const trace of record.traces) {
      if (!trace.highlighted) continue;
      highlightCount += 1;
      const hlRng = mulberry32(hashString(trace.id));
      const [hx, hy, hz] = spiralPoint(hlRng, radiusNorm, baseArm, 0.25, 0.22);
      const phase = 1.0 + hlRng() * Math.PI * 2;
      if (isLight) {
        pushStar(hx, hy, hz, 0.02, 0.02, 0.03, 5.8, phase, 0.96);
        pushStar(hx, hy, hz, 0.28, 0.28, 0.32, 9.6, phase, 0.26);
      } else {
        pushStar(hx, hy, hz, 1.0, 1.0, 1.0, 6.2, phase, 0.98);
        pushStar(hx, hy, hz, 0.85, 0.85, 0.88, 10.5, phase, 0.32);
      }
    }
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    sizes: new Float32Array(sizes),
    phases: new Float32Array(phases),
    alphas: new Float32Array(alphas),
    totalStars: pos.length / 3,
    highlightCount,
    activeDaysCount,
  };
}
