import React, { useMemo } from 'react';
import { Audio, Sequence, interpolate, staticFile } from 'remotion';
import { BGM_FILE, SCENES, TOTAL_FRAMES, VO_TRACKS } from './audioManifest';
import { CameraStage } from './components/CameraStage';
import { Scene1IconReveal } from './scenes/Scene1IconReveal';
import { Scene2MacroInput } from './scenes/Scene2MacroInput';
import { Scene3SingularitySpark } from './scenes/Scene3SingularitySpark';
import { S4_BEATS, Scene4LivingAnalytics } from './scenes/Scene4LivingAnalytics';
import { S5_TIMING, Scene5PreLaunchUnlock } from './scenes/Scene5PreLaunchUnlock';
import { Scene6OutroWordmark } from './scenes/Scene6OutroWordmark';

const DUCK_LEVEL = 0.18;
const BASE_LEVEL = 0.30;
const SWELL_LEVEL = 0.45;
const RAMP_FRAMES = 14;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const computeBgmVolume = (frame: number): number => {
  const fadeIn = interpolate(frame, [0, 36], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [TOTAL_FRAMES - 44, TOTAL_FRAMES], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Swell smoothly during Scene 3 (singularity spark) and final outro tail
  const s3Start = SCENES.scene3.from - 6;
  const s3End = SCENES.scene3.from + SCENES.scene3.durationInFrames + 8;
  const scene3Swell =
    smoothstep(s3Start - 10, s3Start + 10, frame) *
    (1 - smoothstep(s3End - 12, s3End + 10, frame));

  const vo5 = VO_TRACKS[VO_TRACKS.length - 1];
  const outroTailStart = vo5 ? vo5.from + vo5.durationInFrames : SCENES.scene6.from + 48;
  const outroSwell = smoothstep(outroTailStart - 6, outroTailStart + 16, frame);

  const swell = Math.max(scene3Swell, outroSwell);
  const unDuckedTarget = BASE_LEVEL + (SWELL_LEVEL - BASE_LEVEL) * swell;

  let voPresence = 0;
  for (const track of VO_TRACKS) {
    const start = track.from - 6;
    const end = track.from + track.durationInFrames + 6;
    const attack = smoothstep(start - RAMP_FRAMES, start, frame);
    const release = 1 - smoothstep(end, end + RAMP_FRAMES, frame);
    const active = attack * release;
    if (active > voPresence) {
      voPresence = active;
    }
  }

  const level = unDuckedTarget + (DUCK_LEVEL - unDuckedTarget) * voPresence;
  return Number((level * fadeIn * fadeOut).toFixed(4));
};

export const JustTraceTrailer: React.FC = () => {
  const sfxCues = useMemo(() => {
    const cues: { id: string; file: string; from: number; volume: number }[] = [];

    // Scene 1: Icon pop + 3D window bloom whoosh
    cues.push({ id: 's1-pop', file: 'audio/pop.wav', from: SCENES.scene1.from + 5, volume: 0.42 });
    cues.push({
      id: 's1-bloom-whoosh',
      file: 'audio/whoosh.wav',
      from: SCENES.scene1.from + Math.floor(SCENES.scene1.durationInFrames * 0.52),
      volume: 0.40,
    });

    // Scene 2: Cursor click input, rapid typing ticks, send pop, /audit typing, cursor click /audit, AI card pop, exit whoosh
    cues.push({ id: 's2-click-in', file: 'audio/click.wav', from: SCENES.scene2.from + 22, volume: 0.42 });
    for (let i = 0; i < 8; i++) {
      cues.push({
        id: `s2-trace-type-${i}`,
        file: 'audio/type.wav',
        from: SCENES.scene2.from + 34 + i * 11,
        volume: 0.34,
      });
    }
    cues.push({ id: 's2-send-click', file: 'audio/click.wav', from: SCENES.scene2.from + 140, volume: 0.42 });
    cues.push({ id: 's2-send-pop', file: 'audio/pop.wav', from: SCENES.scene2.from + 142, volume: 0.38 });
    for (let i = 0; i < 6; i++) {
      cues.push({
        id: `s2-audit-type-${i}`,
        file: 'audio/type.wav',
        from: SCENES.scene2.from + 166 + i * 5,
        volume: 0.38,
      });
    }
    cues.push({ id: 's2-click-audit', file: 'audio/click.wav', from: SCENES.scene2.from + 222, volume: 0.46 });
    cues.push({ id: 's2-audit-card-pop', file: 'audio/pop.wav', from: SCENES.scene2.from + 238, volume: 0.48 });
    cues.push({
      id: 's2-exit-whoosh',
      file: 'audio/whoosh.wav',
      from: SCENES.scene2.from + SCENES.scene2.durationInFrames - 18,
      volume: 0.42,
    });

    // Scene 3: Singularity spark (100% voice-free)
    cues.push({ id: 's3-spark', file: 'audio/spark.wav', from: SCENES.scene3.from + 4, volume: 0.50 });

    // Scene 4: 4A entrance pop + heatmap hover tick, 4B LiquidTabBar clicks, 4C galaxy whoosh + Dark/Light wipe whoosh
    cues.push({ id: 's4-enter-pop', file: 'audio/pop.wav', from: SCENES.scene4.from + 4, volume: 0.40 });
    cues.push({
      id: 's4-hover-tick',
      file: 'audio/hover.wav',
      from: SCENES.scene4.from + S4_BEATS.hoverArrive,
      volume: 0.44,
    });
    cues.push({
      id: 's4-tab-calendar',
      file: 'audio/click.wav',
      from: SCENES.scene4.from + S4_BEATS.clickCalendar,
      volume: 0.46,
    });
    cues.push({
      id: 's4-tab-recap',
      file: 'audio/click.wav',
      from: SCENES.scene4.from + S4_BEATS.clickRecap,
      volume: 0.46,
    });
    cues.push({
      id: 's4-galaxy-whoosh',
      file: 'audio/whoosh.wav',
      from: SCENES.scene4.from + S4_BEATS.beat4CStart - 2,
      volume: 0.40,
    });
    cues.push({
      id: 's4-theme-wipe-whoosh',
      file: 'audio/whoosh.wav',
      from: SCENES.scene4.from + S4_BEATS.wipeStart - 2,
      volume: 0.45,
    });

    // Scene 5: Countdown ticks + 2026-12-26 unlock chime + card peek pop
    cues.push({ id: 's5-tick-1', file: 'audio/click.wav', from: SCENES.scene5.from + S5_TIMING.tick1Frame, volume: 0.36 });
    cues.push({ id: 's5-tick-0', file: 'audio/click.wav', from: SCENES.scene5.from + S5_TIMING.tick0Frame, volume: 0.38 });
    cues.push({
      id: 's5-unlock-chime',
      file: 'audio/chime.wav',
      from: SCENES.scene5.from + S5_TIMING.flipFrame,
      volume: 0.50,
    });
    cues.push({
      id: 's5-card-pop',
      file: 'audio/pop.wav',
      from: SCENES.scene5.from + S5_TIMING.flipFrame + 14,
      volume: 0.38,
    });
    cues.push({
      id: 's5-exit-whoosh',
      file: 'audio/whoosh.wav',
      from: SCENES.scene5.from + SCENES.scene5.durationInFrames - 20,
      volume: 0.36,
    });

    // Scene 6: Outro wordmark bloom pop
    cues.push({ id: 's6-outro-pop', file: 'audio/pop.wav', from: SCENES.scene6.from + 8, volume: 0.36 });

    return cues;
  }, []);

  return (
    <CameraStage ambientStrength={1} cameraDrift={1}>
      {/* Background music / ambient synth bed with smooth VO ducking */}
      <Audio src={staticFile(BGM_FILE)} volume={computeBgmVolume} />

      {/* Natural English Voiceover Tracks (volume 1.0, strictly non-overlapping) */}
      {VO_TRACKS.map((track) => (
        <Sequence
          key={track.id}
          from={track.from}
          durationInFrames={track.durationInFrames + 12}
          name={`VO: ${track.id}`}
        >
          <Audio src={staticFile(track.file)} volume={1.0} />
        </Sequence>
      ))}

      {/* Procedural UI SFX Cues */}
      {sfxCues.map((cue) => (
        <Sequence key={cue.id} from={cue.from} durationInFrames={120} name={`SFX: ${cue.id}`}>
          <Audio src={staticFile(cue.file)} volume={cue.volume} />
        </Sequence>
      ))}

      {/* Scene 1: Glowing Icon -> 3D App Window Bloom */}
      <Sequence
        from={SCENES.scene1.from}
        durationInFrames={SCENES.scene1.durationInFrames}
        name="Scene 1 - Icon to 3D Window Bloom"
      >
        <Scene1IconReveal durationInFrames={SCENES.scene1.durationInFrames} />
      </Sequence>

      {/* Scene 2: Macro Input, Live /chat & /audit Execution */}
      <Sequence
        from={SCENES.scene2.from}
        durationInFrames={SCENES.scene2.durationInFrames}
        name="Scene 2 - Macro Input & AI Audit"
      >
        <Scene2MacroInput durationInFrames={SCENES.scene2.durationInFrames} />
      </Sequence>

      {/* Scene 3: Singularity Spark Transition (100% Voice-Free) */}
      <Sequence
        from={SCENES.scene3.from}
        durationInFrames={SCENES.scene3.durationInFrames}
        name="Scene 3 - Singularity Spark"
      >
        <Scene3SingularitySpark durationInFrames={SCENES.scene3.durationInFrames} />
      </Sequence>

      {/* Scene 4: Rapid 3-Beat Feature Montage (Overview Hover, Tab Glide, 3D Galaxy + Theme Wipe) */}
      <Sequence
        from={SCENES.scene4.from}
        durationInFrames={SCENES.scene4.durationInFrames}
        name="Scene 4 - Feature Montage & Theme Wipe"
      >
        <Scene4LivingAnalytics durationInFrames={SCENES.scene4.durationInFrames} />
      </Sequence>

      {/* Scene 5: Pre-Launch Gate & 2026-12-26 Birthday Unlock */}
      <Sequence
        from={SCENES.scene5.from}
        durationInFrames={SCENES.scene5.durationInFrames}
        name="Scene 5 - 2026-12-26 Unlock"
      >
        <Scene5PreLaunchUnlock durationInFrames={SCENES.scene5.durationInFrames} />
      </Sequence>

      {/* Scene 6: Glowing Wordmark Outro */}
      <Sequence
        from={SCENES.scene6.from}
        durationInFrames={SCENES.scene6.durationInFrames}
        name="Scene 6 - Glowing Wordmark Outro"
      >
        <Scene6OutroWordmark durationInFrames={SCENES.scene6.durationInFrames} />
      </Sequence>
    </CameraStage>
  );
};
