import { Composition, type CalculateMetadataFunction } from "remotion";
import { TELOP_FPS, TELOP_HEIGHT, TELOP_WIDTH, type Caption } from "../lib/telop";
import { TelopVideo } from "./TelopVideo";

export type TelopProps = {
  videoFile: string; // file name inside the bundle's public dir
  captions: Caption[];
  hook?: string; // title card over the first seconds
  emphasis?: string[]; // words drawn in the accent colour (already checked against the transcript)
  channelName?: string; // end card text
  cutFrames?: number[]; // frames where a cut between kept ranges happens
  musicFile?: string; // file in the public dir; empty = no music
  effects?: boolean; // pop, whoosh, ding (sfx-*.mp3 in the public dir)
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
};

// Studio sample: `npm run studio` generates public/sample.mp4 (5 s) next to these captions.
const SAMPLE_SECONDS = 5;
const sampleCaptions: Caption[] = [
  {
    text: "Small habits change everything.",
    startMs: 0,
    endMs: 2500,
    clipStartMs: 0,
    clipEndMs: 5000,
    spans: [
      { text: "Small ", startMs: 0, endMs: 500 },
      { text: "habits ", startMs: 500, endMs: 1200 },
      { text: "change ", startMs: 1200, endMs: 1900 },
      { text: "everything.", startMs: 1900, endMs: 2500 },
    ],
  },
  { text: "二つ目のテロップです。", startMs: 2500, endMs: 5000, clipStartMs: 0, clipEndMs: 5000 },
];

const defaultProps: TelopProps = {
  videoFile: "sample.mp4",
  captions: sampleCaptions,
  hook: "Sample hook title",
  emphasis: ["habits"],
  channelName: "Sample Channel",
  durationInFrames: TELOP_FPS * SAMPLE_SECONDS,
  fps: TELOP_FPS,
  width: TELOP_WIDTH,
  height: TELOP_HEIGHT,
};

// Size, fps and duration all come from the input props.
const calculateMetadata: CalculateMetadataFunction<TelopProps> = ({ props }) => ({
  durationInFrames: props.durationInFrames,
  fps: props.fps,
  width: props.width,
  height: props.height,
});

export const RemotionRoot = () => (
  <Composition
    id="TelopVideo"
    component={TelopVideo}
    durationInFrames={defaultProps.durationInFrames}
    fps={defaultProps.fps}
    width={defaultProps.width}
    height={defaultProps.height}
    defaultProps={defaultProps}
    calculateMetadata={calculateMetadata}
  />
);
