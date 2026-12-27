import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';

type Scene3SingularitySparkProps = {
  durationInFrames: number;
};

export const Scene3SingularitySpark: React.FC<Scene3SingularitySparkProps> = ({
  durationInFrames,
}) => {
  const frame = useCurrentFrame();

  const collapseEnd = Math.floor(durationInFrames * 0.30);
  const holdEnd = Math.floor(durationInFrames * 0.68);

  // Rapid 3D acceleration & radial motion-blur collapse of the desktop window silhouette
  const collapseT = interpolate(frame, [0, collapseEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.6, 0, 0.2, 1),
  });

  const ghostW = interpolate(collapseT, [0, 1], [760, 12]);
  const ghostH = interpolate(collapseT, [0, 1], [540, 12]);
  const ghostRadius = interpolate(collapseT, [0, 1], [28, 999]);
  const ghostOpacity = interpolate(collapseT, [0, 0.72, 1], [0.52, 0.22, 0]);
  const ghostBlur = interpolate(collapseT, [0, 0.65, 1], [6, 26, 4]);
  const ghostRotX = interpolate(collapseT, [0, 1], [6, 48]);

  // Razor-sharp glowing white dot hold
  const dotAppear = interpolate(frame, [collapseEnd - 4, collapseEnd + 4], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Outward light flash & shockwave into Scene 4
  const flashT = interpolate(frame, [holdEnd, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  const dotSize = interpolate(flashT, [0, 0.35, 1], [14, 26, 6]);
  const dotOpacity =
    dotAppear *
    interpolate(flashT, [0.55, 1], [1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });

  const haloScale = interpolate(frame, [collapseEnd, holdEnd], [1.2, 0.85], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const ringSize = interpolate(flashT, [0, 1], [18, 1480]);
  const ringOpacity = interpolate(flashT, [0, 0.22, 0.75, 1], [0, 0.9, 0.22, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const bloomFlashOpacity = interpolate(flashT, [0, 0.3, 0.85, 1], [0, 0.68, 0.14, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#050506',
      }}
    >
      {/* Collapsing 3D desktop window ghost */}
      {ghostOpacity > 0.01 && (
        <div
          style={{
            position: 'absolute',
            width: ghostW,
            height: ghostH,
            borderRadius: ghostRadius,
            border: '2px solid rgba(255,255,255,0.65)',
            background:
              'radial-gradient(circle, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0.08) 60%, transparent 100%)',
            opacity: ghostOpacity,
            transform: `rotateX(${ghostRotX}deg)`,
            filter: `blur(${ghostBlur}px)`,
          }}
        />
      )}

      {/* Anamorphic horizontal streak */}
      <div
        style={{
          position: 'absolute',
          width: interpolate(flashT, [0, 0.4, 1], [200, 980, 1480]),
          height: interpolate(flashT, [0, 0.3, 1], [2, 3.5, 1]),
          background:
            'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.88) 50%, transparent 100%)',
          opacity: dotAppear * interpolate(flashT, [0, 0.3, 0.9, 1], [0.45, 0.92, 0.12, 0]),
          filter: 'blur(1px)',
        }}
      />

      {/* Tight optical silver halo */}
      <div
        style={{
          position: 'absolute',
          width: 148,
          height: 148,
          borderRadius: '50%',
          transform: `scale(${haloScale + flashT * 4.2})`,
          background:
            'radial-gradient(circle, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0.14) 38%, rgba(5,5,6,0) 72%)',
          opacity: dotAppear * interpolate(flashT, [0, 0.4, 1], [0.88, 0.96, 0]),
          filter: 'blur(8px)',
        }}
      />

      {/* Razor-sharp glowing white singularity dot */}
      <div
        style={{
          position: 'absolute',
          width: dotSize,
          height: dotSize,
          borderRadius: '50%',
          backgroundColor: '#FFFFFF',
          opacity: dotOpacity,
          boxShadow: '0 0 26px #FFFFFF, 0 0 68px rgba(255,255,255,0.78)',
        }}
      />

      {/* Outward shockwave ring */}
      {ringOpacity > 0.005 && (
        <div
          style={{
            position: 'absolute',
            width: ringSize,
            height: ringSize,
            borderRadius: '50%',
            border: '1.5px solid rgba(255,255,255,0.8)',
            opacity: ringOpacity,
            boxShadow: '0 0 38px rgba(255,255,255,0.48)',
          }}
        />
      )}

      {/* Outward radial bloom flash */}
      {bloomFlashOpacity > 0.005 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.22) 34%, rgba(5,5,6,0) 72%)',
            opacity: bloomFlashOpacity,
          }}
        />
      )}
    </AbsoluteFill>
  );
};
