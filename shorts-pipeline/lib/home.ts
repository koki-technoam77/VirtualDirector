import { parseIsoDate } from "@/lib/articles";
import { shortPublicUrl, type PublishedShort } from "@/lib/shorts";

export type HomeItem = { kind: "video"; href: string; title: string; summary: string; publishedAt: string };

// The home lists every published short as its own item, newest first. The hook is never shown here.
export function homeItems(published: PublishedShort[]): HomeItem[] {
  return published
    .map(({ videoId, short }) => ({
      kind: "video" as const,
      href: shortPublicUrl(videoId, short.id),
      title: short.title,
      summary: short.description,
      publishedAt: short.publishedAt ?? "",
    }))
    .sort((a, b) => parseIsoDate(b.publishedAt) - parseIsoDate(a.publishedAt));
}
