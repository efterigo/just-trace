import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { FloatingInputCapsule, OverviewPanel } from '../components/AppViews';
import { DesktopWindow } from '../components/DesktopWindow';
import { SpiralGalaxy } from '../components/SpiralGalaxy';
import { VirtualCursor, type CursorWaypoint } from '../components/VirtualCursor';
import { DARK_THEME, FONTS, glassSurfaceStyle } from '../theme';

type Scene2MacroInputProps = {
  durationInFrames: number;
};

const TRACE_MESSAGE = 'Shipped Tauri v2 build · 46 tests passing #shipping';
const AUDIT_CMD = '/audit';

export const Scene2MacroInput: React.FC<Scene2MacroInputProps> = ({ durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Keyframe choreography inside Scene 2 (~398 frames = 6.63s)
  const clickInputFrame = 22;
  const traceTypeStart = 32;
  const traceTypeEnd = 128; // 96 frames for fast kinetic typing
  const sendTraceFrame = 140;

  const auditTypeStart = 166;
  const auditTypeEnd = 196;
  const clickAuditFrame = 222;
  const auditCardStart = 238;

  // Macro 3D camera push-in toward the lower ChatStream + FloatingInputBar region
  const pushIn = interpolate(frame, [0, 42], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const dollySlow = interpolate(frame, [42, durationInFrames - 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitCollapse = interpolate(frame, [durationInFrames - 14, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.in(Easing.cubic),
  });

  const camScale =
    interpolate(pushIn, [0, 1], [0.96, 1.15]) +
    dollySlow * 0.06 -
    exitCollapse * 0.22;
  const camY =
    interpolate(pushIn, [0, 1], [8, -76]) +
    interpolate(frame, [auditCardStart, auditCardStart + 36], [0, 22], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    });
  const camRotX = interpolate(pushIn, [0, 1], [7.5, 9.5]) - dollySlow * 3.5;
  const camRotY = interpolate(pushIn, [0, 1], [-6.5, 4.5]) - dollySlow * 5.2;

  // Depth-of-field blur on upper Bento Overview while macro camera focuses on ChatStream + Input
  const dofBlur = interpolate(pushIn, [0, 1], [0, 6.5]);

  // Typing state inside FloatingInputBar
  let inputText = '';
  let inputMono = false;
  let showCaret = frame >= clickInputFrame && frame < clickAuditFrame + 6;

  if (frame >= traceTypeStart && frame < sendTraceFrame) {
    const pct = interpolate(frame, [traceTypeStart, traceTypeEnd], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const count = Math.max(1, Math.round(pct * TRACE_MESSAGE.length));
    inputText = TRACE_MESSAGE.slice(0, count);
  } else if (frame >= auditTypeStart && frame < clickAuditFrame + 6) {
    const pct = interpolate(frame, [auditTypeStart, auditTypeEnd], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const count = Math.max(1, Math.round(pct * AUDIT_CMD.length));
    inputText = AUDIT_CMD.slice(0, count);
    inputMono = true;
  }

  // Sent trace bubble spring entrance
  const traceBubbleIn = spring({
    frame: Math.max(0, frame - sendTraceFrame),
    fps,
    config: { damping: 16, stiffness: 190, mass: 0.8 },
  });

  // Slash command popover (/chat, /template, /audit)
  const popoverIn = spring({
    frame: Math.max(0, frame - auditTypeStart),
    fps,
    config: { damping: 16, stiffness: 210, mass: 0.75 },
  });
  const popoverOut = interpolate(frame, [clickAuditFrame + 4, clickAuditFrame + 16], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const popoverOpacity = frame >= auditTypeStart ? popoverIn * popoverOut : 0;

  // Capsule pulse on send & on /audit trigger
  const sendPulse =
    frame >= sendTraceFrame && frame < sendTraceFrame + 24
      ? Math.sin(interpolate(frame, [sendTraceFrame, sendTraceFrame + 24], [0, Math.PI]))
      : 0;
  const auditPulse =
    frame >= clickAuditFrame && frame < clickAuditFrame + 30
      ? Math.sin(interpolate(frame, [clickAuditFrame, clickAuditFrame + 30], [0, Math.PI]))
      : 0;

  // Shimmer & particle burst when DailyAudit card arrives
  const auditCardIn = spring({
    frame: Math.max(0, frame - auditCardStart),
    fps,
    config: { damping: 15, stiffness: 175, mass: 0.85 },
  });
  const shimmerProgress = interpolate(frame, [auditCardStart - 6, auditCardStart + 36], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const burstProgress = interpolate(frame, [auditCardStart, auditCardStart + 44], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });

  // VirtualCursor coordinates inside the 860x680 DesktopWindow space
  const cursorWaypoints: CursorWaypoint[] = [
    { frame: 4, x: 640, y: 730 },
    { frame: clickInputFrame, x: 250, y: 626 },
    { frame: 132, x: 250, y: 626 },
    { frame: sendTraceFrame, x: 804, y: 626 },
    { frame: auditTypeStart + 14, x: 460, y: 560 },
    { frame: clickAuditFrame, x: 168, y: 514 },
    { frame: clickAuditFrame + 32, x: 520, y: 450 },
  ];

  return (
    <AbsoluteFill
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        transformStyle: 'preserve-3d',
        opacity: interpolate(exitCollapse, [0, 1], [1, 0.2]),
        filter: exitCollapse > 0.05 ? `blur(${exitCollapse * 12}px)` : undefined,
      }}
    >
      <SpiralGalaxy mode="dark" starCount={240} rotationSpeed={0.0055} opacity={0.42} />

      {/* Monochrome radial particle burst behind the glass when AI Audit renders */}
      {frame >= auditCardStart && burstProgress < 0.99 && (
        <svg
          width="900"
          height="900"
          viewBox="-450 -450 900 900"
          style={{ position: 'absolute', pointerEvents: 'none', opacity: 1 - burstProgress }}
        >
          {Array.from({ length: 28 }, (_, i) => {
            const angle = (i / 28) * Math.PI * 2 + 0.18;
            const dist = 70 + burstProgress * (210 + (i % 5) * 44);
            const px = Math.cos(angle) * dist;
            const py = Math.sin(angle) * dist;
            const r = (1 - burstProgress * 0.65) * (i % 3 === 0 ? 3.4 : 2.1);
            return <circle key={i} cx={px} cy={py} r={r} fill="#FFFFFF" opacity={0.85} />;
          })}
        </svg>
      )}

      {/* 3D Macro Tilted Desktop Window */}
      <div
        style={{
          position: 'relative',
          transform: `translate3d(0px, ${camY}px, 0px) scale(${camScale}) rotateX(${camRotX}deg) rotateY(${camRotY}deg)`,
          transformStyle: 'preserve-3d',
        }}
      >
        <DesktopWindow
          mode="dark"
          activeTabIndex={0}
          width={860}
          height={680}
          bodyBlur={dofBlur}
          footer={
            <div style={{ position: 'relative' }}>
              {/* Live ChatStream overlay anchored strictly above FloatingInputBar */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 80,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  zIndex: 18,
                }}
              >
                {/* User Trace Bubble */}
                {frame >= sendTraceFrame && (
                  <div
                    style={{
                      alignSelf: 'flex-end',
                      maxWidth: '78%',
                      padding: '11px 16px',
                      borderRadius: '18px 18px 6px 18px',
                      backgroundColor: 'rgba(255,255,255,0.12)',
                      border: '1px solid rgba(255,255,255,0.22)',
                      boxShadow: '0 14px 36px rgba(0,0,0,0.55)',
                      backdropFilter: 'blur(18px)',
                      WebkitBackdropFilter: 'blur(18px)',
                      opacity: traceBubbleIn,
                      transform: `translateY(${interpolate(traceBubbleIn, [0, 1], [18, 0])}px) scale(${interpolate(traceBubbleIn, [0, 1], [0.95, 1])})`,
                    }}
                  >
                    <div style={{ fontSize: 14.5, color: DARK_THEME.textPrimary, fontWeight: 500 }}>
                      {TRACE_MESSAGE}
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        fontFamily: FONTS.mono,
                        fontSize: 10.5,
                        color: DARK_THEME.textMuted,
                        textAlign: 'right',
                      }}
                    >
                      Today · 23:24 · saved locally
                    </div>
                  </div>
                )}

                {/* Real DailyAudit AI Output Card */}
                {frame >= auditCardStart && (
                  <div
                    style={{
                      ...glassSurfaceStyle(20, true, 'dark'),
                      alignSelf: 'flex-start',
                      width: '86%',
                      padding: '16px 20px',
                      position: 'relative',
                      overflow: 'hidden',
                      opacity: auditCardIn,
                      transform: `translateY(${interpolate(auditCardIn, [0, 1], [24, 0])}px) scale(${interpolate(auditCardIn, [0, 1], [0.94, 1])})`,
                      background:
                        'linear-gradient(155deg, rgba(28,28,33,0.92) 0%, rgba(12,12,15,0.94) 100%)',
                    }}
                  >
                    {/* Crisp shimmer sweep across ChatStream card */}
                    {shimmerProgress > 0 && shimmerProgress < 1 && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          width: 220,
                          left: interpolate(shimmerProgress, [0, 1], [-220, 760]),
                          background:
                            'linear-gradient(90deg, transparent, rgba(255,255,255,0.26), transparent)',
                          transform: 'skewX(-18deg)',
                          pointerEvents: 'none',
                        }}
                      />
                    )}

                    {/* Header row: Level 3 · Deep Focus + Tags */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        marginBottom: 10,
                      }}
                    >
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 9,
                          padding: '5px 12px',
                          borderRadius: 999,
                          backgroundColor: '#FAFAFA',
                          color: '#09090B',
                          fontSize: 12.5,
                          fontWeight: 600,
                        }}
                      >
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            backgroundColor: '#09090B',
                          }}
                        />
                        <span>Level 3 · Deep Focus</span>
                      </div>

                      <div style={{ display: 'flex', gap: 6 }}>
                        {['#shipping', '#localfirst'].map((tag) => (
                          <span
                            key={tag}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 999,
                              border: `1px solid ${DARK_THEME.glassBorder}`,
                              backgroundColor: 'rgba(255,255,255,0.06)',
                              fontFamily: FONTS.mono,
                              fontSize: 11.5,
                              color: DARK_THEME.textSecondary,
                            }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Concise AI Synthesis */}
                    <div
                      style={{
                        fontSize: 14.5,
                        lineHeight: 1.48,
                        color: DARK_THEME.textPrimary,
                      }}
                    >
                      Shipped Tauri v2 production build with all 46 tests passing. High-clarity
                      execution locked into today&apos;s local record.
                    </div>
                  </div>
                )}
              </div>

              {/* Monochrome Slash-Command Popover (/chat, /template, /audit) */}
              {popoverOpacity > 0.01 && (
                <div
                  style={{
                    ...glassSurfaceStyle(18, true, 'dark'),
                    position: 'absolute',
                    left: 6,
                    bottom: 78,
                    width: 300,
                    padding: 8,
                    opacity: popoverOpacity,
                    transform: `translateY(${interpolate(popoverIn, [0, 1], [14, 0])}px)`,
                    zIndex: 25,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    background: 'rgba(14,14,17,0.92)',
                  }}
                >
                  {[
                    { cmd: '/chat', desc: 'Reflective companion', active: false },
                    { cmd: '/template', desc: 'Daily check-in prompts', active: false },
                    { cmd: '/audit', desc: 'Run instant AI synthesis', active: true },
                  ].map((item) => (
                    <div
                      key={item.cmd}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        borderRadius: 11,
                        backgroundColor: item.active ? 'rgba(255,255,255,0.14)' : 'transparent',
                        border: item.active
                          ? '1px solid rgba(255,255,255,0.22)'
                          : '1px solid transparent',
                      }}
                    >
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 13.5,
                          fontWeight: item.active ? 600 : 500,
                          color: item.active ? '#FFFFFF' : DARK_THEME.textSecondary,
                        }}
                      >
                        {item.cmd}
                      </span>
                      <span style={{ fontSize: 11.5, color: DARK_THEME.textMuted }}>
                        {item.desc}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Crisp FloatingInputBar Capsule */}
              <FloatingInputCapsule
                mode="dark"
                text={inputText}
                mono={inputMono}
                showCursor={showCaret}
                pulse={Math.max(sendPulse, auditPulse)}
              />
            </div>
          }
        >
          <OverviewPanel mode="dark" staticFull />
        </DesktopWindow>

        {/* Animated Monochrome Virtual Cursor inside window space */}
        <VirtualCursor
          waypoints={cursorWaypoints}
          clickFrames={[clickInputFrame, sendTraceFrame, clickAuditFrame]}
          enterFrame={4}
          exitFrame={auditCardStart + 28}
          scale={1.05}
        />
      </div>
    </AbsoluteFill>
  );
};
