// すべての Gemini 呼び出しはここを通る。Interactions API を REST（fetch）で呼ぶ。
// 公式 JS SDK は使わない：Workers で動くことを docs から確認できなかったため。
export const MODELS = { judge: "gemini-4-carbon", editor: "gemini-4-neon" } as const;

export type VideoInput = { uri: string; mimeType?: string; startSec?: number; endSec?: number; transcriptOnly?: boolean };

export interface Gemini {
  // timeoutMs: 1回のHTTP呼び出しの上限。省くと上限なし（json() の再試行は1回ごとに数える）
  // deadlineAt: 呼び出し全体の期限（epoch ms）。再試行も含め、残りが MIN_ATTEMPT_MS 未満なら次の呼び出しは始めずに失敗する。省くと従来どおり
  // thinkingLevel: docs（ai.google.dev/gemini-api/docs/thinking）の generation_config.thinking_level。省くとモデルの既定
  json<T>(args: { model: string; system?: string; text: string; videos?: VideoInput[]; schema: object; thinkingLevel?: "low" | "medium" | "high"; timeoutMs?: number; deadlineAt?: number }): Promise<T>;
  uploadFile(args: { body: ReadableStream; sizeBytes: number; mimeType: string; name: string }):
    Promise<{ uri: string; mimeType: string; expiresAt: string }>;
}

export const MIN_ATTEMPT_MS = 20_000;

// 1回のHTTP呼び出しに使える上限（ミリ秒）。undefined は上限なし、null は残りが足りず呼び出しを始めないこと
export function attemptTimeout(timeoutMs: number | undefined, deadlineAt: number | undefined, now: number): number | undefined | null {
  if (deadlineAt === undefined) return timeoutMs;
  const remaining = deadlineAt - now;
  if (remaining < MIN_ATTEMPT_MS) return null;
  return timeoutMs === undefined ? remaining : Math.min(timeoutMs, remaining);
}

// 中断の例外は URL を含みうるので、固定の文にする
const timeoutError = (ms: number) => new Error(`Gemini の返事が${ms}ミリ秒以内に来なかった`);

const API = "https://generativelanguage.googleapis.com";
const FILE_POLL_MS = 3000;
const FILE_POLL_MAX = 100; // 約5分

type Fetch = typeof fetch;

