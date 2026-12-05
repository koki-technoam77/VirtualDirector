# Video Factory 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**目標：** サイトのURLを入れると、動画の提案と台本が出て、撮った動画からショート動画3本が作られ、評価と作り直しが3版まで回るプロトタイプを Cloudflare 上で公開する。

**構成：** Cloudflare Workers の上に React Router のアプリを1つ置く。時間のかかる処理は Cloudflare Workflows の2本（調査・工場）で進め、動画の書き出しは Cloudflare Containers の中の ffmpeg が行う。AIの呼び出しはすべて `app/lib/gemini.server.ts` を通し、AIを使う関数は `Gemini` を引数で受け取るので、テストでは偽物に差し替えられる。

**使うもの：** React Router（`create-cloudflare` が入れる版。2026-12 時点で v8）、TypeScript、Cloudflare Workers / D1 / R2 / Workflows / Containers、ffmpeg、Gemini API（Interactions API）、YouTube Data API v3、Vitest、pnpm。

**設計書：** [docs/design.md](design.md)。この計画は設計書を前提にしています。実装する人は両方を読んでください。

## 外部のAPIについての注意

Cloudflare Containers と Gemini API は、2026年に呼び出し方が大きく変わっています。**記憶で書かず、書く前に必ず下のページを読んでください。** この計画が決めているのは、私たちのコードの名前・型・ファイルの置き場所で、外部APIの呼び出し方そのものは下のページが正です。

| 対象 | 読むページ |
|---|---|
| Containers の始め方と設定 | https://developers.cloudflare.com/containers/get-started/ |
| Durable Object から Container を動かすAPI（`ctx.container.start` / `exec`） | https://developers.cloudflare.com/containers/api/durable-object-container/ |
| Containers の大きさの上限 | https://developers.cloudflare.com/containers/platform/limits/ |
| Workflows のAPI | https://developers.cloudflare.com/workflows/build/workers-api/ |
| React Router を Workers に載せる | https://developers.cloudflare.com/workers/framework-guides/web-apps/react-router/ |
| R2 の署名つきURL | https://developers.cloudflare.com/r2/api/s3/presigned-urls/ |
| Gemini の始め方（Interactions API） | https://ai.google.dev/gemini-api/docs/quickstart |
| Gemini に動画を渡す（YouTube のURL、区間指定、文字起こしだけ取る） | https://ai.google.dev/gemini-api/docs/video-understanding |
| Gemini に決まった形のJSONを返させる | https://ai.google.dev/gemini-api/docs/structured-output |
| Gemini へのファイルのアップロード（1ファイル2GBまで、48時間で消える） | https://ai.google.dev/gemini-api/docs/files |
| YouTube の検索・動画・チャンネル | https://developers.google.com/youtube/v3/docs/search/list ほか |

## 全体にかかる決まり

設計書から、値をそのまま写しています。どのタスクにも当てはまります。

- クリップは1テイクにつき **3本**。長さは **20〜60秒**。縦型 **9:16**。
- 版はクリップ1本につき **3版まで**。採点の全項目が **4点以上** になったら、そこで止める。
- 採点は項目ごとに **1〜5点**。採点基準は **5〜7項目**。合計点は「平均点 × 20」を四捨五入した 0〜100 の整数。
- 競合の動画は **60秒以下**。よく見られた動画 **5本**、そうでない動画 **3本**。使える動画が **8本** に満たないときは地域を外して探し直し、それでも足りなければ手書きの採点基準を使う。
- サイトから読むのは **10ページまで**。
- 受け付ける動画は **2GBまで・15分まで**。スマートフォンのブラウザから送れること（iPhone の .mov を含む）。
- 字幕は、文字起こしにある言葉だけで作る。台本の事実を述べる文は、サイトの文にもとづく。
- 評価役は **`gemini-4-carbon`**、編集役と提案は **`gemini-4-neon`**。評価役には版の番号と編集役の理由を渡さない。
- 画面の言葉は日本語。
- **このリポジトリは公開されている。** APIキーなどの秘密は Cloudflare のシークレットと `.dev.vars`（git に入れない）にだけ置く。
- R2 のバケットは公開しない。動画はアプリを通して返す。
- パッケージの管理は pnpm。テストは `pnpm test`（`vitest run`）。

## 見落としやすい点

設計書が暗に求めているのに、ふつうのテストでは通らない入力です。それぞれ、担当するタスクにテストを足してあります。

1. **AIが、使えない編集レシピを返す**（区間が動画の長さを超える、重なる、合計が20〜60秒に入らない）。書き出しには送らず、理由を付けて1回だけ作り直させる。→ タスク6
2. **文字起こしの時刻が粗く、言葉の途中で切れる。** 切れ目を無音部分に寄せる。→ タスク6
3. **サイトから文章がほとんど取れない**（画像ばかり、取得を断られる）。作り話のまとめを出さず、説明を貼り付けてもらう入力欄に切り替える。→ タスク10
4. **競合の動画が足りない、YouTube の検索回数を使い切った、YouTube のURLを Gemini が読めない。** 手書きの採点基準で進み、画面に「手書きの基準」と出す。→ タスク11
5. **工場の流れが途中で失敗する**（書き出しが落ちるなど）。画面に「どの段で止まったか」とやり直しのボタンを出し、「処理中」のまま固まらない。ほかのクリップは先へ進む。→ タスク7

## 分担と順番

4つのレーンに分けられます。タスク1と5を先に終えると、あとは並行して進められます。

| レーン | 内容 | タスク |
|---|---|---|
| A 書き出し | コンテナと ffmpeg | 3, 4 |
| B 調査と提案 | サイト、競合、採点基準、台本 | 10, 11, 12 |
| C 評価と改善の輪 | 編集レシピ、評価、作り直し、ノウハウ帳 | 5, 6, 8, 9, 13 |
| D 画面と土台 | 土台、アップロード、画面、公開 | 1, 2, 7, 14, 15 |

```mermaid
flowchart LR
    T1[1 土台] --> T2[2 アップロード]
    T1 --> T3[3 書き出しの中身]
    T1 --> T5[5 Gemini の窓口]
    T3 --> T4[4 Worker から書き出す]
    T5 --> T6[6 編集レシピ]
    T2 --> T7[7 工場の流れ 1版まで]
    T4 --> T7
    T6 --> T7
    T5 --> T8[8 評価と見比べ]
    T7 --> T9[9 改善の輪]
    T8 --> T9
    T5 --> T10[10 サイトを読む]
    T5 --> T11[11 競合と採点基準]
    T10 --> T12[12 提案と調査の流れ]
    T11 --> T12
    T9 --> T13[13 ノウハウ帳と対照]
    T13 --> T14[14 撮り直し]
    T12 --> T15[15 公開の仕上げ]
    T14 --> T15
    T15 --> T16[16 デモの準備]
```

## 始める前に用意するもの

- Cloudflare のアカウント（Workers の有料プラン、月5ドル）。誰のアカウントを使うかを決め、[decisions.md](decisions.md) に書く。
- Docker（コンテナのイメージを作るのに必要）
- Gemini の有料のAPIキー
- YouTube Data API のAPIキー
- R2 のAPIトークン（署名つきURLを作るのに使う）
- 試し用の動画：iPhone で撮った10分前後・1〜2GBの .mov を1本、30秒ほどの短い動画を1本

## ファイルの構成

```
app/
  routes/                       画面とAPI（タスク2, 7, 9, 12, 13, 14, 15）
  lib/
    types.ts                    共有する型（タスク1）
    db.server.ts                D1 の読み書き（タスク1 で土台、各タスクで足す）
    r2.server.ts                R2 の鍵の決まりと署名つきURL（タスク2）
    gemini.server.ts            Gemini の窓口（タスク5）
    youtube.server.ts           YouTube Data API の窓口（タスク11）
    rubric-seed.ts              手書きの採点基準（タスク8）
    factory/                    文字起こし、編集レシピ、評価、作り直し、ノウハウ帳（タスク5, 6, 8, 9, 13, 14）
    research/                   サイト、競合、採点基準、提案（タスク10, 11, 12）
workers/
  app.ts                        Worker の入口。React Router と、下の3つを公開する
  render-container.ts           Container を動かす Durable Object（タスク4）
  factory-workflow.ts           工場の流れ（タスク7, 9, 13, 14）
  research-workflow.ts          調査の流れ（タスク12）
container/
  Dockerfile                    ffmpeg と日本語フォントを入れたイメージ（タスク3）
  src/ass.ts                    字幕ファイルを作る（タスク3）
  src/ffmpeg-args.ts            ffmpeg の引数を作る（タスク3）
  src/render.ts                 書き出しの入口（タスク3）
  src/prep.ts                   下ごしらえの入口（タスク4）
migrations/0001_init.sql        D1 の表（タスク1）
tests/                          app/lib と container/src に対応するテスト
```

---

### タスク1：土台

**ファイル：**
- 作る：`create-cloudflare` が作る一式、`app/lib/types.ts`、`app/lib/db.server.ts`、`migrations/0001_init.sql`、`.dev.vars.example`、`tests/types.test.ts`
- 直す：`wrangler.jsonc`（D1 と R2 を結びつける）、`.gitignore`（`.dev.vars` を入れる）、`README.md`（動かし方を足す）

**ほかのタスクに渡すもの：**

`app/lib/types.ts`（全タスクがこの名前を使う）

