import type { Gemini } from "../app/lib/gemini.server";
import type { Db } from "../app/lib/db.server";
import type { RawChannel, RawVideo, YouTube } from "../app/lib/youtube.server";
import type { BenchmarkVideo, Rubric } from "../app/lib/types";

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

// 決まった結果を返す偽の YouTube。searchShorts に来た検索語を queries に残す。
export function fakeYouTube(opts: {
  searchResults?: Record<string, string[]>; throwOnSearch?: Error; videos?: RawVideo[]; channels?: RawChannel[];
}): YouTube & { queries: string[] } {
  const queries: string[] = [];
  return {
    queries,
    async searchShorts(query) {
      queries.push(query);
      if (opts.throwOnSearch) throw opts.throwOnSearch;
      return opts.searchResults?.[query] ?? [];
    },
    async videos(ids) { return (opts.videos ?? []).filter(v => ids.includes(v.videoId)); },
    async channels(ids) { return (opts.channels ?? []).filter(c => ids.includes(c.channelId)); },
  };
}

// メモリ上の偽の Db。rubrics・benchmark_videos への保存先は saved に残る。
export function fakeDb(init: { rubrics?: Record<string, Rubric> } = {}): Db & { saved: { rubrics: Record<string, Rubric>; benchmarks: BenchmarkVideo[] } } {
  const saved = { rubrics: { ...(init.rubrics ?? {}) }, benchmarks: [] as BenchmarkVideo[] };
  const unused = () => { throw new Error("fakeDb: このメソッドは未実装"); };
  return {
    saved,
    d1: undefined as unknown as D1Database,
    projectExists: unused, getTake: unused, insertTake: unused,
    listBenchmarks: unused, listPlaybookRules: unused, createProject: unused, getProject: unused, setProjectStep: unused,
    saveSiteProfile: unused, markNeedsDescription: unused, markFailed: unused, restartResearch: unused, submitDescription: unused,
    replaceProposals: unused, listProposals: unused, chooseProposal: unused, getProjectState: unused,
    claimGeneration: unused, setGenerationJob: unused, releaseGeneration: unused, generationJobBelongs: unused,
    async getRubric(industry) { return saved.rubrics[industry] ?? null; },
    async saveRubric(rubric) { saved.rubrics[rubric.industry] = rubric; },
    async saveBenchmarks(_industry, videos) { saved.benchmarks.push(...videos); },
  };
}
