import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONTS } from '../theme';

type KineticTextProps = {
  text: string;
  startFrame: number;
  exitFrame?: number;
  wordStagger?: number;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  mono?: boolean;
  letterSpacing?: string;
};

export const KineticText: React.FC<KineticTextProps> = ({
  text,
  startFrame,
  exitFrame,
  wordStagger = 5,
  fontSize = 48,
  fontWeight = 500,
  color = COLORS.textPrimary,
  mono = false,
  letterSpacing = '-0.03em',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(' ');

  const exitProgress =
    exitFrame !== undefined
      ? interpolate(frame, [exitFrame, exitFrame + 14], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;

  const containerOpacity = 1 - exitProgress;
  const containerY = exitProgress * -18;
  const containerBlur = exitProgress * 8;

  if (frame < startFrame - 1 || containerOpacity <= 0.005) {
    return null;
  }

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'baseline',
        columnGap: fontSize * 0.28,
        rowGap: fontSize * 0.14,
        opacity: containerOpacity,
        transform: `translateY(${containerY}px)`,
        filter: containerBlur > 0.1 ? `blur(${containerBlur}px)` : undefined,
        fontFamily: mono ? FONTS.mono : FONTS.sans,
        fontSize,
        fontWeight,
        letterSpacing,
        color,
        lineHeight: 1.15,
      }}
    >
      {words.map((word, idx) => {
        const localFrame = frame - (startFrame + idx * wordStagger);
        const progress = spring({
          frame: Math.max(0, localFrame),
          fps,
          config: { damping: 16, stiffness: 190, mass: 0.8 },
        });
        const visible = localFrame >= 0 ? progress : 0;
        const y = interpolate(visible, [0, 1], [22, 0]);
        const blur = interpolate(visible, [0, 1], [8, 0]);
        const scale = interpolate(visible, [0, 1], [0.94, 1]);

        return (
          <span
            key={`${word}-${idx}`}
            style={{
              display: 'inline-block',
              opacity: visible,
              transform: `translateY(${y}px) scale(${scale})`,
              filter: blur > 0.2 ? `blur(${blur}px)` : undefined,
              textShadow: '0 0 28px rgba(255,255,255,0.16)',
            }}
          >
            {word}
          </span>
        );
      })}
    </div>
  );
};
