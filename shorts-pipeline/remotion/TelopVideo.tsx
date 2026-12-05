import type { CSSProperties } from "react";
import {
  AbsoluteFill,
  Audio,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { endCardWindow, hookWindow, progressAt, telopRuns, zoomAt } from "../lib/effects";
import { effectCues } from "../lib/sound";
import { captionWindows, type CaptionSpan } from "../lib/telop";
import type { TelopProps } from "./Root";
import { theme } from "./theme";

const MS_PER_SECOND = 1000;

const outlined: CSSProperties = {
  fontFamily: theme.fontStack,
  fontWeight: theme.fontWeight,
  lineHeight: theme.lineHeight,
  color: theme.textColor,
  WebkitTextStroke: `${theme.outlinePx}px ${theme.outlineColor}`,
  paintOrder: "stroke fill",
  overflowWrap: "anywhere",
  textAlign: "center",
};

const Runs = ({ text, emphasis, spans, nowMs }: { text: string; emphasis: string[]; spans?: CaptionSpan[]; nowMs: number }) => (
  <>
    {telopRuns(text, emphasis, spans, nowMs).map((r, i) => (
      <span key={i} style={r.accent ? { color: theme.accentColor } : undefined}>
        {r.text}
      </span>
    ))}
  </>
);

// One caption page. `offset` is the page's first frame on the whole timeline.
const Telop = ({ text, emphasis, spans, offset }: { text: string; emphasis: string[]; spans?: CaptionSpan[]; offset: number }) => {
  const frame = useCurrentFrame(); // frame inside this Sequence
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, durationInFrames: theme.telopPopFrames, config: { damping: 14 } });
  const scale = interpolate(pop, [0, 1], [theme.telopPopFrom, 1]);
  const opacity = interpolate(frame, [0, theme.telopPopFrames / 2], [0, 1], { extrapolateRight: "clamp" });
  const nowMs = ((offset + frame) / fps) * MS_PER_SECOND;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center" }}>
      <div
        style={{
          ...outlined,
          boxSizing: "border-box",
          width: "100%",
          padding: `0 ${theme.sideMargin}px ${theme.bottomMargin}px`,
          fontSize: theme.telopFontSize,
          wordBreak: theme.telopWordBreak as CSSProperties["wordBreak"],
          textWrap: theme.telopTextWrap,
          opacity,
          transform: `scale(${scale})`,
          transformOrigin: "50% 100%",
        }}
      >
        <Runs text={text} emphasis={emphasis} spans={spans} nowMs={nowMs} />
      </div>
    </AbsoluteFill>
  );
};

// Hook title card: frame-based fade in and out.
const HookCard = ({ text, frames }: { text: string; frames: number }) => {
  const frame = useCurrentFrame();
  // Positions must be strictly increasing: fade < frames - fade. Very short cards skip the fade.
  const fade = Math.min(theme.hookFadeFrames, Math.ceil(frames / 2) - 1);
  const opacity =
    fade < 1
      ? 1
      : interpolate(frame, [0, fade, frames - fade, frames], [0, 1, 1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center" }}>
      <div
        style={{
          ...outlined,
          boxSizing: "border-box",
          width: "100%",
          padding: `${theme.hookTop}px ${theme.sideMargin}px 0`,
          fontSize: theme.hookFontSize,
          opacity,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};

const EndCard = ({ name, frames }: { name: string; frames: number }) => {
  const frame = useCurrentFrame();
  const fade = Math.max(1, Math.min(theme.endCardFadeFrames, frames));
  const opacity = interpolate(frame, [0, fade], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill
      style={{ justifyContent: "center", alignItems: "center", backgroundColor: theme.endCardBackdrop, opacity }}
    >
      <div style={{ ...outlined, padding: `0 ${theme.sideMargin}px`, fontSize: theme.endCardFontSize }}>{name}</div>
    </AbsoluteFill>
  );
};

const ProgressBar = ({ total }: { total: number }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end" }}>
      <div style={{ height: theme.progressBarHeight, width: "100%", backgroundColor: theme.progressBarTrack }}>
        <div
          style={{
            height: "100%",
            width: `${progressAt(frame, total) * 100}%`,
            backgroundColor: theme.progressBarColor,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

const Picture = ({ videoFile, scale }: { videoFile: string; scale: number }) => (
  <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: "50% 50%" }}>
    <OffthreadVideo src={staticFile(videoFile)} volume={theme.voiceVolume} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
  </AbsoluteFill>
);

const Sfx = ({ file, at, volume }: { file: string; at: number; volume: number }) => (
  <Sequence from={at} layout="none">
    <Audio src={staticFile(file)} volume={volume} />
  </Sequence>
);

const Sound = (p: TelopProps) => {
  const cues = effectCues({
    hook: p.hook,
    channelName: p.channelName,
    cutFrames: p.cutFrames ?? [],
    totalFrames: p.durationInFrames,
    fps: p.fps,
    hookSeconds: theme.hookSeconds,
    endCardSeconds: theme.endCardSeconds,
    effects: !!p.effects,
  });
  return (
    <>
      {p.musicFile ? <Audio src={staticFile(p.musicFile)} volume={theme.musicVolume} loop /> : null}
      {cues.pop !== null ? <Sfx file="sfx-pop.mp3" at={cues.pop} volume={theme.popVolume} /> : null}
      {cues.whooshes.map((f) => (
        <Sfx key={f} file="sfx-whoosh.mp3" at={f} volume={theme.whooshVolume} />
      ))}
      {cues.ding !== null ? <Sfx file="sfx-ding.mp3" at={cues.ding} volume={theme.dingVolume} /> : null}
    </>
  );
};

const Scene = (props: TelopProps) => {
  const { videoFile, captions, durationInFrames, fps, hook, emphasis, channelName } = props;
  const frame = useCurrentFrame();
  const windows = captionWindows(captions, fps, durationInFrames);
  const scale = zoomAt(frame, windows, durationInFrames, theme.zoomMin, theme.zoomMax);
  const hookAt = hookWindow(hook, durationInFrames, fps, theme.hookSeconds);
  const endAt = endCardWindow(channelName, durationInFrames, fps, theme.endCardSeconds);
  return (
    <AbsoluteFill style={{ backgroundColor: theme.sceneBackground, overflow: "hidden" }}>
      <Picture videoFile={videoFile} scale={scale} />
      {endAt ? (
        <Sequence from={endAt.from} durationInFrames={endAt.duration} layout="none">
          <EndCard name={channelName!.trim()} frames={endAt.duration} />
        </Sequence>
      ) : null}
      {windows.map((w, i) => (
        <Sequence key={i} from={w.from} durationInFrames={w.duration} layout="none">
          <Telop text={w.text} emphasis={emphasis ?? []} spans={w.spans} offset={w.from} />
        </Sequence>
      ))}
      {hookAt ? (
        <Sequence from={hookAt.from} durationInFrames={hookAt.duration} layout="none">
          <HookCard text={hook!.trim()} frames={hookAt.duration} />
        </Sequence>
      ) : null}
      <ProgressBar total={durationInFrames} />
      <Sound {...props} />
    </AbsoluteFill>
  );
};

export const TelopVideo = (props: TelopProps) => <Scene {...props} />;
