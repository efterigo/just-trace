import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { FloatingInputCapsule, OverviewPanel } from '../components/AppViews';
import { DesktopWindow } from '../components/DesktopWindow';
import { SpiralGalaxy } from '../components/SpiralGalaxy';
import { glassSurfaceStyle } from '../theme';

type Scene1IconRevealProps = {
  durationInFrames: number;
};

const CELL_INTENSITY = [0, 0, 0, 0, 0, 1, 0, 1, 2];

export const Scene1IconReveal: React.FC<Scene1IconRevealProps> = ({ durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Snappy spring pop for the icon squircle
  const pop = spring({
    frame: Math.max(0, frame - 5),
    fps,
    config: { damping: 14, stiffness: 195, mass: 0.88 },
  });

  // Morph & 3D dolly-in bloom into full angled Just Trace DesktopWindow starting around 54%
  const bloomStart = Math.floor(durationInFrames * 0.52);
  const bloomT = interpolate(frame, [bloomStart, durationInFrames - 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });

  const iconOpacity = interpolate(bloomT, [0, 0.36], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const iconScale = interpolate(pop, [0, 1], [0.4, 1]) * interpolate(bloomT, [0, 0.45], [1, 1.48]);

  const windowOpacity = interpolate(bloomT, [0.16, 0.62], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Silky 3D camera dolly-in & angle settlement for the desktop window
  const winScale = interpolate(bloomT, [0, 1], [0.58, 0.96]);
  const winRotX = interpolate(bloomT, [0, 1], [22, 7.5]);
  const winRotY = interpolate(bloomT, [0, 1], [-16, -6.5]);
  const winY = interpolate(bloomT, [0, 1], [76, 8]);

  // Breathing silver radial halo
  const breathe = 1 + Math.sin(frame * 0.09) * 0.08;

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        transformStyle: 'preserve-3d',
      }}
    >
      {/* Subtle deep galaxy starlight emerging behind the window bloom */}
      <SpiralGalaxy
        mode="dark"
        starCount={240}
        rotationSpeed={0.0045}
        opacity={interpolate(bloomT, [0.1, 1], [0.12, 0.45])}
      />

      {/* Volumetric silver bloom behind icon / window */}
      <div
        style={{
          position: 'absolute',
          width: interpolate(bloomT, [0, 1], [440, 880]),
          height: interpolate(bloomT, [0, 1], [440, 620]),
          borderRadius: '50%',
          transform: `scale(${breathe})`,
          background:
            'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.065) 38%, rgba(5,5,6,0) 72%)',
          filter: 'blur(22px)',
          pointerEvents: 'none',
        }}
      />

      {/* Phase 1: Monochrome Just Trace Squircle Icon */}
      {iconOpacity > 0.01 && (
        <div
          style={{
            ...glassSurfaceStyle(46, true, 'dark'),
            position: 'absolute',
            width: 196,
            height: 196,
            opacity: iconOpacity * interpolate(pop, [0, 0.35], [0, 1], { extrapolateRight: 'clamp' }),
            transform: `scale(${iconScale}) rotateX(${interpolate(bloomT, [0, 0.45], [0, 18])}deg)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 12,
              width: 126,
              height: 126,
            }}
          >
            {CELL_INTENSITY.map((tier, idx) => {
              const cellPop = spring({
                frame: Math.max(0, frame - (10 + idx * 3)),
                fps,
                config: { damping: 16, stiffness: 220, mass: 0.65 },
              });
              const isHero = tier === 2;
              const isMid = tier === 1;
              return (
                <div
                  key={idx}
                  style={{
                    borderRadius: 9,
                    backgroundColor: isHero
                      ? '#FAFAFA'
                      : isMid
                        ? 'rgba(212,212,220,0.44)'
                        : 'rgba(255,255,255,0.11)',
                    transform: `scale(${interpolate(cellPop, [0, 1], [0.45, 1])})`,
                    opacity: cellPop,
                    boxShadow: isHero
                      ? `0 0 ${26 + Math.sin(frame * 0.14) * 8}px rgba(255,255,255,0.78)`
                      : 'inset 0 1px 0 rgba(255,255,255,0.16)',
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Phase 2: Full Just Trace Desktop Window blooming in 3D space */}
      {windowOpacity > 0.01 && (
        <div
          style={{
            position: 'absolute',
            opacity: windowOpacity,
            transform: `translate3d(0px, ${winY}px, 0px) scale(${winScale}) rotateX(${winRotX}deg) rotateY(${winRotY}deg)`,
            transformStyle: 'preserve-3d',
          }}
        >
          <DesktopWindow
            mode="dark"
            activeTabIndex={0}
            width={860}
            height={680}
            footer={<FloatingInputCapsule mode="dark" />}
          >
            <OverviewPanel mode="dark" staticFull />
          </DesktopWindow>
        </div>
      )}
    </AbsoluteFill>
  );
};
