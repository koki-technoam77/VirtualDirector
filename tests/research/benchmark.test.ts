import { expect, test } from "vitest";
import { parseIsoDuration } from "../../app/lib/youtube.server";
import { pickBenchmarks } from "../../app/lib/research/benchmark";
import type { RawChannel, RawVideo } from "../../app/lib/youtube.server";

const v = (id: string, views: number, sec = 30, ch = id): RawVideo => ({ videoId: id, title: id, channelId: ch, views, durationSec: sec });
const c = (id: string, subs: number | null): RawChannel => ({ channelId: id, subscribers: subs });

test("長さを読む", () => {
  expect(parseIsoDuration("PT1M5S")).toBe(65);
  expect(parseIsoDuration("PT45S")).toBe(45);
});
test("使える動画が8本あれば、比の上位5本と下位3本を選ぶ", () => {
  const videos = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => v(`v${n}`, n * 10000));
  const channels = videos.map(x => c(x.channelId, 1000));
  const r = pickBenchmarks(videos, channels);
  expect(r.enough).toBe(true);
  if (r.enough) {
    expect(r.picked.filter(p => p.tier === "strong").map(p => p.videoId)).toEqual(["v9", "v8", "v7", "v6", "v5"]);
    expect(r.picked.filter(p => p.tier === "weak").map(p => p.videoId)).toEqual(["v1", "v2", "v3"]);
    expect(r.picked[0].ratio).toBe(90);
  }
});
test("長い動画、再生の少ない動画、登録者数が非公開・少ないチャンネルは使わない", () => {
  const videos = [v("long", 50000, 61), v("few", 999), v("hidden", 50000), v("tiny", 50000), v("ok", 50000)];
  const channels = [c("long", 1000), c("few", 1000), c("hidden", null), c("tiny", 99), c("ok", 1000)];
  expect(pickBenchmarks(videos, channels)).toEqual({ enough: false, usable: 1 });
});
