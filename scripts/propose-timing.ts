// 提案づくりの所要時間を1回だけ測る手動の計測スクリプト（Worker には入らない）。
// 実行（新しい依存なし。esbuild は devDependency にある）:
//   pnpm exec esbuild scripts/propose-timing.ts --bundle --platform=node --format=esm --outfile=/tmp/propose-timing.mjs
//   GEMINI_API_KEY=... node /tmp/propose-timing.mjs            # fixture を使って測る
//   node /tmp/propose-timing.mjs --fetch https://example.jp/   # fixture を作り直す（公開ページだけ）
// キーは環境変数 GEMINI_API_KEY からだけ読む。
import { readFileSync, writeFileSync } from "node:fs";
import { createGemini } from "../app/lib/gemini.server";
import { checkFacts, draftProposals } from "../app/lib/research/propose";
import { fetchSite, profileSite, type Page } from "../app/lib/research/site";
import { SEED_RUBRIC } from "../app/lib/rubric-seed";
import type { SiteProfile } from "../app/lib/types";

const FIXTURE = `${process.cwd()}/scripts/fixtures/small-business-site.json`; // リポジトリのルートで実行する
const PAGE_CHARS = 6000; // workers/research-pages.ts と同じ

type Fixture = { source: string; pages: Page[]; profile?: SiteProfile };

const fetchIdx = process.argv.indexOf("--fetch");
if (fetchIdx > 0) {
  const url = process.argv[fetchIdx + 1];
  const pages = (await fetchSite(url)).map(p => ({ url: p.url, text: p.text.slice(0, PAGE_CHARS) }));
  const fixture: Fixture = { source: url, pages };
  writeFileSync(FIXTURE, JSON.stringify(fixture, null, 1));
  console.log(`fixture: ${pages.length} pages, ${JSON.stringify(fixture).length} bytes`);
  process.exit(0);
}

const key = process.env.GEMINI_API_KEY;
if (!key) { console.error("GEMINI_API_KEY is not set"); process.exit(1); }
const gemini = createGemini(key);
const fixture: Fixture = JSON.parse(readFileSync(FIXTURE, "utf8"));

// 提案づくりへの入力（業種・事実）は profileSite で作る。この呼び出しは計測の対象外
let profile = fixture.profile;
if (!profile) {
  profile = await profileSite(gemini, fixture.pages);
  fixture.profile = profile;
  writeFileSync(FIXTURE, JSON.stringify(fixture, null, 1));
}
const args = { profile, pages: fixture.pages, rubric: SEED_RUBRIC, rules: [] };

let t = Date.now();
const drafts = await draftProposals(gemini, args);
const draftMs = Date.now() - t;
t = Date.now();
const proposals = await checkFacts(gemini, { drafts, pages: fixture.pages, rubric: SEED_RUBRIC });
const checkMs = Date.now() - t;
console.log(JSON.stringify({
  draftStepMs: draftMs, checkStepMs: checkMs, totalMs: draftMs + checkMs,
  pages: fixture.pages.length, pageChars: fixture.pages.reduce((n, p) => n + p.text.length, 0),
  scriptLines: drafts.map(d => d.script.length), keptLines: proposals.map(p => p.script.length),
}));