```ts
export type Segment = { start: number; end: number };              // 元動画の中の秒
export type Caption = { start: number; end: number; text: string; emphasis?: string[] }; // 書き出したクリップの中の秒
export type Recipe = {
  clip: string; version: number; segments: Segment[]; title: string;
  captions: Caption[]; crop: { aspect: "9:16"; x_offset: number };
};
export type TranscriptLine = { start: number; end: number; text: string };
export type Transcript = { lines: TranscriptLine[]; duration: number };
export type Silence = { start: number; end: number };
export type Moment = { slot: 1 | 2 | 3; topic: string; windowStart: number; windowEnd: number };

export type RubricCriterion = { id: string; name: string; good: string; evidence: string[] }; // evidence は YouTube の動画ID
export type Rubric = { industry: string; source: "benchmarks" | "handwritten"; criteria: RubricCriterion[] };
export type CriterionScore = { criterion: string; score: 1 | 2 | 3 | 4 | 5; reason: string; fix: string };
export type Evaluation = { scores: CriterionScore[]; total: number };
export type Pairwise = { winner: "new" | "previous"; reason: string };
export type VersionStatus = "first" | "adopted" | "not_improved";

export type SiteFact = { claim: string; sourceUrl: string; sourceQuote: string };
export type SiteProfile = { industry: string; area: string; summary: string; facts: SiteFact[] };
export type ScriptLine = { text: string; factual: boolean; sourceUrl?: string; sourceQuote?: string };
export type Proposal = { id: string; title: string; why: string; criteria: string[]; talkingPoints: string[]; script: ScriptLine[] };

export type VideoNotes = { hook: string; lengthSec: number; structure: string; captions: string; cta: string };
export type BenchmarkVideo = {
  videoId: string; title: string; channelId: string; views: number; subscribers: number;
  ratio: number; durationSec: number; tier: "strong" | "weak"; notes?: VideoNotes;
};
export type PlaybookRule = {
  id: string; target: "edit" | "script"; text: string;
  evidence: { clipVersionId: string; criterion: string; delta: number }[];
};
export function totalScore(scores: CriterionScore[]): number;      // 平均 × 20 を四捨五入
```

D1 の表（`migrations/0001_init.sql`）。JSON は文字列の列に入れる。

| 表 | 列 |
|---|---|
| `projects` | `id`, `url`, `status`（`researching` / `needs_description` / `proposed` / `failed`）, `step`, `error`, `industry`, `site_profile_json`, `created_at` |
| `proposals` | `id`, `project_id`, `json`, `chosen` |
| `rubrics` | `industry`（主キー）, `json`, `created_at` |
| `benchmark_videos` | `video_id`（主キー）, `industry`, `json` |
| `takes` | `id`, `project_id`, `number`, `source_key`, `status`（`uploaded` / `processing` / `done` / `failed`）, `step`, `error`, `transcript_json`, `silences_json`, `gemini_uri`, `gemini_expires_at`, `reshoot_json`, `created_at` |
| `clips` | `id`, `take_id`, `slot`, `topic`, `window_start`, `window_end`, `status`（`processing` / `done` / `failed`）, `error` |
| `clip_versions` | `id`, `clip_id`, `version`, `kind`（`normal` / `control`）, `recipe_json`, `r2_key`, `evaluation_json`, `pairwise_json`, `status`（`VersionStatus`）, `change_note` |
| `playbook_rules` | `id`, `target`, `text`, `evidence_json`, `created_at` |

プロジェクトのIDは `crypto.randomUUID()` からハイフンを除いた32文字。

- [ ] **手順1：** `pnpm create cloudflare@latest . --framework=react-router` で土台を作る（既存の `README.md` と `docs/` は残す）。
- [ ] **手順2：失敗するテストを書く**（`tests/types.test.ts`）

```ts
import { totalScore } from "../app/lib/types";
const s = (score: 1|2|3|4|5) => ({ criterion: "x", score, reason: "", fix: "" });
test("合計点は平均×20の四捨五入", () => {
  expect(totalScore([s(5), s(5)])).toBe(100);
  expect(totalScore([s(3), s(4), s(4)])).toBe(73);
  expect(totalScore([s(1)])).toBe(20);
});
```

- [ ] **手順3：** `pnpm test` を実行し、`totalScore` が無いという理由で落ちることを確かめる。
- [ ] **手順4：** `app/lib/types.ts` を上のとおりに書く。
- [ ] **手順5：** `pnpm test` が通ることを確かめる。
- [ ] **手順6：** D1 のデータベースと R2 のバケット（名前は `video-factory`）を作り、`wrangler.jsonc` に `DB` と `BUCKET` として結びつけ、`migrations/0001_init.sql` をローカルと本番の両方に当てる。
- [ ] **手順7：** `.dev.vars.example` に `GEMINI_API_KEY=`、`YOUTUBE_API_KEY=`、`R2_ACCOUNT_ID=`、`R2_ACCESS_KEY_ID=`、`R2_SECRET_ACCESS_KEY=`、`CREATE_PASSCODE=` を値なしで書く。`.gitignore` に `.dev.vars` を入れる。
- [ ] **手順8：** 公開して、`curl -s -o /dev/null -w "%{http_code}" https://<公開先>/` が `200` を返すことを確かめる。公開先のURLを `README.md` に書く。
- [ ] **手順9：** `git grep -n -i -E "api[_-]?key\s*[:=]\s*['\"][A-Za-z0-9]" -- . ':!docs'` が何も返さないことを確かめてから、コミットする。

---

### タスク2：アップロードと動画の配信

**ファイル：**
- 作る：`app/lib/r2.server.ts`、`app/routes/api.projects.$id.upload-url.ts`、`app/routes/api.projects.$id.takes.ts`、`app/routes/api.media.$projectId.$.ts`、`app/components/Uploader.tsx`、`tests/r2.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/r2.server.ts
export const keys = {
  source: (projectId: string, takeId: string) => `projects/${projectId}/takes/${takeId}/source`,
  proxy:  (projectId: string, takeId: string) => `projects/${projectId}/takes/${takeId}/proxy.mp4`,
  audio:  (projectId: string, takeId: string) => `projects/${projectId}/takes/${takeId}/audio.m4a`,
  clip:   (projectId: string, clipId: string, version: number) => `projects/${projectId}/clips/${clipId}/v${version}.mp4`,
  control:(projectId: string, clipId: string) => `projects/${projectId}/clips/${clipId}/control.mp4`,
};
export function presignPut(env: Env, key: string, contentType: string, expiresSec: number): Promise<string>;
export function presignGet(env: Env, key: string, expiresSec: number): Promise<string>;
export function parseRange(header: string | null, size: number): { offset: number; length: number } | null;
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
```

- `POST /api/projects/:id/upload-url`　本体 `{ size: number, contentType: string }` → `{ takeId, uploadUrl }`。`size` が `MAX_UPLOAD_BYTES` を超えたら `413`。
- `POST /api/projects/:id/takes`　本体 `{ takeId }` → R2 に元動画があることを確かめ、`takes` に `uploaded` で登録する（工場の流れを始めるのはタスク7）。無ければ `409`。
- `GET /api/media/:projectId/*`　R2 の `projects/{projectId}/` より下だけを返す。`Range` に対応する（スマートフォンの再生に必要）。

- [ ] **手順1：失敗するテストを書く**（`tests/r2.test.ts`）

```ts
test("鍵はプロジェクトの下に入る", () => {
  expect(keys.clip("p1", "c1", 2)).toBe("projects/p1/clips/c1/v2.mp4");
});
test("Range を読む", () => {
  expect(parseRange("bytes=0-99", 1000)).toEqual({ offset: 0, length: 100 });
  expect(parseRange("bytes=900-", 1000)).toEqual({ offset: 900, length: 100 });
  expect(parseRange("bytes=-100", 1000)).toEqual({ offset: 900, length: 100 });
  expect(parseRange(null, 1000)).toBeNull();
  expect(parseRange("bytes=2000-", 1000)).toBeNull();
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `r2.server.ts` を書く。署名つきURLは上の表のページのやり方に従う。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** 3つのAPIと `Uploader`（ファイルを選ぶ、進み具合を出す、失敗したら「もう一度送る」を出す）を書く。バケットにブラウザからの `PUT` を許す CORS を設定する。
- [ ] **手順6：確かめる**　iPhone の Safari で試し用の1〜2GBの .mov を送り、`takes` に1行入ること、`curl -s -o /dev/null -w "%{http_code}" -H "Range: bytes=0-99" https://<公開先>/api/media/<projectId>/takes/<takeId>/source` が `206` を返すこと、別のプロジェクトのIDでは `404` になることを確かめる。送信の途中で機内モードにすると「もう一度送る」が出ることも確かめる。
- [ ] **手順7：** コミットする。

---

### タスク3：書き出しの中身（コンテナの中）

**ファイル：**
- 作る：`container/Dockerfile`、`container/src/ass.ts`、`container/src/ffmpeg-args.ts`、`container/src/render.ts`、`tests/container/ass.test.ts`、`tests/container/ffmpeg-args.test.ts`

**ほかのタスクに渡すもの：**

```ts
// container/src/render.ts が標準入力で受け取るJSON
export type RenderJob = { sourceUrl: string; outputUrl: string; recipe: Recipe; sourceWidth: number; sourceHeight: number };
export type RenderResult = { ok: true; durationSec: number; bytes: number } | { ok: false; error: string };

// container/src/ass.ts
export function buildAss(recipe: Recipe): string;                 // 見出しと字幕を ASS 形式の文字列にする
// container/src/ffmpeg-args.ts
export function clipDuration(segments: Segment[]): number;
export function buildFfmpegArgs(job: RenderJob, assPath: string, outPath: string): string[];
```

