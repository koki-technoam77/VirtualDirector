// Really renders a 3-second generated clip with two caption pages. Not part of `npm test`.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderTelops } from "../lib/telop-render.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "telop-smoke-"));
const input = path.join(dir, "input.mp4");
const output = path.join(dir, "telop-smoke.mp4");
execFileSync("ffmpeg", [
  "-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30:duration=3",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
  "-shortest", "-pix_fmt", "yuv420p", "-f", "mp4", input,
]);
await renderTelops({
  sourcePath: input,
  outPath: output,
  durationInFrames: 90,
  captions: [
    { text: "The first telop page", startMs: 0, endMs: 1500 },
    { text: "二つ目のテロップです。", startMs: 1500, endMs: 3000 },
  ],
});
console.log(output);
