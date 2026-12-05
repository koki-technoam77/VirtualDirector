import { expect, test } from "vitest";
import { createYouTube, parseIsoDuration } from "../app/lib/youtube.server";

function fakeFetch(body: unknown, status = 200) {
  const urls: string[] = [];
  const f = (async (url: string) => { urls.push(String(url)); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  return { f, urls };
}

test("長さ：時間つきも読める", () => {
  expect(parseIsoDuration("PT1H2M3S")).toBe(3723);
  expect(parseIsoDuration("PT0S")).toBe(0);
  expect(() => parseIsoDuration("abc")).toThrow();
});
test("searchShorts：日本・日本語・短い動画で検索し、動画IDだけ返す", async () => {
  const { f, urls } = fakeFetch({ items: [{ id: { videoId: "a" } }, { id: { kind: "youtube#channel" } }, { id: { videoId: "b" } }] });
  expect(await createYouTube("K", f).searchShorts("歯科 ショート")).toEqual(["a", "b"]);
  const u = new URL(urls[0]);
  expect(u.pathname).toBe("/youtube/v3/search");
  expect(Object.fromEntries(u.searchParams)).toMatchObject({
    q: "歯科 ショート", type: "video", regionCode: "JP", relevanceLanguage: "ja", videoDuration: "short", key: "K",
  });
});
test("videos：再生数と長さを数にして返す", async () => {
  const { f, urls } = fakeFetch({ items: [{ id: "a", snippet: { title: "t", channelId: "c" }, contentDetails: { duration: "PT45S" }, statistics: { viewCount: "12345" } }] });
  expect(await createYouTube("K", f).videos(["a"])).toEqual([{ videoId: "a", title: "t", channelId: "c", views: 12345, durationSec: 45 }]);
  expect(new URL(urls[0]).searchParams.get("id")).toBe("a");
});
test("videos：50件ずつに分けて呼ぶ", async () => {
  const { f, urls } = fakeFetch({ items: [] });
  await createYouTube("K", f).videos(Array.from({ length: 120 }, (_, i) => `v${i}`));
  expect(urls).toHaveLength(3);
});
test("channels：登録者数が非公開なら null", async () => {
  const { f } = fakeFetch({ items: [
    { id: "a", statistics: { subscriberCount: "500", hiddenSubscriberCount: false } },
    { id: "b", statistics: { hiddenSubscriberCount: true } },
  ] });
  expect(await createYouTube("K", f).channels(["a", "b"])).toEqual([{ channelId: "a", subscribers: 500 }, { channelId: "b", subscribers: null }]);
});
test("APIの失敗は例外にする（URL＝キーは載せない）", async () => {
  const { f } = fakeFetch({ error: { message: "quotaExceeded" } }, 403);
  const err = await createYouTube("SECRETKEY", f).searchShorts("x").then(() => new Error("no throw"), (e: Error) => e);
  expect(err.message).toContain("403");
  expect(err.message).not.toContain("SECRETKEY");
});
