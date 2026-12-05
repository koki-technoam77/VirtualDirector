# Video Factory

> 動画を始めたいけれど、まだ始められていない会社のための、ショート動画づくりサービス。

ハッカソン用のプロジェクトです。プロジェクトの名前は **Video Factory** です（以前は「動画ファクトリー」と呼んでいました。リポジトリの名前は VirtualDirector のままです）。このリポジトリに、アイデア・決めたこと・コードをすべて置きます。

- **いま見られるもの（試作）：https://video-factory.alex-weber-k.workers.dev** （ランディングページ。入力欄はまだ動きません。作業中のブランチは `prototype`）
- 元のメモ：[docs/idea-memo.md](docs/idea-memo.md)
- 決めたことの記録：[docs/decisions.md](docs/decisions.md)
- 設計書：[docs/design.md](docs/design.md)
- 実装計画（タスクと分担）：[docs/plan.md](docs/plan.md)
- 調べたこと：[docs/research.md](docs/research.md)

## 何を作るのか

サイトのURLを入れるだけで、「何を撮ればいいか」の提案から、撮った動画の切り出し、「次はここを直すともっと良くなる」という改善の提案までを、ひとつの流れで届けます。

動画を始められない理由は、編集が難しいことよりも、**何を話せばいいか分からない**ことと、**出来が良いのか悪いのか自分では判断できない**ことにあります。このサービスは、その2つを代わりに引き受けます。

## 誰のためのサービスか

- まだ動画を始めていないクリニック
- スモールビジネスのオーナー

動画の知識も、編集の時間も、専任の担当者もいない人たちです。

## 利用の流れ

1. **URLを入れる**　自社サイトのURL（またはYouTubeチャンネルのリンク）を入力する。
2. **撮るべき動画の提案を受け取る**　サイトの内容をもとに、どんな動画を撮るとよいかを提案する。
3. **台本を受け取る**　話してほしいことを箇条書きで、必要なら台本の形で渡す。あとは動画がアップロードされるのを待つ。
4. **10分ほど撮ってアップロードする**　アップロードされた動画を文字起こしし、マーケティングに使えるショート動画を2〜3本切り出す。
5. **評価と改善の提案を受け取る**　切り出した動画を競合の動画と比べて評価し、どう直せばさらに良くなるかを提案する。

## プロジェクトの核：動画の「ソフトウェアファクトリー」

このプロジェクトでいちばん伝えたいのは、動画を1本作る道具ではなく、**作るたびに出力が良くなっていく仕組み**だという点です。

```mermaid
flowchart LR
    A[サイトのURL] --> B[撮る動画の提案と台本]
    B --> C[撮影・アップロード]
    C --> D[文字起こしと切り出し<br>ショート動画 2〜3本]
    D --> E[評価<br>競合の動画と比べる]
    E --> F[改善の提案]
    F --> B
    F --> D
```

- 評価は主にAIが行います。
- 評価の材料には、YouTube APIから集めた競合動画の情報（どの動画がよく見られているか、視聴者がどこまで見ているか）を使います。
- 評価の結果は、次の台本と次の切り出しに戻ります。この「評価して、直して、また評価する」輪を回すことで、個々の動画だけでなく、出力する仕組み全体を良くしていきます。

## ハッカソンで見せたいもの

1. **改善を2回以上回した動画**　同じ題材で、1回目・2回目・3回目と良くなっていく過程を見せる。
2. **ランディングページ**
3. **アプリ本体のサイト**

## 技術の方針

| 項目 | 方針 |
|---|---|
| ホスティング | すべて Cloudflare に置く |
| AI | 使えるところでは Gemini API を使う |
| 動画の保存 | Cloudflare R2 |
| 意思決定の記録 | すべてこのリポジトリに残す（[docs/decisions.md](docs/decisions.md)） |

## まだ決まっていないこと

決まり次第、[docs/decisions.md](docs/decisions.md) に移します。

- **締め切りと、デモの見せ方**
- **役割分担**（字幕とBGMは Koki。それ以外の分け方は未定）
- **Koki の字幕・BGMの処理と、Cloudflare 側の流れのつなぎ方**

## 動かし方（ローカル）

```bash
pnpm install
cp .dev.vars.example .dev.vars        # 値を入れる（.dev.vars は git に入れない）
pnpm exec wrangler d1 migrations apply video-factory --local
pnpm dev                              # http://localhost:5173/
pnpm test                             # vitest run
pnpm typecheck
```

ローカルでは R2 の署名つきURLが使えないので、`.dev.vars` に次の2行を入れて開発用の中継（`/api/dev/r2/*`）を使います。この中継は `LOCAL_DEV=1` のときだけ動き、それ以外は 404 を返します。

```
LOCAL_DEV=1
LOCAL_BASE_URL=http://localhost:5173
```

（`LOCAL_BASE_URL` は `pnpm dev` が使うポートに合わせます。公開先には入れません。）

試しにプロジェクトの行を入れるには：
`pnpm exec wrangler d1 execute video-factory --local --command "INSERT INTO projects (id,url,status) VALUES ('p1','https://example.com','proposed')"`
そのあと http://localhost:5173/app/p/p1 で動画を送れます。

公開先のURL：未公開

## 公開するとき

- バケット `video-factory` に、ブラウザからの `PUT` を許す CORS を設定します（`<公開先のオリジン>` は実際のURLに置き換える）。

```json
[
  {
    "AllowedOrigins": ["<公開先のオリジン>"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

  設定は `wrangler r2 bucket cors set video-factory --file cors.json`、またはダッシュボードの R2 > バケット > 設定 > CORS で行えます。
- Worker のシークレットに `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` を入れます（R2 の API トークンを作る）。`LOCAL_DEV` と `LOCAL_BASE_URL` は入れません。

## リポジトリの構成

```
README.md            このファイル。プロジェクトの核
docs/idea-memo.md    最初のアイデアメモ（原文のまま）
docs/decisions.md    決めたことの記録
docs/research.md     調べたこと（出典つき）
docs/design.md       プロトタイプの設計書
docs/plan.md         実装計画（16のタスクと分担）
app/                 アプリ本体（React Router、Cloudflare Workers）
migrations/          D1 のマイグレーション
tests/               テスト
```

## 進め方のお願い

- 何かを決めたら、[docs/decisions.md](docs/decisions.md) に1行足してください。日付・決めたこと・理由の3つがあれば十分です。
- 迷っていることは、上の「まだ決まっていないこと」に足してください。
