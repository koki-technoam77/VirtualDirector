import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { extractAudio } from "@/lib/media";
import { NO_SPEECH_MESSAGE } from "@/lib/video-messages";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const root = fs.mkdtempSync(path.join(os.tmpdir(), "media-test-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const VIDEO = ["-f", "lavfi", "-i", "color=c=black:s=64x64:d=1"];
const AUDIO = ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"];
const make = (name: string, inputs: string[]) => {
  const out = path.join(root, name);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...inputs, "-shortest", out]);
  return out;
};

describe.skipIf(!hasFfmpeg)("extractAudio", () => {
  it("extracts the audio of a recording that has sound", async () => {
    const out = path.join(root, "with-sound.mp3");
    await extractAudio(make("with-sound.mp4", [...VIDEO, ...AUDIO]), out);
    expect(fs.statSync(out).size).toBeGreaterThan(0);
  });

  it("says there is no speech when the recording has no audio track", async () => {
    const source = make("silent.mp4", VIDEO);
    await expect(extractAudio(source, path.join(root, "silent.mp3"))).rejects.toThrow(NO_SPEECH_MESSAGE);
  });

  it("still says the recording could not be read when it is not media", async () => {
    const source = path.join(root, "not-media.mp4");
    fs.writeFileSync(source, "not a video");
    await expect(extractAudio(source, path.join(root, "x.mp3"))).rejects.toThrow("ffmpeg could not read this recording");
  });
});
