// `npm run studio`: opens Remotion Studio on the TelopVideo composition with a generated sample
// clip and sample captions (see remotion/Root.tsx). Edit remotion/theme.ts and the preview updates.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const publicDir = path.join(root, ".studio", "public");
const sample = path.join(publicDir, "sample.mp4");
fs.mkdirSync(publicDir, { recursive: true });
if (!fs.existsSync(sample)) {
  execFileSync(
    "ffmpeg",
    [
      "-y", "-f", "lavfi", "-i", "testsrc=size=1280x720:rate=30:duration=5",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=5",
      "-shortest", "-pix_fmt", "yuv420p", "-f", "mp4", sample,
    ],
    { stdio: "ignore" },
  );
}
const version = JSON.parse(fs.readFileSync(path.join(root, "node_modules", "remotion", "package.json"), "utf8")).version;
const child = spawn(
  "npx",
  ["--yes", `@remotion/cli@${version}`, "studio", "remotion/index.ts", `--public-dir=${publicDir}`],
  { cwd: root, stdio: "inherit" },
);
child.on("exit", (code) => process.exit(code ?? 0));
