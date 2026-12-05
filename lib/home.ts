import { parseIsoDate } from "@/lib/articles";
import type { Video } from "@/lib/videos";

export type HomeItem = { kind: "video"; href: string; title: string; summary: string; publishedAt: string };

// The home lists published videos only, newest first.
export function homeItems(videos: Video[]): HomeItem[] {
  return videos
    .map((v) => ({
      kind: "video" as const,
      href: `/videos/${v.id}`,
      title: v.title,
      summary: v.description,
      publishedAt: v.publishedAt ?? "",
    }))
    .sort((a, b) => parseIsoDate(b.publishedAt) - parseIsoDate(a.publishedAt));
}
