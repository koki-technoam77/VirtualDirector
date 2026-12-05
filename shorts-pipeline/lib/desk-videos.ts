import fs from "node:fs";
import path from "node:path";
import { parseIsoDate } from "@/lib/dates";
import { readVideo, VIDEO_ID, type Video } from "@/lib/videos";

// Every video that exists on disk, newest created first.
export function listDeskVideos(root = process.cwd()): Video[] {
  let ids: string[] = [];
  try {
    ids = fs.readdirSync(path.join(root, "content", "videos")).filter((n) => VIDEO_ID.test(n));
  } catch {
    return [];
  }
  return ids
    .map((id) => readVideo(id, root))
    .filter((v): v is Video => v !== null)
    .sort((a, b) => (parseIsoDate(b.createdAt) || 0) - (parseIsoDate(a.createdAt) || 0));
}