出力は 1080×1920、H.264 + AAC の MP4。`sourceUrl` は署名つきの読み取りURL、`outputUrl` は署名つきの書き込みURL。元動画は丸ごと落とさず、ffmpeg に URL を直接読ませ、区間ごとに `-ss`/`-to` で必要な部分だけを取る。

- [ ] **手順1：失敗するテストを書く**

```ts
// tests/container/ffmpeg-args.test.ts
const job = { sourceUrl: "https://r2/src", outputUrl: "https://r2/out", sourceWidth: 1920, sourceHeight: 1080,
  recipe: { clip: "c1", version: 1, title: "t", captions: [], crop: { aspect: "9:16", x_offset: 0.5 },
            segments: [{ start: 312.4, end: 318.9 }, { start: 95, end: 121.5 }] } } as const;
test("長さは区間の合計", () => { expect(clipDuration(job.recipe.segments)).toBeCloseTo(33.0); });
test("区間ごとに入力を開き、レシピの順でつなぐ", () => {
  const a = buildFfmpegArgs(job, "/tmp/c.ass", "/tmp/o.mp4");
  expect(a.filter(x => x === "-i")).toHaveLength(2);
  expect(a.indexOf("312.4")).toBeLessThan(a.indexOf("95"));       // 先頭に持ってきた区間が先
  expect(a.join(" ")).toContain("concat=n=2");
  expect(a.join(" ")).toContain("1080:1920");
  expect(a.at(-1)).toBe("/tmp/o.mp4");
});
// tests/container/ass.test.ts
test("字幕の言葉と強調が入る", () => {
  const ass = buildAss({ ...job.recipe, title: "初めての方へ",
    captions: [{ start: 0, end: 2.8, text: "痛みが心配な方へ", emphasis: ["痛み"] }] });
  expect(ass).toContain("初めての方へ");
  expect(ass).toContain("0:00:02.80");
  expect(ass).toMatch(/\{[^}]+\}痛み\{[^}]+\}が心配な方へ/);       // 強調する語だけ色が変わる
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `ass.ts` と `ffmpeg-args.ts` を書く。切り抜きの横位置は `x_offset`（0=左端、1=右端）から計算する。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** `render.ts`（標準入力の `RenderJob` を読み、ASS を書き、ffmpeg を動かし、`outputUrl` に `PUT` し、`RenderResult` を標準出力に1行のJSONで出す）と `Dockerfile`（ffmpeg、Node.js、Noto Sans JP、`linux/amd64`）を書く。
- [ ] **手順6：確かめる**　手元の Docker で、30秒の試し用動画と手書きのレシピ（2区間、字幕2つ）を渡して動かす。`ffprobe` の結果が幅1080・高さ1920、長さがレシピの合計 ±0.5秒であること、再生して日本語の字幕が文字化けしていないことを確かめる。
- [ ] **手順7：** コミットする。

---

### タスク4：Worker から書き出す（実現できるかの確認を兼ねる）

**ファイル：**
- 作る：`workers/render-container.ts`、`container/src/prep.ts`、`app/routes/api.debug.render.ts`（確認用。タスク15で消す）
- 直す：`wrangler.jsonc`（Container と Durable Object を足す）、`workers/app.ts`、`docs/decisions.md`

**ほかのタスクに渡すもの：**

```ts
// workers/render-container.ts — Durable Object。プロジェクトのIDごとに1つ
export class RenderContainer extends DurableObject<Env> {
  prep(job: PrepJob): Promise<PrepResult>;
  render(job: RenderJob): Promise<RenderResult>;
}
export type PrepJob = { sourceUrl: string; proxyUrl: string; audioUrl: string };
export type PrepResult =
  | { ok: true; durationSec: number; width: number; height: number; silences: Silence[] }
  | { ok: false; error: string };
```

`prep` は、確認用の軽い動画（高さ360、`proxyUrl` へ）、音声（`audioUrl` へ）、無音の区間の一覧（ffmpeg の `silencedetect`、0.3秒以上）を作る。15分を超える動画は `{ ok: false, error: "too_long" }` を返す。

- [ ] **手順1：** 上の表の Containers のページを読み、`wrangler.jsonc` に Container と Durable Object の設定を足す。コンテナの大きさは `standard-2` から始める。
- [ ] **手順2：** `RenderContainer` を書く。`ctx.container.start` で起動し、`exec` で `render.ts` / `prep.ts` を動かして標準入力にジョブを渡し、標準出力のJSONを返す。
- [ ] **手順3：** `prep.ts` を書く。
- [ ] **手順4：確かめる（実現できるか）**　タスク2で送った1〜2GBの .mov に対して、確認用のAPIから `prep` と、手書きのレシピでの `render` を動かす。次の3つを測り、`docs/decisions.md` に結果を1行で書く。
  - `prep` にかかった時間
  - クリップ1本（30秒前後）の `render` にかかった時間。**目安は2分以内**
  - 書き出した動画が `GET /api/media/...` で再生できること
- [ ] **手順5：間に合わなかったとき**　コンテナの大きさを `standard-4` に上げて測り直す。それでも2分を超えるなら、`MAX_UPLOAD_BYTES` を 500MB に下げ、その判断を `docs/decisions.md` に書く。Cloudflare の外には出ない。
- [ ] **手順6：** コミットする。

---

### タスク5：Gemini の窓口と文字起こし

**ファイル：**
- 作る：`app/lib/gemini.server.ts`、`app/lib/factory/transcribe.ts`、`tests/factory/transcribe.test.ts`、`tests/fakes.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/gemini.server.ts
export const MODELS = { judge: "gemini-4-carbon", editor: "gemini-4-neon" } as const;
export type VideoInput = { uri: string; mimeType?: string; startSec?: number; endSec?: number; transcriptOnly?: boolean };
export interface Gemini {
  json<T>(args: { model: string; system?: string; text: string; videos?: VideoInput[]; schema: object }): Promise<T>;
  uploadFile(args: { body: ReadableStream; sizeBytes: number; mimeType: string; name: string }):
    Promise<{ uri: string; mimeType: string; expiresAt: string }>;
}
export function createGemini(apiKey: string): Gemini;

// app/lib/factory/transcribe.ts
export function transcribe(gemini: Gemini, video: VideoInput, durationSec: number): Promise<Transcript>;
export function normalizeTranscript(lines: TranscriptLine[], durationSec: number): Transcript; // 時刻順に並べ、範囲外と空の行を捨てる

