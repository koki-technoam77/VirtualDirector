import type { Gemini } from "../app/lib/gemini.server";

// 決まった返事を順に返す偽の Gemini。呼ばれた引数を calls に残す。
export function fakeGemini(replies: unknown[]): Gemini & { calls: Array<Parameters<Gemini["json"]>[0]> } {
  const calls: Array<Parameters<Gemini["json"]>[0]> = [];
  let i = 0;
  return {
    calls,
    async json<T>(args: Parameters<Gemini["json"]>[0]): Promise<T> {
      calls.push(args);
      if (i >= replies.length) throw new Error("fakeGemini: 用意した返事を使い切りました");
      return replies[i++] as T;
    },
    async uploadFile() {
      return { uri: "files/fake", mimeType: "video/mp4", expiresAt: "2099-01-01T00:00:00Z" };
    },
  };
}

// A fake fetch that records requests and answers from a fixed handler.
export function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>): typeof fetch & { calls: Array<{ url: string; init: RequestInit }> } {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  };
  return Object.assign(impl, { calls }) as typeof fetch & { calls: Array<{ url: string; init: RequestInit }> };
}
