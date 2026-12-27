import React, { useMemo } from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { FONTS, getPalette, glassSurfaceStyle, type ThemeMode } from '../theme';

const seeded = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

const SPARKLINE_VALUES = [18, 26, 22, 38, 44, 41, 58, 53, 66, 72, 68, 84, 89, 96];
const HEATMAP_COLS = 18;
const HEATMAP_ROWS = 7;

export const HOVER_CELL = { col: 14, row: 2 } as const;

type OverviewPanelProps = {
  mode?: ThemeMode;
  animateStart?: number;
  hoverProgress?: number;
  staticFull?: boolean;
};

export const OverviewPanel: React.FC<OverviewPanelProps> = ({
  mode = 'dark',
  animateStart = 0,
  hoverProgress = 0,
  staticFull = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = getPalette(mode);
  const localFrame = Math.max(0, frame - animateStart);

  const heatmapCells = useMemo(() => {
    const cells: { col: number; row: number; level: number; isToday: boolean }[] = [];
    for (let col = 0; col < HEATMAP_COLS; col++) {
      for (let row = 0; row < HEATMAP_ROWS; row++) {
        const idx = col * HEATMAP_ROWS + row;
        const isToday = col === HEATMAP_COLS - 1 && row === 4;
        const isFuture = col === HEATMAP_COLS - 1 && row > 4;
        if (isFuture) {
          cells.push({ col, row, level: -1, isToday: false });
          continue;
        }
        const isTargetHover = col === HOVER_CELL.col && row === HOVER_CELL.row;
        const trend = col / HEATMAP_COLS;
        const r = seeded(idx * 3.17 + 19);
        let level = 0;
        if (isToday || isTargetHover) {
          level = 3;
        } else if (r < 0.17 - trend * 0.09) {
          level = 0;
        } else if (r < 0.43 - trend * 0.14) {
          level = 1;
        } else if (r < 0.72 - trend * 0.1) {
          level = 2;
        } else {
          level = 3;
        }
        cells.push({ col, row, level, isToday });
      }
    }
    return cells;
  }, []);

  const cellColor = (level: number) => {
    if (level < 0) return mode === 'light' ? 'rgba(9,9,11,0.03)' : 'rgba(255,255,255,0.02)';
    if (level === 0) return p.level0;
    if (level === 1) return p.level1;
    if (level === 2) return p.level2;
    return p.level3;
  };

  // Consistency Ring sweep to 94%
  const ringRadius = 21;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringFill = staticFull
    ? 0.94
    : interpolate(localFrame, [6, 82], [0, 0.94], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.out(Easing.cubic),
      });

  // 14-day SVG sparkline draw
  const sparkW = 290;
  const sparkH = 54;
  const sparkPoints = useMemo(() => {
    return SPARKLINE_VALUES.map((val, i) => ({
      x: (i / (SPARKLINE_VALUES.length - 1)) * sparkW,
      y: sparkH - 6 - (val / 100) * (sparkH - 14),
    }));
  }, []);

  const sparkLinePath = useMemo(
    () => sparkPoints.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' '),
    [sparkPoints]
  );
  const sparkAreaPath = `${sparkLinePath} L ${sparkW} ${sparkH} L 0 ${sparkH} Z`;
  const sparkDraw = staticFull
    ? 1
    : interpolate(localFrame, [12, 92], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      });
  const approxPathLen = 380;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'relative' }}>
      {/* Top 3-column bento metrics row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '0.88fr 1fr 1.35fr',
          gap: 12,
        }}
      >
        {/* Active Days + Streak tile */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            backgroundColor: p.glassFillSoft,
            border: `1px solid ${p.glassBorderSoft}`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <span
            style={{
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.09em',
              color: p.textMuted,
            }}
          >
            Active Days
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span
              style={{
                fontSize: 30,
                fontWeight: 600,
                letterSpacing: '-0.03em',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              284
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 11, color: p.textSecondary }}>
              / 358
            </span>
          </div>
          <span style={{ fontFamily: FONTS.mono, fontSize: 11, color: p.textMuted }}>
            14d current streak
          </span>
        </div>

        {/* Consistency Ring Card */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            backgroundColor: p.glassFillSoft,
            border: `1px solid ${p.glassBorderSoft}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span
              style={{
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                color: p.textMuted,
              }}
            >
              Consistency
            </span>
            <span
              style={{
                fontSize: 30,
                fontWeight: 600,
                letterSpacing: '-0.03em',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {Math.round(ringFill * 100)}%
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 11, color: p.textSecondary }}>
              #shipping top tag
            </span>
          </div>
          <svg width="54" height="54" viewBox="0 0 54 54">
            <circle
              cx="27"
              cy="27"
              r={ringRadius}
              fill="none"
              stroke={p.glassBorder}
              strokeWidth="4.5"
            />
            <circle
              cx="27"
              cy="27"
              r={ringRadius}
              fill="none"
              stroke={p.accent}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={ringCirc}
              strokeDashoffset={ringCirc * (1 - ringFill)}
              transform="rotate(-90 27 27)"
            />
          </svg>
        </div>

        {/* 14-Day Momentum Sparkline Card */}
        <div
          style={{
            padding: '14px 16px',
            borderRadius: 16,
            backgroundColor: p.glassFillSoft,
            border: `1px solid ${p.glassBorderSoft}`,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                color: p.textMuted,
              }}
            >
              Total Traces · 14d
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 12, color: p.textPrimary }}>
              312 traces
            </span>
          </div>
          <svg
            width="100%"
            height={sparkH}
            viewBox={`0 0 ${sparkW} ${sparkH}`}
            style={{ overflow: 'visible' }}
          >
            <defs>
              <linearGradient id={`ovSpark_${mode}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={p.accent} stopOpacity={mode === 'light' ? '0.18' : '0.24'} />
                <stop offset="100%" stopColor={p.accent} stopOpacity="0" />
              </linearGradient>
              <clipPath id={`ovSparkClip_${mode}`}>
                <rect x="0" y="0" width={sparkW * sparkDraw + 6} height={sparkH + 10} />
              </clipPath>
            </defs>
            <path d={sparkAreaPath} fill={`url(#ovSpark_${mode})`} clipPath={`url(#ovSparkClip_${mode})`} />
            <path
              d={sparkLinePath}
              fill="none"
              stroke={p.accent}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={approxPathLen}
              strokeDashoffset={approxPathLen * (1 - sparkDraw)}
            />
            {sparkDraw > 0.9 && (
              <circle
                cx={sparkPoints[sparkPoints.length - 1].x}
                cy={sparkPoints[sparkPoints.length - 1].y}
                r={3.5}
                fill={p.accent}
              />
            )}
          </svg>
        </div>
      </div>

      {/* Monochrome Heatmap Panel with Diagonal Illumination Wave + Tooltip */}
      <div
        style={{
          padding: '13px 16px',
          borderRadius: 16,
          backgroundColor: p.glassFillSoft,
          border: `1px solid ${p.glassBorderSoft}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              fontSize: 11.5,
              textTransform: 'uppercase',
              letterSpacing: '0.09em',
              color: p.textMuted,
            }}
          >
            2026 Activity Heatmap
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11, color: p.textMuted }}>Empty</span>
            {[0, 1, 2, 3].map((lvl) => (
              <span
                key={lvl}
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 3,
                  backgroundColor: cellColor(lvl),
                  border: `1px solid ${p.glassBorderSoft}`,
                }}
              />
            ))}
            <span style={{ fontSize: 11, color: p.textSecondary }}>Optimal</span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${HEATMAP_COLS}, 1fr)`,
            gridTemplateRows: `repeat(${HEATMAP_ROWS}, 18px)`,
            gridAutoFlow: 'column',
            gap: 5,
            position: 'relative',
          }}
        >
          {heatmapCells.map((cell, idx) => {
            const waveDelay = (cell.col * 1.9 + cell.row * 1.4);
            const reveal = staticFull
              ? 1
              : spring({
                  frame: Math.max(0, localFrame - waveDelay),
                  fps,
                  config: { damping: 17, stiffness: 230, mass: 0.6 },
                });
            const isLit = staticFull || localFrame >= waveDelay;
            const isHovered =
              hoverProgress > 0.05 &&
              cell.col === HOVER_CELL.col &&
              cell.row === HOVER_CELL.row;

            return (
              <div
                key={idx}
                style={{
                  borderRadius: 5,
                  backgroundColor: isLit ? cellColor(cell.level) : p.level0,
                  transform: `scale(${
                    isHovered
                      ? 1 + hoverProgress * 0.22
                      : isLit
                        ? interpolate(reveal, [0, 1], [0.55, 1])
                        : 0.86
                  })`,
                  opacity: isLit ? 1 : 0.35,
                  boxShadow: isHovered
                    ? `0 0 0 2px ${p.accent}, 0 0 22px rgba(255,255,255,0.85)`
                    : cell.isToday
                      ? `0 0 0 1.5px ${p.accent}, 0 0 14px rgba(255,255,255,0.55)`
                      : undefined,
                }}
              />
            );
          })}
        </div>

        {/* Crisp Liquid Glass Hover Tooltip anchored over HOVER_CELL */}
        {hoverProgress > 0.02 && (
          <div
            style={{
              ...glassSurfaceStyle(12, true, mode),
              position: 'absolute',
              right: 88,
              top: 32,
              padding: '8px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              opacity: hoverProgress,
              transform: `translateY(${interpolate(hoverProgress, [0, 1], [8, 0])}px) scale(${interpolate(hoverProgress, [0, 1], [0.92, 1])})`,
              zIndex: 20,
              whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                backgroundColor: p.accent,
                boxShadow: mode === 'dark' ? '0 0 12px #FFFFFF' : undefined,
              }}
            />
            <span style={{ fontFamily: FONTS.mono, fontSize: 12.5, fontWeight: 600, color: p.textPrimary }}>
              Dec 24
            </span>
            <span style={{ color: p.textMuted }}>·</span>
            <span style={{ fontSize: 12.5, fontWeight: 500, color: p.textPrimary }}>Level 3</span>
            <span style={{ color: p.textMuted }}>·</span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 12, color: p.textSecondary }}>
              4 traces
            </span>
          </div>
        )}
      </div>

        {/* Compact Insights Strip (Level Distribution + Weekday Rhythm) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.15fr 1fr',
          gap: 12,
        }}
      >
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 14,
            backgroundColor: p.glassFillSoft,
            border: `1px solid ${p.glassBorderSoft}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: p.textMuted }}>
            <span style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Level Distribution
            </span>
            <span style={{ fontFamily: FONTS.mono, color: p.textSecondary }}>
              L3 48% · L2 34% · L1 18%
            </span>
          </div>
          <div
            style={{
              height: 8,
              borderRadius: 999,
              overflow: 'hidden',
              display: 'flex',
              gap: 3,
            }}
          >
            <div style={{ width: '18%', backgroundColor: p.level1, borderRadius: 999 }} />
            <div style={{ width: '34%', backgroundColor: p.level2, borderRadius: 999 }} />
            <div style={{ width: '48%', backgroundColor: p.level3, borderRadius: 999 }} />
          </div>
        </div>

        <div
          style={{
            padding: '12px 16px',
            borderRadius: 14,
            backgroundColor: p.glassFillSoft,
            border: `1px solid ${p.glassBorderSoft}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span
              style={{
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: p.textMuted,
              }}
            >
              Weekday Rhythm
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 11, color: p.textSecondary }}>
              Peak: Thu
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 28 }}>
            {[42, 68, 78, 84, 100, 74, 52].map((pct, i) => (
              <div
                key={i}
                style={{
                  width: 8,
                  height: `${pct}%`,
                  borderRadius: 3,
                  backgroundColor: i === 4 ? p.level3 : p.level2,
                  opacity: i === 4 ? 1 : 0.55,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// Accurate December 2026 Monochrome Calendar Panel (Dec 1, 2026 is Tuesday)
export const CalendarPanel: React.FC<{ mode?: ThemeMode }> = ({ mode = 'dark' }) => {
  const p = getPalette(mode);
  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const days = useMemo(() => {
    const out: { day: number | null; level: number; isToday: boolean; isFuture: boolean; star: boolean }[] = [];
    // Leading blanks: Sun, Mon
    out.push({ day: null, level: 0, isToday: false, isFuture: false, star: false });
    out.push({ day: null, level: 0, isToday: false, isFuture: false, star: false });
    for (let d = 1; d <= 31; d++) {
      const isToday = d === 24;
      const isFuture = d > 24;
      const r = seeded(d * 7.13 + 5);
      const level = isFuture ? 0 : isToday ? 3 : r > 0.62 ? 3 : r > 0.34 ? 2 : r > 0.14 ? 1 : 0;
      const star = d === 7 || d === 16 || d === 24;
      out.push({ day: d, level, isToday, isFuture, star });
    }
    return out;
  }, []);

  const levelBg = (level: number, isFuture: boolean) => {
    if (isFuture) return 'transparent';
    if (level === 3) return mode === 'light' ? 'rgba(9,9,11,0.12)' : 'rgba(255,255,255,0.16)';
    if (level === 2) return mode === 'light' ? 'rgba(9,9,11,0.06)' : 'rgba(255,255,255,0.08)';
    if (level === 1) return mode === 'light' ? 'rgba(9,9,11,0.03)' : 'rgba(255,255,255,0.04)';
    return 'transparent';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Calendar Header Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.025em' }}>
            December 2026
          </span>
          <span style={{ fontFamily: FONTS.mono, fontSize: 12, color: p.textMuted }}>
            21 / 24 active days
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              border: `1px solid ${p.glassBorder}`,
              backgroundColor: p.glassFillActive,
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            Month
          </div>
          <div
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              border: `1px solid ${p.glassBorderSoft}`,
              fontSize: 12,
              color: p.textMuted,
            }}
          >
            Year 4×3
          </div>
        </div>
      </div>

      {/* Weekday headers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8 }}>
        {weekdays.map((wd, idx) => (
          <div
            key={wd}
            style={{
              textAlign: 'center',
              fontFamily: FONTS.mono,
              fontSize: 11,
              letterSpacing: '0.1em',
              color: idx === 0 || idx === 6 ? p.textMuted : p.textSecondary,
            }}
          >
            {wd}
          </div>
        ))}
      </div>

      {/* Monthly Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8 }}>
        {days.map((item, idx) => {
          if (item.day === null) {
            return <div key={idx} style={{ height: 58 }} />;
          }
          return (
            <div
              key={idx}
              style={{
                height: 58,
                borderRadius: 13,
                padding: '8px 10px',
                border: item.isToday
                  ? `1.5px solid ${p.accent}`
                  : `1px solid ${p.glassBorderSoft}`,
                backgroundColor: levelBg(item.level, item.isFuture),
                opacity: item.isFuture ? 0.32 : 1,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: item.isToday
                  ? mode === 'dark'
                    ? '0 0 20px rgba(255,255,255,0.22)'
                    : '0 0 0 2px rgba(9,9,11,0.08)'
                  : undefined,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 13,
                    fontWeight: item.isToday ? 700 : 500,
                    color: item.isToday ? p.textPrimary : p.textSecondary,
                  }}
                >
                  {item.day}
                </span>
                {item.star && (
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      backgroundColor: p.accent,
                    }}
                  />
                )}
              </div>
              {!item.isFuture && item.level > 0 && (
                <div style={{ display: 'flex', gap: 3 }}>
                  {Array.from({ length: item.level }).map((_, k) => (
                    <span
                      key={k}
                      style={{
                        width: 12,
                        height: 3.5,
                        borderRadius: 99,
                        backgroundColor: item.level === 3 ? p.level3 : p.level2,
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// Annual Recap / Wrapped Persona Panel ("The Quiet Builder" + 2x PNG badge)
export const RecapPanel: React.FC<{ mode?: ThemeMode }> = ({ mode = 'dark' }) => {
  const p = getPalette(mode);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Hero Annual Persona Card */}
      <div
        style={{
          padding: '26px 28px',
          borderRadius: 20,
          border: `1px solid ${p.glassBorder}`,
          background:
            mode === 'light'
              ? 'linear-gradient(155deg, rgba(9,9,11,0.05) 0%, rgba(9,9,11,0.015) 100%)'
              : 'linear-gradient(155deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.025) 100%)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 11.5,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: p.textMuted,
            }}
          >
            2026 Annual Persona
          </span>
          {/* 2x PNG Export Badge */}
          <div
            style={{
              padding: '6px 13px',
              borderRadius: 999,
              backgroundColor: p.accent,
              color: p.accentInk,
              fontFamily: FONTS.mono,
              fontSize: 11.5,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span>Export 2x PNG</span>
          </div>
        </div>

        <div
          style={{
            fontSize: 40,
            fontWeight: 600,
            letterSpacing: '-0.035em',
            color: p.textPrimary,
            lineHeight: 1.08,
          }}
        >
          The Quiet Builder
        </div>

        <div
          style={{
            fontSize: 15,
            lineHeight: 1.5,
            color: p.textSecondary,
            maxWidth: 620,
          }}
        >
          Consistent daily craft over loud sprints. 284 active days, 312 local traces, and a 94%
          closing streak anchored in deep-focus shipping sessions.
        </div>
      </div>

      {/* Bottom 3 Recap Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        {[
          { label: 'Total Traces', value: '312', sub: '100% local JSON' },
          { label: 'Peak Focus', value: 'Level 3', sub: '48% optimal days' },
          { label: 'Core Memories', value: '29', sub: 'Pinned highlights' },
        ].map((item) => (
          <div
            key={item.label}
            style={{
              padding: '16px 18px',
              borderRadius: 16,
              backgroundColor: p.glassFillSoft,
              border: `1px solid ${p.glassBorderSoft}`,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <span
              style={{
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                color: p.textMuted,
              }}
            >
              {item.label}
            </span>
            <span
              style={{
                fontSize: 26,
                fontWeight: 600,
                letterSpacing: '-0.025em',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {item.value}
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 11, color: p.textSecondary }}>
              {item.sub}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// Reusable FloatingInputBar Liquid Glass Capsule
export const FloatingInputCapsule: React.FC<{
  mode?: ThemeMode;
  text?: string;
  mono?: boolean;
  showCursor?: boolean;
  pulse?: number;
  width?: number | string;
  height?: number;
}> = ({
  mode = 'dark',
  text = '',
  mono = false,
  showCursor = false,
  pulse = 0,
  width = '100%',
  height = 66,
}) => {
  const frame = useCurrentFrame();
  const p = getPalette(mode);
  const caretOpacity = Math.sin(frame * 0.28) > -0.15 ? 1 : 0.2;

  return (
    <div style={{ position: 'relative', width }}>
      {pulse > 0.02 && (
        <div
          style={{
            position: 'absolute',
            inset: -4,
            borderRadius: 999,
            border: `1.5px solid rgba(255,255,255,${pulse * 0.72})`,
            transform: `scale(${1 + (1 - pulse) * 0.04}, ${1 + (1 - pulse) * 0.18})`,
            boxShadow: `0 0 36px rgba(255,255,255,${pulse * 0.35})`,
            pointerEvents: 'none',
          }}
        />
      )}
      <div
        style={{
          ...glassSurfaceStyle(999, true, mode),
          width: '100%',
          height,
          padding: '0 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Left circular + button */}
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            border: `1px solid ${p.glassBorder}`,
            backgroundColor: p.glassFillSoft,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path d="M12 5V19M5 12H19" stroke={p.textPrimary} strokeWidth="2.1" strokeLinecap="round" />
          </svg>
        </div>

        {/* Center text line */}
        <div
          style={{
            flex: 1,
            fontSize: 16.5,
            fontFamily: mono ? FONTS.mono : FONTS.sans,
            color: text ? p.textPrimary : p.textMuted,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {text ? (
            <>
              <span>{text}</span>
              {showCursor && (
                <span
                  style={{
                    display: 'inline-block',
                    width: 2,
                    height: 20,
                    marginLeft: 3,
                    backgroundColor: p.accent,
                    opacity: caretOpacity,
                    boxShadow: mode === 'dark' ? '0 0 10px #FFFFFF' : undefined,
                  }}
                />
              )}
            </>
          ) : (
            <span>Leave a trace today... or type /</span>
          )}
        </div>

        {/* Right actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: `1px solid ${p.glassBorder}`,
              backgroundColor: p.glassFillSoft,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 3L14.8 8.7L21 9.6L16.5 14L17.6 20.2L12 17.2L6.4 20.2L7.5 14L3 9.6L9.2 8.7L12 3Z"
                stroke={p.textSecondary}
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              backgroundColor: p.accent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transform: `scale(${1 + pulse * 0.12})`,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 19V5M12 5L6 11M12 5L18 11"
                stroke={p.accentInk}
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
};