export function createGemini(apiKey: string, fetchImpl: Fetch = (...a) => fetch(...a), now: () => number = Date.now): Gemini {
  const headers = { "x-goog-api-key": apiKey, "Content-Type": "application/json" };
  // docs の REST 例（テキスト入力・response_format）は v1beta + この版指定。/v1 は text 入力を受けない（実機で確認）
  const interactionHeaders = { ...headers, "Api-Revision": "2026-05-20" };

  async function call(path: string, init: RequestInit): Promise<any> {
    const res = await fetchImpl(`${API}${path}`, init);
    const body = await res.text();
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${body.slice(0, 500)}`);
    return body ? JSON.parse(body) : {};
  }

  function videoPart(v: VideoInput) {
    const processing: Record<string, unknown> = { type: "static" };
    if (v.startSec !== undefined) processing.start_offset = `${v.startSec}s`;
    if (v.endSec !== undefined) processing.end_offset = `${v.endSec}s`;
    if (v.transcriptOnly) processing.content_layers = ["transcript"];
    const part: Record<string, unknown> = { type: "video", uri: v.uri, processing };
    if (v.mimeType) part.mime_type = v.mimeType;
    return part;
  }

  async function once(args: Parameters<Gemini["json"]>[0]): Promise<string> {
    // docs: 動画1本とテキストを渡すときは、テキストを動画のあとに置く
    const input = [...(args.videos ?? []).map(videoPart), { type: "text", text: args.text }];
    const payload: Record<string, unknown> = {
      model: args.model,
      input,
      response_format: { type: "text", mime_type: "application/json", schema: args.schema },
    };
    if (args.system) payload.system_instruction = args.system;
    if (args.thinkingLevel) payload.generation_config = { thinking_level: args.thinkingLevel };
    const init: RequestInit = { method: "POST", headers: interactionHeaders, body: JSON.stringify(payload) };
    const limit = attemptTimeout(args.timeoutMs, args.deadlineAt, now());
    if (limit === null) throw timeoutError(Math.max(0, args.deadlineAt! - now()));
    if (limit !== undefined) init.signal = AbortSignal.timeout(limit);
    let out: any;
    try {
      out = await call("/v1beta/interactions", init);
    } catch (e) {
      if (limit !== undefined && (e as Error)?.name === "TimeoutError") throw timeoutError(limit);
      throw e;
    }
    return outputText(out);
  }

  return {
    async json<T>(args: Parameters<Gemini["json"]>[0]): Promise<T> {
      let lastProblem = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        const text = await once(args);
        try {
          const value = JSON.parse(text);
          const problem = validateAgainst(args.schema, value, "$");
          if (!problem) return value as T;
          lastProblem = problem;
        } catch {
          lastProblem = "JSONとして読めない";
        }
      }
      throw new Error(`Gemini の返事がスキーマに合いません（2回試した）: ${lastProblem}`);
    },

    async uploadFile({ body, sizeBytes, mimeType, name }) {
      const start = await fetchImpl(`${API}/upload/v1beta/files`, {
        method: "POST",
        headers: {
          ...headers,
          "X-Goog-Upload-Protocol": "resumable",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Length": String(sizeBytes),
          "X-Goog-Upload-Header-Content-Type": mimeType,
        },
        body: JSON.stringify({ file: { display_name: name } }),
      });
      if (!start.ok) throw new Error(`Gemini upload start ${start.status}: ${(await start.text()).slice(0, 500)}`);
      const uploadUrl = start.headers.get("x-goog-upload-url");
      if (!uploadUrl) throw new Error("Gemini upload: x-goog-upload-url が返ってこなかった");

      // Workers は長さ不明のストリームを送れないので、長さを固定したストリームに流し込む
      let sendBody: ReadableStream = body;
      const Fixed = (globalThis as any).FixedLengthStream;
      if (Fixed) {
        const fixed = new Fixed(sizeBytes);
        void body.pipeTo(fixed.writable);
        sendBody = fixed.readable;
      }
      const done = await fetchImpl(uploadUrl, {
        method: "POST",
        headers: {
          "Content-Length": String(sizeBytes),
          "X-Goog-Upload-Offset": "0",
          "X-Goog-Upload-Command": "upload, finalize",
        },
        body: sendBody,
        // @ts-expect-error Node の fetch はストリーム送信に duplex を要求する
        duplex: "half",
      });
      const doneText = await done.text();
      if (!done.ok) throw new Error(`Gemini upload ${done.status}: ${doneText.slice(0, 500)}`);
      let file = JSON.parse(doneText).file;

      // 動画は ACTIVE になるまで使えない（docs の待ち方）
      for (let i = 0; file.state !== "ACTIVE" && i < FILE_POLL_MAX; i++) {
        if (file.state === "FAILED") throw new Error("Gemini のファイル処理に失敗した");
        await new Promise(r => setTimeout(r, FILE_POLL_MS));
        file = await call(`/v1beta/${file.name}`, { headers: { "x-goog-api-key": apiKey } });
      }
      if (file.state !== "ACTIVE") throw new Error("Gemini のファイル処理が終わらなかった");
      return { uri: file.uri, mimeType: file.mimeType ?? mimeType, expiresAt: file.expirationTime };
    },
  };
}

// 返事から本文を取り出す。docs の形は steps[].content[].text（model_output）。古い形の outputs[] も受ける。
export function outputText(interaction: any): string {
  const texts: string[] = [];
  for (const step of interaction?.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const c of step.content ?? []) if (c.type === "text" && typeof c.text === "string") texts.push(c.text);
  }
  for (const o of interaction?.outputs ?? []) if (o.type === "text" && typeof o.text === "string") texts.push(o.text);
  if (typeof interaction?.output_text === "string") texts.push(interaction.output_text);
  if (texts.length === 0) throw new Error("Gemini の返事に本文がなかった");
  return texts.join("");
}

// スキーマの部分集合（type / properties / required / items / enum）だけ確かめる。合わなければ理由を返す。
export function validateAgainst(schema: any, value: unknown, path: string): string | null {
  if (!schema || typeof schema !== "object") return null;
  if (schema.enum && !schema.enum.includes(value)) return `${path}: 列挙の外`;
  const t = schema.type;
  if (t === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return `${path}: objectではない`;
    for (const k of schema.required ?? []) if (!(k in (value as object))) return `${path}.${k}: 足りない`;
    for (const [k, sub] of Object.entries(schema.properties ?? {})) {
      if (k in (value as object)) {
        const p = validateAgainst(sub, (value as any)[k], `${path}.${k}`);
        if (p) return p;
      }
    }
  } else if (t === "array") {
    if (!Array.isArray(value)) return `${path}: arrayではない`;
    for (let i = 0; i < value.length; i++) {
      const p = validateAgainst(schema.items, value[i], `${path}[${i}]`);
      if (p) return p;
    }
  } else if (t === "string" && typeof value !== "string") return `${path}: stringではない`;
  else if (t === "number" && typeof value !== "number") return `${path}: numberではない`;
  else if (t === "integer" && !Number.isInteger(value)) return `${path}: integerではない`;
  else if (t === "boolean" && typeof value !== "boolean") return `${path}: booleanではない`;
  return null;
}
