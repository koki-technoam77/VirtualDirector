// YouTube Data API v3（search.list / videos.list / channels.list）を fetch で呼ぶ。
// キーは引数で受け取る。ここでは環境変数を読まない。
export type RawVideo = { videoId: string; title: string; channelId: string; views: number; durationSec: number };
export type RawChannel = { channelId: string; subscribers: number | null }; // 非公開なら null

export interface YouTube {
  searchShorts(query: string): Promise<string[]>;
  videos(ids: string[]): Promise<RawVideo[]>;
  channels(ids: string[]): Promise<RawChannel[]>;
}

const API = "https://www.googleapis.com/youtube/v3";
const BATCH = 50; // videos.list / channels.list の id は1回50件まで

type Fetch = typeof fetch;

// "PT1M5S" → 65。時間・日がある長い動画も読む。
export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) throw new Error(`YouTube: 長さを読めない: ${iso}`);
  const [d, h, min, s] = m.slice(1).map(x => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

export function createYouTube(apiKey: string, fetchImpl: Fetch = (...a) => fetch(...a)): YouTube {
  async function get(path: string, params: Record<string, string>): Promise<any> {
    const url = `${API}/${path}?${new URLSearchParams({ ...params, key: apiKey })}`;
    const res = await fetchImpl(url);
    const body = await res.text();
    // 失敗の本文にキーが入ることはないが、URL は載せない
    if (!res.ok) throw new Error(`YouTube ${path} ${res.status}: ${body.slice(0, 300)}`);
    return JSON.parse(body);
  }

  async function inBatches<T>(ids: string[], run: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += BATCH) out.push(...(await run(ids.slice(i, i + BATCH))));
    return out;
  }

  return {
    async searchShorts(query) {
      const data = await get("search", {
        part: "snippet", type: "video", q: query, maxResults: "50",
        regionCode: "JP", relevanceLanguage: "ja", videoDuration: "short",
      });
      return (data.items ?? []).map((it: any) => it?.id?.videoId).filter((id: unknown): id is string => typeof id === "string");
    },

    videos: ids => inBatches(ids, async chunk => {
      const data = await get("videos", { part: "snippet,contentDetails,statistics", id: chunk.join(","), maxResults: String(BATCH) });
      return (data.items ?? []).map((it: any): RawVideo => ({
        videoId: it.id,
        title: it.snippet?.title ?? "",
        channelId: it.snippet?.channelId ?? "",
        views: Number(it.statistics?.viewCount ?? 0),
        durationSec: parseIsoDuration(it.contentDetails?.duration ?? "PT0S"),
      }));
    }),

    channels: ids => inBatches(ids, async chunk => {
      const data = await get("channels", { part: "statistics", id: chunk.join(","), maxResults: String(BATCH) });
      return (data.items ?? []).map((it: any): RawChannel => ({
        channelId: it.id,
        subscribers: it.statistics?.hiddenSubscriberCount || it.statistics?.subscriberCount === undefined
          ? null : Number(it.statistics.subscriberCount),
      }));
    }),
  };
}
