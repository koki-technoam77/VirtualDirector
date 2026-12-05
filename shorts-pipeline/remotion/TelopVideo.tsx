import { AbsoluteFill, interpolate, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { captionWindows } from "../lib/telop";
import type { TelopProps } from "./Root";

const SIDE_MARGIN = 96;
const BOTTOM_MARGIN = 280; // above the buttons phone apps draw over the bottom of a video
const FONT_SIZE = 72;
const LINE_HEIGHT = 1.3;
const OUTLINE = 10;
const FADE_FRAMES = 4;
const HOOK_SECONDS = 2;
const HOOK_FADE_FRAMES = 6;
const HOOK_FONT_SIZE = 96;
const HOOK_TOP = 360;
const FONT_STACK =
  '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", Meiryo, "Helvetica Neue", Arial, sans-serif';

const Telop = ({ text }: { text: string }) => {
  const frame = useCurrentFrame(); // frame inside this Sequence
  const opacity = interpolate(frame, [0, FADE_FRAMES], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center" }}>
      <div
        style={{
          boxSizing: "border-box",
          width: "100%",
          padding: `0 ${SIDE_MARGIN}px ${BOTTOM_MARGIN}px`,
          textAlign: "center",
          fontFamily: FONT_STACK,
          fontWeight: 900,
          fontSize: FONT_SIZE,
          lineHeight: LINE_HEIGHT,
          color: "#fff",
          WebkitTextStroke: `${OUTLINE}px #111`,
          paintOrder: "stroke fill",
          overflowWrap: "anywhere",
          opacity,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};

// Hook title card: frame-based fade in and out over the first HOOK_SECONDS.
const HookCard = ({ text, frames }: { text: string; frames: number }) => {
  const frame = useCurrentFrame();
  const fade = Math.min(HOOK_FADE_FRAMES, Math.floor(frames / 2));
  const opacity = interpolate(frame, [0, fade, frames - fade, frames], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center" }}>
      <div
        style={{
          boxSizing: "border-box",
          width: "100%",
          padding: `${HOOK_TOP}px ${SIDE_MARGIN}px 0`,
          textAlign: "center",
          fontFamily: FONT_STACK,
          fontWeight: 900,
          fontSize: HOOK_FONT_SIZE,
          lineHeight: LINE_HEIGHT,
          color: "#fff",
          WebkitTextStroke: `${OUTLINE}px #111`,
          paintOrder: "stroke fill",
          overflowWrap: "anywhere",
          opacity,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};

export const TelopVideo = ({ videoFile, captions, durationInFrames, fps, hook }: TelopProps) => (
  <AbsoluteFill style={{ backgroundColor: "#000" }}>
    <OffthreadVideo src={staticFile(videoFile)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    {captionWindows(captions, fps, durationInFrames).map((w, i) => (
      <Sequence key={i} from={w.from} durationInFrames={w.duration} layout="none">
        <Telop text={w.text.trim()} />
      </Sequence>
    ))}
    {hook?.trim() ? (
      <Sequence from={0} durationInFrames={Math.min(durationInFrames, Math.round(HOOK_SECONDS * fps))} layout="none">
        <HookCard text={hook.trim()} frames={Math.min(durationInFrames, Math.round(HOOK_SECONDS * fps))} />
      </Sequence>
    ) : null}
  </AbsoluteFill>
);
