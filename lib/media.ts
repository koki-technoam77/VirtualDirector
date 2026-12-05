import { execFile } from "node:child_process";

const AUDIO_SAMPLE_RATE = "16000";
const FFMPEG_TIMEOUT_MS = 10 * 60_000;

// The only place ffmpeg is called. Arguments are an array, never a shell string.
// Paths are built by code from the video id, not taken from user input.
export function extractAudio(sourcePath: string, outPath: string): Promise<void> {
  const args = ["-y", "-i", sourcePath, "-vn", "-ac", "1", "-ar", AUDIO_SAMPLE_RATE, "-f", "mp3", outPath];
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS }, (err) => {
      if (!err) return resolve();
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      reject(new Error(missing ? "ffmpeg is not installed" : "ffmpeg could not read this recording"));
    });
  });
}
