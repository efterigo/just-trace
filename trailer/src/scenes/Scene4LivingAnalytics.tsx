import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  CalendarPanel,
  FloatingInputCapsule,
  OverviewPanel,
  RecapPanel,
} from '../components/AppViews';
import { DesktopWindow, TAB_GAP, TAB_WIDTH, TABS } from '../components/DesktopWindow';
import { SpiralGalaxy } from '../components/SpiralGalaxy';
import { VirtualCursor, type CursorWaypoint } from '../components/VirtualCursor';
import { DARK_THEME, FONTS, LIGHT_THEME, glassSurfaceStyle } from '../theme';

type Scene4LivingAnalyticsProps = {
  durationInFrames: number;
};

// Exported beat constants so JustTraceTrailer.tsx can sync exact click/hover/whoosh SFX cues
export const S4_BEATS = {
  hoverArrive: 102,
  beat4BStart: 184,
  clickCalendar: 204,
  clickRecap: 290,
  beat4CStart: 364,
  wipeStart: 454,
} as const;

export const Scene4LivingAnalytics: React.FC<Scene4LivingAnalyticsProps> = ({
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  const { hoverArrive, beat4BStart, clickCalendar, clickRecap, beat4CStart, wipeStart } = S4_BEATS;

  // Entrance from Scene 3 flash
  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 165, mass: 0.9 },
  });

  // Hover tooltip spring in Beat 4A
  const hoverIn = spring({
    frame: Math.max(0, frame - hoverArrive),
    fps,
    config: { damping: 15, stiffness: 210, mass: 0.7 },
  });
  const hoverOut = interpolate(frame, [beat4BStart - 16, beat4BStart - 2], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const hoverProgress = frame >= hoverArrive ? hoverIn * hoverOut : 0;

  // LiquidTabBar transitions in Beat 4B (Overview=0 -> Calendar=1 -> Recap=3)
  const calSpring = spring({
    frame: Math.max(0, frame - clickCalendar),
    fps,
    config: { damping: 16, stiffness: 175, mass: 0.85 },
  });
  const recapSpring = spring({
    frame: Math.max(0, frame - clickRecap),
    fps,
    config: { damping: 16, stiffness: 175, mass: 0.85 },
  });

  let activeTabIndex = 0;
  let previousTabIndex = 0;
  let tabTransitionProgress = 1;
  if (frame >= clickRecap) {
    previousTabIndex = 1;
    activeTabIndex = 3;
    tabTransitionProgress = recapSpring;
  } else if (frame >= clickCalendar) {
    previousTabIndex = 0;
    activeTabIndex = 1;
    tabTransitionProgress = calSpring;
  }

  // Beat 4C: Window recedes cleanly to unveil full-screen 3D Spiral Galaxy
  const recedeT = interpolate(frame, [beat4CStart, beat4CStart + 28], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.32, 0, 0.2, 1),
  });
  const windowOpacity = 1 - recedeT;

  // Diagonal Dark (#060607) -> Light (#F5F5F7) Liquid Glass wipe in final ~1.4s of Beat 4C
  const wipeEnd = Math.min(durationInFrames - 18, wipeStart + 66);
  const wipeT = interpolate(frame, [wipeStart, wipeEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.25, 0.1, 0.2, 1),
  });

  // Clean fade-out on final 14 frames into Scene 5
  const sceneExit = interpolate(frame, [durationInFrames - 14, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.cubic),
  });

  // Continuous 3D camera choreography across Beats 4A -> 4B -> 4C
  const pan4A = interpolate(frame, [0, beat4BStart], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pan4B = interpolate(frame, [beat4BStart, beat4CStart], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const camScale =
    frame < beat4BStart
      ? interpolate(enter, [0, 1], [0.84, 1.04]) + pan4A * 0.08
      : frame < beat4CStart
        ? interpolate(pan4B, [0, 0.22, 1], [1.12, 0.97, 1.03])
        : interpolate(recedeT, [0, 1], [1.03, 0.82]);

  const camX =
    frame < beat4BStart
      ? interpolate(pan4A, [0, 1], [28, -32])
      : interpolate(pan4B, [0, 0.25, 1], [-32, 0, 14]);

  const camY =
    frame < beat4BStart
      ? interpolate(pan4A, [0, 1], [-12, 20])
      : interpolate(pan4B, [0, 0.25, 1], [20, 4, -6]) + recedeT * 36;

  const camRotX =
    frame < beat4BStart
      ? interpolate(pan4A, [0, 1], [11, 5])
      : interpolate(pan4B, [0, 1], [5, 8.5]) + recedeT * 14;

  const camRotY =
    frame < beat4BStart
      ? interpolate(pan4A, [0, 1], [8, -6])
      : interpolate(pan4B, [0, 1], [-6, 7]);

  // Exact tab x-centers inside the 860px DesktopWindow LiquidTabBar
  const totalTabsW = TABS.length * TAB_WIDTH + (TABS.length - 1) * TAB_GAP;
  const tabBarLeft = (860 - totalTabsW) / 2;
  const tabCenterX = (idx: number) => tabBarLeft + idx * (TAB_WIDTH + TAB_GAP) + TAB_WIDTH / 2;
  const tabCenterY = 96;

  // VirtualCursor path: hover Level 3 heatmap cell in 4A -> click Calendar -> click Recap
  const cursorWaypoints: CursorWaypoint[] = [
    { frame: 58, x: 760, y: 500 },
    { frame: hoverArrive, x: 642, y: 348 },
    { frame: beat4BStart - 16, x: 642, y: 348 },
    { frame: clickCalendar, x: tabCenterX(1), y: tabCenterY },
    { frame: clickCalendar + 42, x: tabCenterX(1) + 24, y: tabCenterY + 34 },
    { frame: clickRecap, x: tabCenterX(3), y: tabCenterY },
    { frame: beat4CStart - 10, x: tabCenterX(3) + 60, y: tabCenterY + 90 },
  ];

  // Cross-glide opacities & x-offsets for Overview / Calendar / Recap panels
  const overviewOpacity = frame < clickCalendar ? 1 : Math.max(0, 1 - calSpring * 1.4);
  const calendarOpacity =
    frame < clickCalendar
      ? 0
      : frame < clickRecap
        ? calSpring
        : Math.max(0, 1 - recapSpring * 1.4);
  const recapOpacity = frame < clickRecap ? 0 : recapSpring;

  // Beat 4C HUD pill reveal
  const galaxyHudIn = spring({
    frame: Math.max(0, frame - (beat4CStart + 14)),
    fps,
    config: { damping: 16, stiffness: 165 },
  });

  // Diagonal wipe polygon coordinates (sweeps from top-left to bottom-right across full frame)
  const wipeEdge = interpolate(wipeT, [0, 1], [-22, 128]);
  const topX = wipeEdge + 16;
  const botX = wipeEdge - 16;
  const lightClipPath = `polygon(0% 0%, ${topX}% 0%, ${botX}% 100%, 0% 100%)`;

  // Floating mini light-mode window preview during Beat 4C wipe to showcase monochrome Light mode
  const lightCardIn = interpolate(wipeT, [0.12, 0.55], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        transformStyle: 'preserve-3d',
        opacity: 1 - sceneExit,
      }}
    >
      {/* DARK LAYER: Full-screen 440-star rotating 3D Spiral Galaxy */}
      <SpiralGalaxy
        mode="dark"
        starCount={440}
        rotationSpeed={0.0072}
        radiusScale={interpolate(recedeT, [0, 1], [0.92, 1.15])}
        opacity={interpolate(recedeT, [0, 1], [0.58, 1])}
      />

      {/* Beats 4A & 4B: Full 3D Desktop Window with Live Overview, Calendar & Recap */}
      {windowOpacity > 0.01 && (
        <div
          style={{
            position: 'relative',
            opacity: windowOpacity * interpolate(enter, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }),
            transform: `translate3d(${camX}px, ${camY}px, 0px) scale(${camScale}) rotateX(${camRotX}deg) rotateY(${camRotY}deg)`,
            transformStyle: 'preserve-3d',
          }}
        >
          <DesktopWindow
            mode="dark"
            activeTabIndex={activeTabIndex}
            previousTabIndex={previousTabIndex}
            tabTransitionProgress={tabTransitionProgress}
            width={860}
            height={680}
            footer={<FloatingInputCapsule mode="dark" />}
          >
            <div style={{ position: 'relative', width: '100%', height: '100%' }}>
              {overviewOpacity > 0.01 && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    opacity: overviewOpacity,
                    transform: `translateX(${frame >= clickCalendar ? -calSpring * 56 : 0}px)`,
                  }}
                >
                  <OverviewPanel mode="dark" animateStart={4} hoverProgress={hoverProgress} />
                </div>
              )}

              {calendarOpacity > 0.01 && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    opacity: calendarOpacity,
                    transform: `translateX(${
                      frame >= clickRecap
                        ? -recapSpring * 56
                        : interpolate(calSpring, [0, 1], [56, 0])
                    }px)`,
                  }}
                >
                  <CalendarPanel mode="dark" />
                </div>
              )}

              {recapOpacity > 0.01 && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    opacity: recapOpacity,
                    transform: `translateX(${interpolate(recapSpring, [0, 1], [56, 0])}px)`,
                  }}
                >
                  <RecapPanel mode="dark" />
                </div>
              )}
            </div>
          </DesktopWindow>

          {/* Animated Monochrome Virtual Cursor */}
          <VirtualCursor
            waypoints={cursorWaypoints}
            clickFrames={[clickCalendar, clickRecap]}
            enterFrame={56}
            exitFrame={beat4CStart - 8}
            scale={1.06}
          />
        </div>
      )}

      {/* Beat 4C Dark-Mode Floating HUD Overlay over the Full-Screen 3D Galaxy */}
      {frame >= beat4CStart + 10 && (
        <AbsoluteFill
          style={{
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '74px 48px',
            pointerEvents: 'none',
            opacity: galaxyHudIn,
          }}
        >
          <div
            style={{
              ...glassSurfaceStyle(999, true, 'dark'),
              padding: '10px 22px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              transform: `translateY(${interpolate(galaxyHudIn, [0, 1], [-18, 0])}px)`,
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                backgroundColor: '#FFFFFF',
                boxShadow: '0 0 14px #FFFFFF',
              }}
            />
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 14,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: DARK_THEME.textPrimary,
              }}
            >
              Living 3D Spiral Galaxy · 440 Stars
            </span>
          </div>

          <div
            style={{
              ...glassSurfaceStyle(999, true, 'dark'),
              padding: '9px 20px',
              fontFamily: FONTS.mono,
              fontSize: 13.5,
              color: DARK_THEME.textSecondary,
              transform: `translateY(${interpolate(galaxyHudIn, [0, 1], [18, 0])}px)`,
            }}
          >
            Obsidian Dark · #060607
          </div>
        </AbsoluteFill>
      )}

      {/* Beat 4C DIAGONAL LIQUID GLASS WIPE -> ALABASTER LIGHT MODE (#F5F5F7) */}
      {wipeT > 0.002 && (
        <AbsoluteFill
          style={{
            backgroundColor: LIGHT_THEME.bg,
            clipPath: lightClipPath,
            WebkitClipPath: lightClipPath,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Crisp ink-black 3D Spiral Galaxy on Alabaster Light Mode */}
          <SpiralGalaxy
            mode="light"
            starCount={440}
            rotationSpeed={0.0072}
            radiusScale={1.15}
            opacity={0.95}
          />

          {/* Subtle frosted Light Mode Bento window floating in 3D to prove true dual-theme UI */}
          <div
            style={{
              position: 'absolute',
              opacity: lightCardIn * 0.96,
              transform: `scale(${interpolate(lightCardIn, [0, 1], [0.76, 0.84])}) rotateX(8deg) rotateY(-6deg)`,
              transformStyle: 'preserve-3d',
            }}
          >
            <DesktopWindow
              mode="light"
              activeTabIndex={0}
              width={860}
              height={680}
              footer={<FloatingInputCapsule mode="light" />}
            >
              <OverviewPanel mode="light" staticFull />
            </DesktopWindow>
          </div>

          {/* Matching Light Mode Top & Bottom HUD Pills */}
          <AbsoluteFill
            style={{
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '74px 48px',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                ...glassSurfaceStyle(999, true, 'light'),
                padding: '10px 22px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  backgroundColor: '#09090B',
                }}
              />
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 14,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: LIGHT_THEME.textPrimary,
                }}
              >
                Monochrome Liquid Glass · Light Mode
              </span>
            </div>

            <div
              style={{
                ...glassSurfaceStyle(999, true, 'light'),
                padding: '9px 20px',
                fontFamily: FONTS.mono,
                fontSize: 13.5,
                color: LIGHT_THEME.textSecondary,
              }}
            >
              Alabaster Light · #F5F5F7
            </div>
          </AbsoluteFill>
        </AbsoluteFill>
      )}

      {/* Refracting diagonal glass beam tracing the Dark <-> Light wipe edge */}
      {wipeT > 0.01 && wipeT < 0.99 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 30 }}
        >
          <line
            x1={(topX / 100) * width}
            y1={0}
            x2={(botX / 100) * width}
            y2={height}
            stroke="rgba(255,255,255,0.92)"
            strokeWidth="3"
          />
          <line
            x1={(topX / 100) * width}
            y1={0}
            x2={(botX / 100) * width}
            y2={height}
            stroke="rgba(255,255,255,0.34)"
            strokeWidth="22"
          />
        </svg>
      )}
    </AbsoluteFill>
  );
};
