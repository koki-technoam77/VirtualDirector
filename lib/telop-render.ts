import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Caption } from "./telop";

// The only place Remotion is called. Type-only imports keep this file loadable by plain node.
export type TelopJob = {
  sourcePath: string; // the cut and joined video (any size)
  outPath: string;
  captions: Caption[];
  durationInFrames: number;
  hook?: string; // on-screen title card at the start (never the expert's words)
  emphasis?: string[]; // already checked against the kept transcript text
  channelName?: string; // end card text; no name, no end card
  cutFrames?: number[]; // output frames where a kept range after the first starts
  musicPath?: string; // absolute path of the chosen track; absent = no music
  effects?: boolean; // pop, whoosh and ding; absent = off
  sfx?: { pop: string; whoosh: string; ding: string }; // absolute paths of the CC0 files
};

const COMPOSITION_ID = "TelopVideo";
const SOURCE_NAME = "cut.mp4";
const FPS = 30;
const WIDTH = 1080;
const HEIGHT = 1920;

// Remotion reads local files through its public dir: link the cut video into a temp one.
function link(from: string, to: string) {
  try {
    fs.linkSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
  }
}

function exposeSource(sourcePath: string, job: TelopJob): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "telop-public-"));
  link(sourcePath, path.join(dir, SOURCE_NAME));
  if (job.musicPath) link(job.musicPath, path.join(dir, "music.mp3"));
  if (job.effects && job.sfx) {
    for (const [kind, file] of Object.entries(job.sfx)) link(file, path.join(dir, `sfx-${kind}.mp3`));
  }
  return dir;
}

export async function renderTelops(job: TelopJob, root = process.cwd()): Promise<void> {
  const { bundle } = await import("@remotion/bundler");
  const { renderMedia, selectComposition } = await import("@remotion/renderer");
  const publicDir = exposeSource(job.sourcePath, job);
  try {
    const serveUrl = await bundle({ entryPoint: path.join(root, "remotion", "index.ts"), publicDir });
    const inputProps = {
      videoFile: SOURCE_NAME,
      captions: job.captions,
      hook: job.hook ?? "",
      emphasis: job.emphasis ?? [],
      channelName: job.channelName ?? "",
      cutFrames: job.cutFrames ?? [],
      musicFile: job.musicPath ? "music.mp3" : "",
      effects: !!job.effects && !!job.sfx,
      durationInFrames: job.durationInFrames,
      fps: FPS,
      width: WIDTH,
      height: HEIGHT,
    };
    const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps });
    await renderMedia({ composition, serveUrl, codec: "h264", outputLocation: job.outPath, inputProps, overwrite: true });
  } finally {
    fs.rmSync(publicDir, { recursive: true, force: true });
  }
}
