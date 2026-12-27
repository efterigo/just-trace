import React from 'react';
import { Composition } from 'remotion';
import { JustTraceTrailer } from './JustTraceTrailer';
import { FPS, TOTAL_FRAMES } from './audioManifest';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="JustTraceSquare"
        component={JustTraceTrailer}
        durationInFrames={TOTAL_FRAMES}
        fps={FPS}
        width={1080}
        height={1080}
      />
      <Composition
        id="JustTraceWide"
        component={JustTraceTrailer}
        durationInFrames={TOTAL_FRAMES}
        fps={FPS}
        width={1920}
        height={1080}
      />
    </>
  );
};
