import fs from "node:fs";
import path from "node:path";

export const MUSIC_DIR = ["assets", "bgm"];
export const SFX_DIR = ["assets", "sfx"];
export const SFX_FILES = { pop: "pop-1.mp3", whoosh: "whoosh-3.mp3", ding: "ding-soft.mp3" } as const;

export const musicPath = (file: string, root = process.cwd()) => path.join(root, ...MUSIC_DIR, file);

// Track file names in the music folder; a missing or empty folder is normal.
export function listMusic(root = process.cwd()): string[] {
  try {
    return fs
      .readdirSync(path.join(root, ...MUSIC_DIR))
      .filter((n) => n.toLowerCase().endsWith(".mp3"))
      .sort();
  } catch {
    return [];
  }
}

// The model's pick counts only when it names a file that exists; otherwise no music.
export function acceptMusic(pick: unknown, available: string[]): string | undefined {
  if (typeof pick !== "string") return undefined;
  const name = pick.trim();
  return available.includes(name) ? name : undefined;
}
