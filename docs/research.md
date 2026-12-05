# 調べたこと

設計の前提になる事実を、出典つきで残します。確認日：2026-12-05。

## YouTube：競合動画の「どこまで見られたか」は取れない

- 視聴維持率（`audienceWatchRatio`、`relativeRetentionPerformance`）は YouTube Analytics API の指標で、**自分が所有するチャンネルの動画にしか使えません**。リクエストには必ず OAuth の認可が要り、対象は `channel==MINE`（認可したユーザー自身のチャンネル）です。
  - https://developers.google.com/youtube/analytics/metrics
  - https://developers.google.com/youtube/analytics/channel_reports
- 他のチャンネルの動画について公開API（YouTube Data API）で取れるのは、再生数・高評価数・コメント数・動画の長さなどです。
  - https://developers.google.com/youtube/v3/docs/videos

**設計への影響**：競合動画の評価は、視聴維持率の代わりになるもので組み立てる必要があります。自社の動画を投稿したあとなら、自社チャンネルの視聴維持率は取れます。

## Gemini：公開されている YouTube 動画をURLのまま見せられる

- Gemini API は、公開されている YouTube 動画のURLをそのまま入力に取れます（プレビュー機能。無料枠は1日あたり動画8時間まで。非公開・限定公開の動画は不可）。
- アップロードした動画は File API で渡せます（無料枠は1ファイル2GBまで、有料は20GBまで）。
- 時刻つきの文字起こしだけを安く取り出すこと、動画の一部の区間だけを指定して見せることができます。
  - https://ai.google.dev/gemini-api/docs/video-understanding

**設計への影響**：競合のショート動画を Gemini に直接見せて、「冒頭で何をしているか」「どんな構成か」を読み取らせることができます。

## Cloudflare：動画を切り出す手段は3つあり、それぞれ制約がある

| 手段 | できること | 制約 | 出典 |
|---|---|---|---|
| Media Transformations | R2 の動画を、URLの指定だけで切り出し・縦型に切り抜き | 入力は100MB未満・10分まで。出力は1〜60秒。字幕の焼き込みや、区間の並べ替えはできない | https://developers.cloudflare.com/stream/transform-videos/ |
| Stream の切り出しAPI | 開始・終了の秒数を指定して新しい動画を作る | 動画を R2 ではなく Stream に置く必要がある。連続した1区間のみ | https://developers.cloudflare.com/stream/edit-videos/video-clipping/ |
| Containers | ffmpeg を入れたコンテナを Worker から動かす。並べ替えも字幕の焼き込みも自由 | Workers の有料プランが必要。作る量がいちばん多い | https://developers.cloudflare.com/containers/ |

- Worker が受け取れるリクエスト本体は、無料・Pro プランでは100MBまでです。10分の動画はこれを超えるので、**ブラウザから R2 へ直接アップロードする**形にします。
  - https://developers.cloudflare.com/workers/platform/limits/

## Cloudflare Containers：1台の大きさ

- あらかじめ用意された大きさは6種類で、いちばん小さいものが 1/16 vCPU・256MiB・ディスク2GB、いちばん大きいものが 4 vCPU・12GiB・ディスク20GB です。
- Workers の有料プラン（月5ドル）に、一定の利用量が含まれます。
  - https://developers.cloudflare.com/containers/platform/limits/
  - https://developers.cloudflare.com/containers/pricing/

## Gemini：モデル

- 公式のモデル一覧に `gemini-4-carbon`（いちばん賢い）、`gemini-4-neon`（速い）、`gemini-4-hydrogen`（軽い）があり、いずれも動画を入力にできます。
  - https://ai.google.dev/gemini-api/docs/models

## YouTube Data API：検索の回数とチャンネルの登録者数

- 動画の検索（`search.list`）は、初期設定で1日100回までです。動画やチャンネルの情報の取得は、それとは別の枠（1日1万単位、1回1単位）です。
  - https://developers.google.com/youtube/v3/determine_quota_cost
- チャンネルの登録者数は、上から3桁に丸められた値で返ります。非公開にしているチャンネルもあります。
  - https://developers.google.com/youtube/v3/docs/channels

## 2026年に呼び出し方が変わったもの

実装するときは、記憶ではなく下のページに従ってください。

- **Gemini API** は Interactions API（`client.interactions.create`）が標準です。動画は `{"type": "video", "uri": ...}` で渡し、決まった形のJSONは `response_format` で指定します。アップロードしたファイルは1ファイル2GBまでで、48時間で消えます。
  - https://ai.google.dev/gemini-api/docs/quickstart
  - https://ai.google.dev/gemini-api/docs/structured-output
  - https://ai.google.dev/gemini-api/docs/files
- **Cloudflare Containers** は、Durable Object の `ctx.container.start()` で起動し、`exec()` で中のコマンドを動かします。
  - https://developers.cloudflare.com/containers/get-started/
  - https://developers.cloudflare.com/containers/api/durable-object-container/
- **React Router** は、`create-cloudflare` で作ると v8 が入ります。
  - https://developers.cloudflare.com/workers/framework-guides/web-apps/react-router/
