import React from 'react';
import { Easing, interpolate, useCurrentFrame } from 'remotion';

export type CursorWaypoint = {
  frame: number;
  x: number;
  y: number;
};

type VirtualCursorProps = {
  waypoints: CursorWaypoint[];
  clickFrames?: number[];
  enterFrame?: number;
  exitFrame?: number;
  scale?: number;
};

export const VirtualCursor: React.FC<VirtualCursorProps> = ({
  waypoints,
  clickFrames = [],
  enterFrame = 0,
  exitFrame,
  scale = 1,
}) => {
  const frame = useCurrentFrame();

  if (waypoints.length === 0) return null;

  const opacityIn = interpolate(frame, [enterFrame, enterFrame + 10], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacityOut =
    exitFrame !== undefined
      ? interpolate(frame, [exitFrame, exitFrame + 10], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;
  const opacity = opacityIn * opacityOut;
  if (opacity <= 0.01) return null;

  // Interpolate smoothly between consecutive waypoints with cubic ease-in-out
  let x = waypoints[0].x;
  let y = waypoints[0].y;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const t = interpolate(frame, [a.frame, b.frame], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.bezier(0.32, 0, 0.18, 1),
      });
      x = a.x + (b.x - a.x) * t;
      y = a.y + (b.y - a.y) * t;
      break;
    }
    if (frame > b.frame) {
      x = b.x;
      y = b.y;
    }
  }

  // Subtle click press compression
  let pressScale = 1;
  for (const cf of clickFrames) {
    if (frame >= cf && frame <= cf + 10) {
      const p = interpolate(frame, [cf, cf + 4, cf + 10], [1, 0.84, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });
      pressScale = Math.min(pressScale, p);
    }
  }

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        pointerEvents: 'none',
        zIndex: 40,
        opacity,
      }}
    >
      {/* Monochrome click-ripple rings */}
      {clickFrames.map((cf, idx) => {
        if (frame < cf || frame > cf + 26) return null;
        const t = interpolate(frame, [cf, cf + 26], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.out(Easing.cubic),
        });
        const ringSize = interpolate(t, [0, 1], [10, 56]) * scale;
        const ringAlpha = interpolate(t, [0, 0.2, 1], [0.85, 0.65, 0]);
        return (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: x - ringSize / 2,
              top: y - ringSize / 2,
              width: ringSize,
              height: ringSize,
              borderRadius: '50%',
              border: '1.5px solid rgba(255,255,255,0.9)',
              boxShadow: '0 0 18px rgba(255,255,255,0.45)',
              opacity: ringAlpha,
            }}
          />
        );
      })}

      {/* Sleek monochrome pointer arrow */}
      <div
        style={{
          position: 'absolute',
          left: x,
          top: y,
          transform: `scale(${scale * pressScale})`,
          transformOrigin: '0 0',
          filter: 'drop-shadow(0 8px 16px rgba(0,0,0,0.65))',
        }}
      >
        <svg width="28" height="32" viewBox="0 0 28 32" fill="none">
          <path
            d="M3.5 2.5L23.5 16.2L14.4 17.8L18.4 26.8L14.4 28.5L10.3 19.6L4.2 25.1L3.5 2.5Z"
            fill="#09090B"
            stroke="#FAFAFA"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
};
