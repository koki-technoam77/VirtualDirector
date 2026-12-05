import { Composition, type CalculateMetadataFunction } from "remotion";
import { TELOP_FPS, TELOP_HEIGHT, TELOP_WIDTH, type Caption } from "../lib/telop";
import { TelopVideo } from "./TelopVideo";

export type TelopProps = {
  videoFile: string; // file name inside the bundle's public dir
  captions: Caption[];
  hook?: string; // title card over the first seconds
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
};

const defaultProps: TelopProps = {
  videoFile: "cut.mp4",
  captions: [],
  durationInFrames: TELOP_FPS,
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