// tests/fakes.ts
export function fakeGemini(replies: unknown[]): Gemini & { calls: Array<Parameters<Gemini["json"]>[0]> };
```

`Gemini.json` は、返ってきたJSONが `schema` に合わないとき1回だけやり直し、それでも合わなければ例外を投げる。YouTube のURLは `VideoInput.uri` にそのまま入れる。

- [ ] **手順1：失敗するテストを書く**

```ts
test("文字起こしは時刻順に並び、範囲外と空の行は捨てる", () => {
  const t = normalizeTranscript(
    [{ start: 5, end: 8, text: "二つ目" }, { start: 0, end: 4, text: "一つ目" },
     { start: 700, end: 705, text: "範囲外" }, { start: 9, end: 10, text: " " }], 600);
  expect(t.lines.map(l => l.text)).toEqual(["一つ目", "二つ目"]);
  expect(t.duration).toBe(600);
});
test("文字起こしは音声だけを頼み、編集役のモデルを使う", async () => {
  const g = fakeGemini([{ lines: [{ start: 0, end: 4, text: "こんにちは" }] }]);
  await transcribe(g, { uri: "files/x" }, 600);
  expect(g.calls[0].videos?.[0].transcriptOnly).toBe(true);
  expect(g.calls[0].model).toBe(MODELS.editor);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** 上の表の Gemini の4ページを読んでから、`gemini.server.ts`・`transcribe.ts`・`tests/fakes.ts` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：確かめる**　タスク4で作った確認用の動画を `uploadFile` で送り、`transcribe` を本物の Gemini で1回動かす。話した内容と時刻が、動画を見て確かめた3か所で ±2秒に入っていることを確かめる。
- [ ] **手順6：** コミットする。

---

### タスク6：編集レシピ

**ファイル：**
- 作る：`app/lib/factory/recipe.ts`（確かめる・寄せる・突き合わせる）、`app/lib/factory/editor.ts`（AIに作らせる）、`tests/factory/recipe.test.ts`、`tests/factory/editor.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/factory/recipe.ts — AIを使わない
export function validateRecipe(recipe: Recipe, durationSec: number): string[];   // 問題の一覧。空なら合格
export function snapToSilence(segments: Segment[], silences: Silence[], maxShiftSec?: number): Segment[]; // 既定 0.5
export function checkCaptions(recipe: Recipe, transcript: Transcript): string[]; // 文字起こしに無い字幕の一覧
export const FILLERS = ["えーと", "えっと", "えー", "あのー", "あの", "まあ", "なんか"];

// app/lib/factory/editor.ts
export function selectMoments(gemini: Gemini, transcript: Transcript, rubric: Rubric): Promise<Moment[]>;  // 必ず3つ
export function draftRecipe(gemini: Gemini, args: {
  moment: Moment; transcript: Transcript; rubric: Rubric; rules: PlaybookRule[]; clipId: string;
}): Promise<Recipe>;                                                             // 1版
```

`validateRecipe` が返す問題の文は日本語にします（編集役への作り直しの指示にそのまま入れるため）。区間が動画の長さを超えるときの文には「動画の長さ」という言葉を入れます。

`validateRecipe` が見ること：区間が1つ以上ある。各区間が `0 ≤ start < end ≤ durationSec`。区間どうしが元動画の上で重ならない。合計が20〜60秒。字幕がクリップの長さの中にあり、互いに重ならず、空でない。`x_offset` が 0〜1。見出しが20文字以内。

`checkCaptions` のやり方：字幕と文字起こしの両方から、空白・句読点・`FILLERS` を取り除く。そのうえで、字幕が「レシピの区間（前後2秒を含む）に重なる文字起こしの行をつないだもの」の中に、ひと続きで現れることを求める。

`draftRecipe` は、返ってきたレシピを `validateRecipe` と `checkCaptions` にかけ、問題があれば、その一覧を添えて **1回だけ** 作り直させる。それでも問題が残れば例外を投げる。`selectMoments` はノウハウ帳を受け取らない（タスク13の対照のため。素材の選び方は同じにし、編集だけを変える）。

- [ ] **手順1：失敗するテストを書く**

```ts
const T: Transcript = { duration: 600, lines: [
  { start: 95, end: 100, text: "えー、初めての方によく聞かれるのが、痛みのことです。" },
  { start: 100, end: 121, text: "当院では、表面麻酔を使っています。" },
  { start: 312, end: 319, text: "痛みが心配な方は、まずご相談ください。" } ] };
const R = (over: Partial<Recipe> = {}): Recipe => ({ clip: "c1", version: 1, title: "痛みが心配な方へ",
  segments: [{ start: 312, end: 319 }, { start: 95, end: 121 }],
  captions: [{ start: 0, end: 3, text: "痛みが心配な方は まずご相談ください" }],
  crop: { aspect: "9:16", x_offset: 0.5 }, ...over });

test("正しいレシピは合格", () => { expect(validateRecipe(R(), 600)).toEqual([]); });
test("長さが20〜60秒に入らないと不合格", () => {
  expect(validateRecipe(R({ segments: [{ start: 312, end: 319 }] }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ segments: [{ start: 0, end: 61 }] }), 600)).not.toEqual([]);
});
test("動画の長さを超える区間、重なる区間は不合格", () => {
  expect(validateRecipe(R({ segments: [{ start: 590, end: 620 }] }), 600)).not.toEqual([]);
  expect(validateRecipe(R({ segments: [{ start: 95, end: 121 }, { start: 110, end: 125 }] }), 600)).not.toEqual([]);
});
test("切れ目は0.5秒以内の無音の真ん中に寄せ、遠い無音には寄せない", () => {
  const out = snapToSilence([{ start: 95.2, end: 121.4 }], [{ start: 94.8, end: 95.0 }, { start: 123, end: 124 }]);
  expect(out[0].start).toBeCloseTo(94.9);
  expect(out[0].end).toBeCloseTo(121.4);
});
test("話した言葉の字幕は通る。言いよどみを抜いても通る", () => {
  expect(checkCaptions(R(), T)).toEqual([]);
  expect(checkCaptions(R({ captions: [{ start: 0, end: 3, text: "初めての方によく聞かれるのが痛みのことです" }] }), T)).toEqual([]);
});
test("話していない言葉、使っていない区間の言葉は通らない", () => {
  expect(checkCaptions(R({ captions: [{ start: 0, end: 3, text: "痛みはまったくありません" }] }), T)).toHaveLength(1);
  expect(checkCaptions(R({ segments: [{ start: 312, end: 335 }],
    captions: [{ start: 0, end: 3, text: "表面麻酔を使っています" }] }), T)).toHaveLength(1);
});
// tests/factory/editor.test.ts
test("使えないレシピが返ったら、問題を添えて1回だけ作り直させる", async () => {
  const bad = R({ segments: [{ start: 590, end: 620 }] });
  const g = fakeGemini([bad, R()]);
  const out = await draftRecipe(g, { moment: M, transcript: T, rubric: RUBRIC, rules: [], clipId: "c1" });
  expect(out.segments).toEqual(R().segments);
  expect(g.calls[1].text).toContain("動画の長さ");                 // 問題の一覧が指示に入っている
});
test("2回続けて使えないレシピなら例外", async () => {
  const bad = R({ segments: [{ start: 590, end: 620 }] });
  await expect(draftRecipe(fakeGemini([bad, bad]), { moment: M, transcript: T, rubric: RUBRIC, rules: [], clipId: "c1" })).rejects.toThrow();
});
```

`M` は `{ slot: 1, topic: "痛み", windowStart: 90, windowEnd: 330 }`、`RUBRIC` はタスク8の手書きの採点基準と同じ形のものをテストの中に置く。

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `recipe.ts` を書く。
- [ ] **手順4：** `editor.ts` を書く。モデルは `MODELS.editor`。指示には、採点基準、ノウハウ帳の編集向けの学び、「字幕は話した言葉だけ」「20〜60秒」を入れる。
- [ ] **手順5：** `pnpm test` が通ることを確かめる。
- [ ] **手順6：** コミットする。

---

### タスク7：工場の流れ（1版まで）

**ファイル：**
- 作る：`workers/factory-workflow.ts`、`app/lib/factory/run.ts`、`app/routes/api.projects.$id.state.ts`、`app/routes/api.takes.$id.retry.ts`、`app/routes/app.p.$id.tsx`、`app/components/Factory.tsx`、`tests/factory/run.test.ts`
- 直す：`app/routes/api.projects.$id.takes.ts`（登録したら流れを始める）、`app/lib/db.server.ts`、`wrangler.jsonc`、`workers/app.ts`

**ほかのタスクに渡すもの：**

```ts
// workers/factory-workflow.ts
export type FactoryParams = { projectId: string; takeId: string };
export class FactoryWorkflow extends WorkflowEntrypoint<Env, FactoryParams> { /* 段の名前は下 */ }

// app/lib/factory/run.ts — 流れの中身。外とのやり取りは deps で受け取るのでテストできる
export type FactoryDeps = {
  db: Db; render: (job: RenderJob) => Promise<RenderResult>;
  presignGet: (key: string) => Promise<string>; presignPut: (key: string) => Promise<string>;
  uploadClipToGemini: (r2Key: string) => Promise<VideoInput>;
  draft: (args: Parameters<typeof draftRecipe>[1]) => Promise<Recipe>;                       // タスク6
  revise: (args: Parameters<typeof reviseRecipe>[1]) => Promise<{ recipe: Recipe; changeNote: string }>; // タスク9
  evaluate: (clip: VideoInput, rubric: Rubric) => Promise<Evaluation>;                        // タスク8
  compare: (args: { previous: VideoInput; next: VideoInput; rubric: Rubric }) => Promise<Pairwise>;      // タスク8
};
// tests/fakes.ts
export function fakeDeps(script: { drafts?: Recipe[]; revisions?: { recipe: Recipe; changeNote: string }[]; evaluations?: Evaluation[];
  pairwise?: Pairwise[]; render?: FactoryDeps["render"] }): FactoryDeps & {
  renderCalls: RenderJob[]; draftCalls: Parameters<FactoryDeps["draft"]>[0][]; reviseCalls: Parameters<FactoryDeps["revise"]>[0][];
  db: Db & { versions: Array<{ id: string; version: number; kind: string; status: string }> } };
export function makeFirstVersion(deps: FactoryDeps, args: { projectId: string; takeId: string; clipId: string; moment: Moment;
  transcript: Transcript; silences: Silence[]; rubric: Rubric; rules: PlaybookRule[]; source: { width: number; height: number } }):
  Promise<{ versionId: string; recipe: Recipe; r2Key: string }>;
```

`Db` は `app/lib/db.server.ts` が公開するインターフェースです。各タスクが必要な読み書きを足し、`tests/fakes.ts` の `fakeDb` にも同じものを足します。`revise`・`evaluate`・`compare` は、タスク8と9ができるまでは「呼ばれたら例外」の仮のものを入れておきます。

Gemini に送ったファイルは48時間で消えます。`takes.gemini_expires_at` を過ぎていたら、使う前に送り直します。

段の名前（`takes.step` に入り、画面に出る）：`下ごしらえ` → `文字起こし` → `場面選び` → `編集と書き出し`。クリップ3本は並行して進め、1本が失敗しても残りは続ける。失敗したクリップは `clips.status = "failed"` と `error` を持つ。段そのものが失敗したら `takes.status = "failed"`、`step` に止まった段、`error` に理由を入れる。

`GET /api/projects/:id/state` は、プロジェクト・提案・テイク・クリップ・版をまとめて返す。画面はこれを3秒ごとに読む。`POST /api/takes/:id/retry` は、失敗したテイクの流れを始め直す。

この段階の採点基準は、タスク8の `SEED_RUBRIC` が無ければ、空の項目を持つ仮のものでよい。

- [ ] **手順1：失敗するテストを書く**（`tests/factory/run.test.ts`。`Db` と `render` は偽物）

```ts
test("1版：切れ目を無音に寄せてから書き出し、版を保存する", async () => {
  const deps = fakeDeps({ drafts: [RECIPE], render: async () => ({ ok: true, durationSec: 33, bytes: 1 }) });
  const out = await makeFirstVersion(deps, ARGS);
  expect(deps.renderCalls[0].recipe.segments[0].start).toBeCloseTo(94.9);   // 寄せたあとの値で書き出す
  expect(out.r2Key).toBe("projects/p1/clips/c1/v1.mp4");
  expect(deps.db.versions[0]).toMatchObject({ version: 1, kind: "normal", status: "first" });
});
test("書き出しが失敗したら、理由つきの例外を投げ、版は保存しない", async () => {
  const deps = fakeDeps({ drafts: [RECIPE], render: async () => ({ ok: false, error: "ffmpeg exited 1" }) });
  await expect(makeFirstVersion(deps, ARGS)).rejects.toThrow("ffmpeg exited 1");
  expect(deps.db.versions).toHaveLength(0);
});
```

`RECIPE` はタスク6のテストの `R()`、`ARGS` は同じく `T` と `M`、それに `silences: [{ start: 94.8, end: 95.0 }]` を使います。`RECIPE` の区間の始まりは 95.2 にしておきます。

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `run.ts` の `makeFirstVersion` と、`tests/fakes.ts` の `fakeDeps` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** `FactoryWorkflow` を書く（上の表の Workflows のページを読む）。各段は `step.do` で包み、書き出しの段は時間切れを10分にする。
- [ ] **手順6：** 状態を返すAPI、やり直しのAPI、プロジェクトの画面の「③ 撮影」「④ 工場」を書く。失敗したテイクには止まった段と「やり直す」ボタン、失敗したクリップにはその理由を出す。
- [ ] **手順7：確かめる**　試し用の10分の動画を画面から送る。クリップ3本の1版が画面で再生でき、字幕が話した言葉と合っていることを確かめる。次に、`render` をわざと失敗させて（確認用にレシピの `sourceUrl` を壊す）送り、画面が「処理中」のまま固まらず、止まった段と「やり直す」が出ることを確かめる。
- [ ] **手順8：** コミットする。

---

### タスク8：評価と見比べ

**ファイル：**
- 作る：`app/lib/factory/judge.ts`、`app/lib/rubric-seed.ts`、`tests/factory/judge.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/factory/judge.ts
export function evaluateClip(gemini: Gemini, clip: VideoInput, rubric: Rubric): Promise<Evaluation>;
export function comparePair(gemini: Gemini, args: { previous: VideoInput; next: VideoInput; rubric: Rubric; rng?: () => number }): Promise<Pairwise>;
export function versionStatus(pairwise: Pairwise): VersionStatus;            // "adopted" か "not_improved"
export function shouldStop(args: { versionsMade: number; best: Evaluation }): boolean; // 3版作った、または全項目4点以上
// app/lib/rubric-seed.ts
export const SEED_RUBRIC: Rubric;   // source: "handwritten"。項目は6つ
```

`SEED_RUBRIC` の項目：`hook`（最初の3秒で、見る理由が伝わる）、`one_message`（言いたいことが1つに絞られている）、`pace`（間延びや言いよどみがない）、`captions`（字幕が読みやすく、要点が強調されている）、`trust`（人柄や専門性が伝わる）、`cta`（最後に、次にしてほしいことが分かる）。

`comparePair` は、2本を「A」「B」として渡す。どちらを A にするかは `rng()` で決める（0.5未満なら新しい版が A）。指示には「新しい」「前の」「版」という言葉も、編集役の理由も入れない。答えの A / B を `new` / `previous` に戻して返す。

- [ ] **手順1：失敗するテストを書く**

```ts
test("採点は評価役のモデルで、指示に版の番号が入らない", async () => {
  const g = fakeGemini([{ scores: SEED_RUBRIC.criteria.map(c => ({ criterion: c.id, score: 3, reason: "r", fix: "f" })) }]);
  const e = await evaluateClip(g, { uri: "files/v2" }, SEED_RUBRIC);
  expect(g.calls[0].model).toBe(MODELS.judge);
  expect(g.calls[0].text).not.toMatch(/版|version|v\d/i);
  expect(e.total).toBe(60);
});
test("採点基準に無い項目や、項目の抜けがあれば例外", async () => {
  const g = fakeGemini([{ scores: [{ criterion: "hook", score: 3, reason: "r", fix: "f" }] }, { scores: [] }]);
  await expect(evaluateClip(g, { uri: "x" }, SEED_RUBRIC)).rejects.toThrow();
});
test("見比べは順番を入れ替え、答えを元に戻す", async () => {
  const g1 = fakeGemini([{ better: "A", reason: "冒頭が強い" }]);
  const r1 = await comparePair(g1, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC, rng: () => 0.1 });
  expect(g1.calls[0].videos?.map(v => v.uri)).toEqual(["n", "p"]);          // 新しい版が A
  expect(r1.winner).toBe("new");
  const g2 = fakeGemini([{ better: "A", reason: "x" }]);
  const r2 = await comparePair(g2, { previous: { uri: "p" }, next: { uri: "n" }, rubric: SEED_RUBRIC, rng: () => 0.9 });
  expect(g2.calls[0].videos?.map(v => v.uri)).toEqual(["p", "n"]);          // 前の版が A
  expect(r2.winner).toBe("previous");
  expect(g2.calls[0].text).not.toMatch(/新しい|前の|版/);
});
test("止める条件", () => {
  const ev = (n: 1|2|3|4|5): Evaluation => ({ total: n * 20, scores: [{ criterion: "hook", score: n, reason: "", fix: "" }] });
  expect(shouldStop({ versionsMade: 3, best: ev(2) })).toBe(true);
  expect(shouldStop({ versionsMade: 1, best: ev(4) })).toBe(true);
  expect(shouldStop({ versionsMade: 2, best: ev(3) })).toBe(false);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `rubric-seed.ts` と `judge.ts` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：確かめる**　タスク7で出た1版を本物の Gemini で `evaluateClip` に2回かけ、合計点の差が10点以内であることを確かめる。10点を超えてぶれるなら、2回の平均を取る形にし、その判断を `docs/decisions.md` に書く。
- [ ] **手順6：** コミットする。

---

### タスク9：改善の輪

**ファイル：**
- 直す：`app/lib/factory/editor.ts`（`reviseRecipe` を足す）、`app/lib/factory/run.ts`（`improveClip` を足す）、`workers/factory-workflow.ts`、`app/components/Factory.tsx`、`tests/factory/run.test.ts`、`tests/factory/editor.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/factory/editor.ts
export function reviseRecipe(gemini: Gemini, args: {
  best: { recipe: Recipe; evaluation: Evaluation }; failedAttempt?: { changeNote: string; reason: string };
  transcript: Transcript; rubric: Rubric; rules: PlaybookRule[];
}): Promise<{ recipe: Recipe; changeNote: string }>;   // changeNote は「何を、なぜ変えたか」の日本語1〜2文

// app/lib/factory/run.ts
export function improveClip(deps: FactoryDeps, args: { projectId: string; clipId: string; first: { versionId: string; recipe: Recipe; r2Key: string };
  transcript: Transcript; silences: Silence[]; rubric: Rubric; rules: PlaybookRule[]; source: { width: number; height: number } }):
  Promise<{ bestVersionId: string }>;
```

`improveClip` の進み方：1版を採点する → `shouldStop` でなければ、**その時点で最良の版**をもとに `reviseRecipe` → 確かめる・寄せる・書き出す → 採点 → 最良の版と `comparePair` → 勝てば `adopted` にして最良を入れ替え、負ければ `not_improved` にして最良はそのまま。負けた直しの `changeNote` と理由は、次の `reviseRecipe` に `failedAttempt` として渡す（同じ直しを繰り返さないため）。3版作るか `shouldStop` になるまで続ける。

- [ ] **手順1：失敗するテストを書く**

```ts
test("負けた版は不採用になり、次の直しは最良の版から作る", async () => {
  const deps = fakeDeps({ evaluations: [EV(3), EV(3), EV(4)], pairwise: [{ winner: "previous", reason: "冒頭が弱い" }, { winner: "new", reason: "ok" }],
                          revisions: [{ recipe: R2, changeNote: "順番を変えた" }, { recipe: R3, changeNote: "冒頭を差し替えた" }] });
  const out = await improveClip(deps, ARGS_FIRST);
  expect(deps.db.versions.map(v => v.status)).toEqual(["first", "not_improved", "adopted"]);
  expect(deps.reviseCalls[1].best.recipe).toEqual(ARGS_FIRST.first.recipe);     // 2版ではなく1版から作り直す
  expect(deps.reviseCalls[1].failedAttempt).toEqual({ changeNote: "順番を変えた", reason: "冒頭が弱い" });
  expect(out.bestVersionId).toBe(deps.db.versions[2].id);
});
test("1版が全項目4点以上なら、作り直さない", async () => {
  const deps = fakeDeps({ evaluations: [EV(4)] });
  await improveClip(deps, ARGS_FIRST);
  expect(deps.db.versions).toHaveLength(1);
  expect(deps.renderCalls).toHaveLength(0);
});
test("3版で止まる", async () => {
  const deps = fakeDeps({ evaluations: [EV(2), EV(2), EV(2)], pairwise: [{ winner: "new", reason: "" }, { winner: "new", reason: "" }],
                          revisions: [{ recipe: R2, changeNote: "a" }, { recipe: R3, changeNote: "b" }] });
  await improveClip(deps, ARGS_FIRST);
  expect(deps.db.versions).toHaveLength(3);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `reviseRecipe`（`draftRecipe` と同じ確かめと、1回だけの作り直しをする）と `improveClip` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** `FactoryWorkflow` に `改善` の段を足す。画面の「④ 工場」に、版の並び（点数、`採用` / `改善せず`）、版を選んだときの再生・項目ごとの点数と理由・変えた点・見比べの理由・ダウンロードを足す。
- [ ] **手順6：確かめる**　試し用の10分の動画を送り、3本のうち少なくとも1本が2版以上に進むこと、版ごとの動画を並べて再生できること、`改善せず` の版も画面に残ることを確かめる。
- [ ] **手順7：** コミットする。

---

### タスク10：サイトを読む、事実を確かめる

**ファイル：**
- 作る：`app/lib/research/site.ts`、`app/lib/research/facts.ts`、`tests/research/site.test.ts`、`tests/research/facts.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/research/site.ts
export type Page = { url: string; text: string };
export function extractText(html: string): string;                       // script・style・nav・footer を除いた本文
export function pickLinks(html: string, baseUrl: string, max: number): string[]; // 同じホストのリンクだけ、重複なし
export function isTooThin(pages: Page[]): boolean;                       // 全ページ合わせて400文字に満たない
export function fetchSite(url: string, fetcher?: typeof fetch): Promise<Page[]>;  // トップ + リンク先、合わせて10ページまで
export function profileSite(gemini: Gemini, pages: Page[]): Promise<SiteProfile>;
// app/lib/research/facts.ts
export function quoteExists(quote: string, pages: Page[]): boolean;      // 空白と句読点を除いて、ひと続きで現れるか
export function dropUnsupported(script: ScriptLine[], pages: Page[]): { kept: ScriptLine[]; dropped: ScriptLine[] };
export function verifyScript(gemini: Gemini, script: ScriptLine[], pages: Page[]): Promise<{ kept: ScriptLine[]; dropped: ScriptLine[] }>;
```

`profileSite` は、`facts` のうち `quoteExists` を通らないものを捨ててから返す。`verifyScript` は2段で確かめる。まず `dropUnsupported`（`factual` なのに引用が無い文、引用がサイトに無い文を外す。プログラムで行う）。次に、残った事実の文について「引用から言える範囲を超えていないか」を `MODELS.judge` に判定させ、超えているものを外す。

- [ ] **手順1：失敗するテストを書く**

```ts
const PAGES = [{ url: "https://ex.jp/", text: "当院は平日20時まで診療しています。表面麻酔を使用しています。" }];
test("本文だけを取り出す", () => {
  expect(extractText("<nav>メニュー</nav><main><p>診療時間</p><script>x()</script></main><footer>c</footer>")).toBe("診療時間");
});
test("リンクは同じホストだけ、重複なし、上限まで", () => {
  const html = '<a href="/a">a</a><a href="https://ex.jp/a">a</a><a href="https://other.jp/b">b</a><a href="/c">c</a>';
  expect(pickLinks(html, "https://ex.jp/", 9)).toEqual(["https://ex.jp/a", "https://ex.jp/c"]);
  expect(pickLinks(html, "https://ex.jp/", 1)).toHaveLength(1);
});
test("読むのは合わせて10ページまで。取得を断られたページは飛ばす", async () => {
  const links = Array.from({ length: 30 }, (_, i) => `<a href="/p${i}">x</a>`).join("");
  const fetcher = async (u: any) => String(u).endsWith("/p3") ? new Response("", { status: 403 })
    : new Response(`<main>${"本文".repeat(50)}${links}</main>`, { headers: { "content-type": "text/html" } });
  const pages = await fetchSite("https://ex.jp/", fetcher as typeof fetch);
  expect(pages.length).toBeLessThanOrEqual(10);
  expect(pages.some(p => p.url.endsWith("/p3"))).toBe(false);
});
test("文章がほとんど無いサイトは、薄いと判定する", () => {
  expect(isTooThin([{ url: "https://ex.jp/", text: "ようこそ" }])).toBe(true);
  expect(isTooThin([{ url: "https://ex.jp/", text: "あ".repeat(400) }])).toBe(false);
});
test("引用がサイトにある事実だけを残す", () => {
  const script: ScriptLine[] = [
    { text: "平日は夜8時まで開いています。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "平日20時まで診療しています" },
    { text: "痛みはまったくありません。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "無痛治療を保証します" },
    { text: "根拠の無い事実です。", factual: true },
    { text: "こんにちは。", factual: false } ];
  const { kept, dropped } = dropUnsupported(script, PAGES);
  expect(kept.map(l => l.text)).toEqual(["平日は夜8時まで開いています。", "こんにちは。"]);
  expect(dropped).toHaveLength(2);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `site.ts` と `facts.ts` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：確かめる**　実在するクリニックのサイトを3つ選び、`fetchSite` と `profileSite` を本物で動かす。まとめの `facts` を5つずつ、元のページを開いて目で確かめる。画像ばかりのサイトを1つ試し、`isTooThin` が `true` になることを確かめる。
- [ ] **手順6：** コミットする。

---

### タスク11：競合の動画と採点基準

**ファイル：**
- 作る：`app/lib/youtube.server.ts`、`app/lib/research/benchmark.ts`、`app/lib/research/rubric.ts`、`tests/research/benchmark.test.ts`、`tests/research/rubric.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/youtube.server.ts
export type RawVideo = { videoId: string; title: string; channelId: string; views: number; durationSec: number };
export type RawChannel = { channelId: string; subscribers: number | null };   // 非公開なら null
export interface YouTube {
  searchShorts(query: string): Promise<string[]>;                    // 動画ID。regionCode=JP、relevanceLanguage=ja、videoDuration=short
  videos(ids: string[]): Promise<RawVideo[]>;
  channels(ids: string[]): Promise<RawChannel[]>;
}
export function createYouTube(apiKey: string): YouTube;
export function parseIsoDuration(iso: string): number;               // "PT1M5S" → 65

// app/lib/research/benchmark.ts — AIを使わない
export const MIN_USABLE = 8, STRONG = 5, WEAK = 3, MIN_VIEWS = 1000, MIN_SUBSCRIBERS = 100, MAX_SECONDS = 60;
export function pickBenchmarks(videos: RawVideo[], channels: RawChannel[]):
  { enough: true; picked: BenchmarkVideo[] } | { enough: false; usable: number };

// app/lib/research/rubric.ts
export function watchBenchmark(gemini: Gemini, video: BenchmarkVideo): Promise<VideoNotes>;   // YouTube のURLをそのまま渡す
export function buildRubric(gemini: Gemini, industry: string, videos: BenchmarkVideo[]): Promise<Rubric>;
export function getRubric(deps: { gemini: Gemini; youtube: YouTube; db: Db }, profile: SiteProfile): Promise<Rubric>;
```

`pickBenchmarks`：60秒以下、再生数1000以上、登録者数が公開されていて100以上の動画だけを使う。`ratio = views / subscribers`。使える動画が8本以上なら、`ratio` の上位5本を `strong`、下位3本を `weak` として返す。

`getRubric` の進み方：`rubrics` にその業種のものがあれば返す → `` `${industry} ${area} ショート` `` で探す → 足りなければ `` `${industry} ショート` `` で探す → それでも足りない、または YouTube / Gemini の呼び出しが失敗したら **`SEED_RUBRIC` を返す**（例外にしない）。作れたときは `rubrics` と `benchmark_videos` に保存する。`buildRubric` が返す項目が5〜7個でなければ1回やり直し、それでも外れたら `SEED_RUBRIC`。

- [ ] **手順1：失敗するテストを書く**

```ts
const v = (id: string, views: number, sec = 30, ch = id): RawVideo => ({ videoId: id, title: id, channelId: ch, views, durationSec: sec });
const c = (id: string, subs: number | null): RawChannel => ({ channelId: id, subscribers: subs });
test("長さを読む", () => { expect(parseIsoDuration("PT1M5S")).toBe(65); expect(parseIsoDuration("PT45S")).toBe(45); });
test("使える動画が8本あれば、比の上位5本と下位3本を選ぶ", () => {
  const videos = [1,2,3,4,5,6,7,8,9].map(n => v(`v${n}`, n * 10000));
  const channels = videos.map(x => c(x.channelId, 1000));
  const r = pickBenchmarks(videos, channels);
  expect(r.enough).toBe(true);
  if (r.enough) {
    expect(r.picked.filter(p => p.tier === "strong").map(p => p.videoId)).toEqual(["v9","v8","v7","v6","v5"]);
    expect(r.picked.filter(p => p.tier === "weak").map(p => p.videoId)).toEqual(["v1","v2","v3"]);
    expect(r.picked[0].ratio).toBe(90);
  }
});
test("長い動画、再生の少ない動画、登録者数が非公開・少ないチャンネルは使わない", () => {
  const videos = [v("long", 50000, 61), v("few", 999), v("hidden", 50000), v("tiny", 50000), v("ok", 50000)];
  const channels = [c("long", 1000), c("few", 1000), c("hidden", null), c("tiny", 99), c("ok", 1000)];
  expect(pickBenchmarks(videos, channels)).toEqual({ enough: false, usable: 1 });
});
// tests/research/rubric.test.ts
test("業種+地域で足りなければ業種だけで探し、それでも足りなければ手書きの基準", async () => {
  const yt = fakeYouTube({ searchResults: { "歯科 世田谷 ショート": ["a"], "歯科 ショート": ["a", "b"] } });
  const r = await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb() }, { industry: "歯科", area: "世田谷", summary: "", facts: [] });
  expect(yt.queries).toEqual(["歯科 世田谷 ショート", "歯科 ショート"]);
  expect(r.source).toBe("handwritten");
});
test("YouTube が失敗しても例外にせず、手書きの基準で進む", async () => {
  const yt = fakeYouTube({ throwOnSearch: new Error("quotaExceeded") });
  const r = await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb() }, { industry: "歯科", area: "", summary: "", facts: [] });
  expect(r.source).toBe("handwritten");
});
test("保存済みの採点基準があれば、検索しない", async () => {
  const yt = fakeYouTube({});
  await getRubric({ gemini: fakeGemini([]), youtube: yt, db: fakeDb({ rubrics: { 歯科: { ...SEED_RUBRIC, industry: "歯科", source: "benchmarks" } } }) },
                  { industry: "歯科", area: "", summary: "", facts: [] });
  expect(yt.queries).toEqual([]);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `youtube.server.ts`、`benchmark.ts`、`rubric.ts` を書く。`tests/fakes.ts` に `fakeYouTube` と `fakeDb` を足す。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：確かめる**　「歯科」で本物の `getRubric` を1回動かす。選ばれた8本を YouTube で開き、60秒以下の動画であること、`strong` の5本が `weak` の3本より再生数÷登録者数で上であることを確かめる。採点基準の各項目の `evidence` が、選ばれた動画のIDであることを確かめる。
- [ ] **手順6：** コミットする。

---

### タスク12：提案と台本、調査の流れ

**ファイル：**
- 作る：`app/lib/research/propose.ts`、`workers/research-workflow.ts`、`app/routes/api.projects.ts`、`app/routes/api.projects.$id.description.ts`、`app/routes/api.proposals.$id.choose.ts`、`app/components/Research.tsx`、`tests/research/propose.test.ts`
- 直す：`app/routes/app.p.$id.tsx`、`workers/factory-workflow.ts`（採点基準を `rubrics` から読む）、`wrangler.jsonc`、`workers/app.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/research/propose.ts
export function proposeVideos(gemini: Gemini, args: { profile: SiteProfile; pages: Page[]; rubric: Rubric; rules: PlaybookRule[] }): Promise<Proposal[]>; // 必ず3つ
// workers/research-workflow.ts
export type ResearchParams = { projectId: string; description?: string };
export class ResearchWorkflow extends WorkflowEntrypoint<Env, ResearchParams> {}
```

`proposeVideos` は、各提案の台本を `verifyScript` にかけ、外れた文を除いたものを返す。`Proposal.criteria` には、採点基準にある項目のIDだけを入れる。

調査の流れの段（`projects.step` に入る）：`サイトを読む` → `競合の動画を見る` → `提案を作る`。`isTooThin` のときは `projects.status = "needs_description"` で止まり、画面に説明を貼り付ける欄を出す。`POST /api/projects/:id/description` が説明を受け取り、それを1ページとして扱って流れを始め直す。

`POST /api/projects`　本体 `{ url, passcode }` → `{ id }`。合言葉が違えば `403`。URLが `http(s)://` で始まらなければ `400`。

`POST /api/proposals/:id/choose`　その提案の `chosen` を立てる（同じプロジェクトのほかの提案は下ろす）。「これを撮る」を押したときに呼ぶ。撮り直しの台本（タスク14）は、選ばれた提案をもとにする。

- [ ] **手順1：失敗するテストを書く**

```ts
test("提案は3つ。根拠の無い事実の文は台本から外れ、採点基準に無い項目は外れる", async () => {
  const draft = [1, 2, 3].map(n => ({ id: `p${n}`, title: `案${n}`, why: "w", criteria: ["hook", "存在しない項目"], talkingPoints: ["a"],
    script: [{ text: "平日は夜8時まで開いています。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "平日20時まで診療しています" },
             { text: "痛みはまったくありません。", factual: true, sourceUrl: "https://ex.jp/", sourceQuote: "無痛治療を保証します" }] }));
  const g = fakeGemini([draft, { overreach: [] }, { overreach: [] }, { overreach: [] }]);
  const out = await proposeVideos(g, { profile: PROFILE, pages: PAGES, rubric: SEED_RUBRIC, rules: [] });
  expect(out).toHaveLength(3);
  expect(out[0].script.map(l => l.text)).toEqual(["平日は夜8時まで開いています。"]);
  expect(out[0].criteria).toEqual(["hook"]);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `propose.ts` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** `ResearchWorkflow`、3つのAPI、画面の「① 調査」「② 提案」「⑥ 参考にした動画」を書く。採点基準が `handwritten` のときは「⑥」に「手書きの基準を使っています」と出す。工場の流れが、仮の採点基準ではなく `rubrics` のものを使うように直す。
- [ ] **手順6：確かめる**　実在する事業者のURLで、5分以内に提案が3つ出ること、台本の事実の文それぞれに、もとになったサイトの文とページへのリンクが出ることを確かめる。画像ばかりのサイトで、説明を貼り付ける欄に切り替わることを確かめる。合言葉を間違えると作れないことを確かめる。
- [ ] **手順7：** コミットする。

---

### タスク13：ノウハウ帳と対照

設計書 5.7 の「同じ素材での比較」を、**2回目以降のテイク**で行います。場面（`Moment`）は同じにし、編集だけを「ノウハウ帳あり」と「なし」で変えます。学びは別のテイクから来ているので、素材も学びの出どころも混ざりません。

**ファイル：**
- 作る：`app/lib/factory/playbook.ts`、`app/routes/app.playbook.tsx`、`tests/factory/playbook.test.ts`
- 直す：`app/lib/factory/run.ts`（`runControl` を足す）、`workers/factory-workflow.ts`、`app/components/Factory.tsx`、`tests/factory/run.test.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/factory/playbook.ts
export type Win = { clipVersionId: string; changeNote: string; before: Evaluation; after: Evaluation };
export function gains(win: Win): { criterion: string; delta: number }[];     // 点が上がった項目だけ
export function extractLessons(gemini: Gemini, wins: Win[]): Promise<Omit<PlaybookRule, "id">[]>;
// app/lib/factory/run.ts
export function runControl(deps: FactoryDeps, args: { projectId: string; clipId: string; moment: Moment; withPlaybook: { versionId: string; r2Key: string };
  transcript: Transcript; silences: Silence[]; rubric: Rubric; source: { width: number; height: number } }): Promise<Pairwise>;
```

`extractLessons` に渡すのは、`adopted` になった版だけ。返ってきた学びのうち、`evidence` が空のもの、`evidence` の版が `wins` に無いものは捨てる。`target` は、編集で直せることなら `edit`、撮るときに直すことなら `script`。

`runControl` は、同じ場面からノウハウ帳なし（`rules: []`）で1版を作り、`kind = "control"` として保存し、ノウハウ帳ありの1版と `comparePair` にかける（`next` がノウハウ帳あり）。工場の流れは、**ノウハウ帳が空でないときだけ** `対照` の段を動かし、最後に `学び` の段で `extractLessons` の結果を `playbook_rules` に足す。

- [ ] **手順1：失敗するテストを書く**

```ts
test("上がった項目だけを数える", () => {
  const before: Evaluation = { total: 50, scores: [{ criterion: "hook", score: 2, reason: "", fix: "" }, { criterion: "pace", score: 3, reason: "", fix: "" }] };
  const after: Evaluation  = { total: 70, scores: [{ criterion: "hook", score: 4, reason: "", fix: "" }, { criterion: "pace", score: 3, reason: "", fix: "" }] };
  expect(gains({ clipVersionId: "v2", changeNote: "問いかけから始めた", before, after })).toEqual([{ criterion: "hook", delta: 2 }]);
});
test("根拠の無い学び、勝っていない版を根拠にした学びは捨てる", async () => {
  const g = fakeGemini([[
    { target: "edit", text: "問いかけから始める", evidence: [{ clipVersionId: "v2", criterion: "hook", delta: 2 }] },
    { target: "edit", text: "根拠なし", evidence: [] },
    { target: "script", text: "知らない版", evidence: [{ clipVersionId: "v9", criterion: "cta", delta: 1 }] } ]]);
  const out = await extractLessons(g, [WIN_V2]);
  expect(out.map(r => r.text)).toEqual(["問いかけから始める"]);
});
test("対照：同じ場面を、ノウハウ帳なしで作って見比べる", async () => {
  const deps = fakeDeps({ drafts: [RECIPE], pairwise: [{ winner: "new", reason: "冒頭が強い" }] });
  const p = await runControl(deps, ARGS_CONTROL);
  expect(deps.draftCalls[0].rules).toEqual([]);
  expect(deps.draftCalls[0].moment).toEqual(ARGS_CONTROL.moment);
  expect(deps.db.versions[0]).toMatchObject({ kind: "control" });
  expect(p.winner).toBe("new");
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `playbook.ts` と `runControl` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** 工場の流れに `対照` と `学び` の段を足す。`/app/playbook`（学びの一覧と、根拠の版へのリンク）を書く。「④ 工場」に、対照の結果（「ノウハウ帳あり／なし」の2本と、見比べの勝ち負け・理由）を出す。
- [ ] **手順6：確かめる**　1本目の動画を流し、`/app/playbook` に根拠つきの学びが1つ以上入ることを確かめる。別の動画を2回目のテイクとして流し、対照の結果が3本ぶん出ることを確かめる。
- [ ] **手順7：** コミットする。

---

### タスク14：撮り直し

**ファイル：**
- 作る：`app/lib/factory/reshoot.ts`、`app/components/Reshoot.tsx`、`tests/factory/reshoot.test.ts`
- 直す：`workers/factory-workflow.ts`、`app/routes/app.p.$id.tsx`

**ほかのタスクに渡すもの：**

```ts
// app/lib/factory/reshoot.ts
export type ReshootBrief = { requests: { text: string; criterion: string }[]; script: ScriptLine[] };
export function buildReshootBrief(gemini: Gemini, args: { proposal: Proposal; bestEvaluations: Evaluation[]; rubric: Rubric;
  rules: PlaybookRule[]; pages: Page[] }): Promise<ReshootBrief>;
export function weakCriteria(bestEvaluations: Evaluation[]): string[];   // 最良の版でも3点以下の項目。編集では直せなかったもの
```

`weakCriteria` は、クリップごとの最良の版の採点を見て、**半分以上のクリップで3点以下**だった項目を返します。`buildReshootBrief` は、その項目だけを取り上げ、ノウハウ帳の `script` 向けの学びを使い、直した台本を `verifyScript` にかけてから返す。`requests` は3つまで。`weakCriteria` が空なら、`requests` は空で、台本は元のまま返す。

- [ ] **手順1：失敗するテストを書く**

```ts
test("最良の版でも3点以下の項目だけを取り上げる", () => {
  const ev = (hook: 1|2|3|4|5, cta: 1|2|3|4|5): Evaluation => ({ total: 0, scores: [
    { criterion: "hook", score: hook, reason: "", fix: "" }, { criterion: "cta", score: cta, reason: "", fix: "" }] });
  expect(weakCriteria([ev(4, 2), ev(5, 3), ev(4, 4)])).toEqual(["cta"]);
  expect(weakCriteria([ev(4, 4)])).toEqual([]);
});
test("弱い項目が無ければ、お願いは空で、AIを呼ばない", async () => {
  const g = fakeGemini([]);
  const b = await buildReshootBrief(g, { proposal: PROPOSAL, bestEvaluations: [EV(4)], rubric: SEED_RUBRIC, rules: [], pages: PAGES });
  expect(b.requests).toEqual([]);
  expect(b.script).toEqual(PROPOSAL.script);
  expect(g.calls).toHaveLength(0);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `reshoot.ts` を書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** 工場の流れの最後に `次の撮影` の段を足し、結果を `takes.reshoot_json` に入れる。画面の「⑤ 次の撮影」（お願い、直した台本、2回目のアップロード）と、テイクどうしの比較（1回目と2回目の1版の点数を並べ、**「素材が違うので、点数の差には撮り方の違いも含まれます」** と添える）を書く。
- [ ] **手順6：確かめる**　2回目の動画を送ると、同じプロジェクトの2つ目のテイクとして流れ、1回目と並んで見えることを確かめる。
- [ ] **手順7：** コミットする。

---

### タスク15：ランディングページ、削除、公開前の確認

**ファイル：**
- 作る：`app/routes/home.tsx`、`app/routes/api.projects.$id.delete.ts`、`app/lib/delete.server.ts`、`tests/delete.test.ts`
- 消す：`app/routes/api.debug.render.ts`

**ほかのタスクに渡すもの：**

```ts
// app/lib/delete.server.ts
export function deleteProject(deps: { db: Db; bucket: { list(o: { prefix: string; cursor?: string }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
  delete(keys: string[]): Promise<void> } }, projectId: string): Promise<{ objects: number }>;
```

`POST /api/projects/:id/delete`　本体 `{ passcode }`。合言葉が違えば `403`。

ランディングページに置くもの：ひと言の説明（README の1行目）、3段階の使い方、1版と最良の版を並べた見本の動画、URLと合言葉の入力欄。見た目は担当する人に任せる。

- [ ] **手順1：失敗するテストを書く**

```ts
test("プロジェクトの下のファイルを、ページをまたいで全部消し、ほかのプロジェクトには触れない", async () => {
  const bucket = fakeBucket(["projects/p1/takes/t1/source", "projects/p1/clips/c1/v1.mp4", "projects/p10/takes/t9/source"], { pageSize: 1 });
  const db = fakeDb({ projects: ["p1", "p10"] });
  const r = await deleteProject({ db, bucket }, "p1");
  expect(r.objects).toBe(2);
  expect(bucket.keys()).toEqual(["projects/p10/takes/t9/source"]);      // "projects/p1" で始まる p10 を巻き込まない
  expect(db.projectIds()).toEqual(["p10"]);
});
```

- [ ] **手順2：** `pnpm test` で落ちることを確かめる。
- [ ] **手順3：** `delete.server.ts`（消す範囲は `projects/{id}/`。末尾の `/` を必ず付ける）とAPIを書く。
- [ ] **手順4：** `pnpm test` が通ることを確かめる。
- [ ] **手順5：** ランディングページを書く。確認用のAPIを消す。
- [ ] **手順6：公開前に確かめる**
  - `curl -s -o /dev/null -w "%{http_code}" https://<R2 のバケットの公開URL>/` が `200` を返さない（バケットが公開されていない）。
  - `git log -p | grep -n -i -E "AIza[0-9A-Za-z_-]{20,}|secret_access_key\s*[:=]\s*['\"][A-Za-z0-9]"` が何も返さない。
  - スマートフォンで、ランディングページからURLを入れて、提案が出るまで進める。
  - 設計書10章の「できたと言える条件」を1つずつ確かめ、結果を `docs/decisions.md` に書く。
- [ ] **手順7：** コミットする。

---

### タスク16：デモの準備

コードは書きません。設計書9章の進め方に従います。

- [ ] **手順1：** デモに使う事業者から、サイトと動画を公開してよいという承諾をもらう。
- [ ] **手順2：** その事業者のURLで調査を流し、提案の台本で1回目を撮る（10分前後）。
- [ ] **手順3：** 1回目を流し、「次の撮影へのお願い」と直した台本で、同じ人が同じ題材で2回目を撮って流す。
- [ ] **手順4：** チームの3人が、版の番号を隠した状態で、各クリップの1版と最良の版を見比べる。どちらが良いかと理由を書き、結果を `docs/decisions.md` に残す。3人のうち2人以上が「最良の版が良い」と答えたクリップが過半数に届かなければ、採点基準か編集役の指示を直して、手順2で撮った素材をもう一度流す。
- [ ] **手順5：** 見せるプロジェクトのURLを `README.md` に書く。うまくいった版だけを集めず、1回の実行をそのまま見せる。

---

## 追補（2026-12-05）：shorts-pipeline からの移植

同僚のブランチ `feat/upload-to-shorts` の `shorts-pipeline/` は、「撮った動画を入れると、仕上がったショート動画が最大3本出てくる」ところまで動いています。その使える部分を、このアプリ（Cloudflare）に移します。決めた経緯は [decisions.md](decisions.md) にあります。

### 移すもの・移さないもの

| `shorts-pipeline` にあるもの | どうするか |
|---|---|
| 字幕を2行までのページに区切る処理（`lib/telop.ts`） | そのまま移す（タスク17） |
| 無音を詰めて、元動画の時間を仕上がりの時間に写す処理（`lib/timeline.ts`） | そのまま移す（タスク17） |
| 強調する言葉の決まり、フック・エンドカード・ズームの計算（`lib/effects.ts`） | そのまま移す（タスク17） |
| フレーム単位でずれない切りつなぎ（`lib/media.ts`） | 考え方を ffmpeg の書き出しに移す（タスク18） |
| 見た目の値（`remotion/theme.ts`）：字幕、フック、進行バー、ズーム、エンドカード | 同じ値を ffmpeg と字幕ファイルで作る（タスク18） |
| 声の大きさをそろえる決まり、効果音（CC0） | 移す（タスク18） |
| ショートの決まり：1本60秒まで、フックは28文字まで、注意書き（公開して問題になりそうな箇所） | 編集レシピの決まりに足す（タスク17） |
| Remotion（ブラウザで描く書き出し）、Next.js の画面、手元のディスクへの保存、OpenAI、承認・公開の流れ | 移さない |
| 話している言葉が1語ずつ光る字幕 | 移さない（Gemini の文字起こしには1語ごとの時刻が無い） |

### 足すタスク

- **タスク17：字幕と時間の計算を移す**　字幕は、AIに書かせるのをやめて、文字起こしからプログラムで作る。これで「字幕に話していない言葉が出る」ことが起きなくなる。編集役のAIが決めるのは、使う区間・見出し・フック・説明文・強調する言葉・注意書き。
- **タスク18（取りやめ）：見た目と音を書き出しに移す**　字幕（テロップ）とBGMは Koki が担当することになったため、行わない。当初の内容：　タスク3で作った ffmpeg の書き出しに、フック、進行バー、ズーム、エンドカード、字幕の出方、声の大きさ、効果音を足す。切りつなぎは、入力を1つにしてフレーム単位で行う。

### ほかのタスクへの影響

- タスク4（Worker から書き出す）：無音の検出は、移した値（−35dB、0.45秒以上）で行う。
- タスク7（1版目を作る）：区間を決めたあとの字幕づくりは、タスク17の `captionsFor` を使う。
- タスク9（直して作り直す）：直すのは区間・フック・強調など。字幕はいつもプログラムが作り直す。
- 進める順番（2026-12-05 夕方に更新）：17（済）→ ランディングページ → 公開 → 11 → 12 → 4 → 7 → 9 → 13 → 14 → 15。先に「URLを入れると提案と台本が出る」ところまでを見られるようにする。
- 字幕とBGMの受け渡し：Claude 側の書き出しは、タスク3の簡単な字幕のままにしておく。Koki の字幕・BGMの処理とどうつなぐかは、まだ決めていない（README の「まだ決まっていないこと」）。
