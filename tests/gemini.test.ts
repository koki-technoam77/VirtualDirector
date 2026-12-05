import { expect, test } from "vitest";
import { createGemini } from "../app/lib/gemini.server";

const schema = { type: "object", properties: { a: { type: "number" } }, required: ["a"] };
const reply = (text: string) =>
  new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "text", text }] }] }), { status: 200 });

function fakeFetch(texts: string[]) {
  const calls: any[] = [];
  const f = (async (url: string, init: any) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return reply(texts[calls.length - 1]);
  }) as unknown as typeof fetch;
  return { f, calls };
}

test("スキーマに合わない返事は1回だけやり直す", async () => {
  const { f, calls } = fakeFetch(['{"a":"x"}', '{"a":1}']);
  const out = await createGemini("k", f).json<{ a: number }>({ model: "m", text: "t", schema });
  expect(out.a).toBe(1);
  expect(calls).toHaveLength(2);
});
test("2回続けて合わなければ例外を投げる", async () => {
  const { f, calls } = fakeFetch(["{}", "not json"]);
  await expect(createGemini("k", f).json({ model: "m", text: "t", schema })).rejects.toThrow("スキーマに合いません");
  expect(calls).toHaveLength(2);
});
test("動画の区間指定と文字起こしだけの指定を送る", async () => {
  const { f, calls } = fakeFetch(['{"a":1}']);
  await createGemini("k", f).json({
    model: "m", text: "t", schema,
    videos: [{ uri: "https://www.youtube.com/watch?v=x", startSec: 10, endSec: 20, transcriptOnly: true }],
  });
  const [video, text] = calls[0].body.input;
  expect(video).toEqual({ type: "video", uri: "https://www.youtube.com/watch?v=x",
    processing: { type: "static", start_offset: "10s", end_offset: "20s", content_layers: ["transcript"] } });
  expect(text.type).toBe("text");
});
test("考える深さ（thinkingLevel）を渡したときだけ generation_config.thinking_level を送る", async () => {
  const { f, calls } = fakeFetch(['{"a":1}', '{"a":1}']);
  const g = createGemini("k", f);
  await g.json({ model: "m", text: "t", schema, thinkingLevel: "low" });
  await g.json({ model: "m", text: "t", schema });
  expect(calls[0].body.generation_config).toEqual({ thinking_level: "low" });
  expect(calls[1].body.generation_config).toBeUndefined();
});
test("timeoutMs を渡すと、返事が来ない呼び出しを中断し、URL を含まない固定の文で失敗する", async () => {
  const f = ((_url: string, init: any) => new Promise((_res, rej) => {
    init.signal.addEventListener("abort", () => rej(init.signal.reason));
  })) as unknown as typeof fetch;
  const err = (await createGemini("secret-key", f).json({ model: "m", text: "t", schema, timeoutMs: 20 }).catch((e: unknown) => e)) as Error;
  expect(err).toBeInstanceOf(Error);
  expect(err.message).toContain("20ミリ秒");
  expect(err.message).not.toMatch(/https?:|secret-key/);
});
test("timeoutMs を省くと signal を付けない", async () => {
  let signal: unknown = "unset";
  const f = (async (_u: string, init: any) => { signal = init.signal; return reply('{"a":1}'); }) as unknown as typeof fetch;
  await createGemini("k", f).json({ model: "m", text: "t", schema });
  expect(signal).toBeUndefined();
});
