import type { BenchmarkVideo } from "../types";
import type { RawChannel, RawVideo } from "../youtube.server";

export const MIN_USABLE = 8, STRONG = 5, WEAK = 3, MIN_VIEWS = 1000, MIN_SUBSCRIBERS = 100, MAX_SECONDS = 60;

// AIを使わない。60秒以下・再生1000以上・登録者数が公開で100以上の動画だけを、再生数÷登録者数で並べる。
export function pickBenchmarks(videos: RawVideo[], channels: RawChannel[]):
  { enough: true; picked: BenchmarkVideo[] } | { enough: false; usable: number } {
  const subs = new Map(channels.map(c => [c.channelId, c.subscribers]));
  const seen = new Set<string>();
  const usable: Omit<BenchmarkVideo, "tier">[] = [];
  for (const v of videos) {
    const subscribers = subs.get(v.channelId);
    if (seen.has(v.videoId)) continue;
    if (v.durationSec > MAX_SECONDS || v.views < MIN_VIEWS) continue;
    if (subscribers == null || subscribers < MIN_SUBSCRIBERS) continue;
    seen.add(v.videoId);
    usable.push({
      videoId: v.videoId, title: v.title, channelId: v.channelId, views: v.views, subscribers,
      ratio: v.views / subscribers, durationSec: v.durationSec,
    });
  }
  if (usable.length < MIN_USABLE) return { enough: false, usable: usable.length };
  const sorted = [...usable].sort((a, b) => b.ratio - a.ratio);
  return {
    enough: true,
    picked: [
      ...sorted.slice(0, STRONG).map(v => ({ ...v, tier: "strong" as const })),
      ...sorted.slice(-WEAK).reverse().map(v => ({ ...v, tier: "weak" as const })),
    ],
  };
}
