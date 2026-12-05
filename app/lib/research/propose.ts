import { MODELS, type Gemini } from "../gemini.server";
import type { PlaybookRule, Proposal, Rubric, ScriptLine, SiteProfile } from "../types";
import { quoteExists, verifyScript } from "./facts";
import type { Page } from "./site";
import { timed } from "./timing";

const COUNT = 3;
// 案づくりだけ考える深さを下げる（評価役は既定のまま）。2026-12-05 に10ページの fixture で計測 —
// 既定: 案づくり88秒・残った文 9/6/8、medium: 63秒・8/8/5、low: 41〜52秒・残った文 4/4/2 と 5/6/6（2回で食い違い、不安定）
export const DRAFT_THINKING = "medium";
// 案づくりの1回の呼び出しの上限
export const DRAFT_TIMEOUT_MS = 150_000;
// 案づくりの段・事実確認の段、それぞれの上限。1回の段で呼び出しは最大4回ありうる
// （案の数が足りないときのやり直し 2回 × 返事が不正なときの json() のやり直し 2回）。
// 4 × 150秒 = 600秒 は段の上限を超えるので、呼び出しごとの上限ではなく「段の始めに決めた期限」で収める：
// 期限 = 段の上限 − DEADLINE_MARGIN_MS。各呼び出しの上限は期限までの残りを超えず、残りが20秒を切ったら次の呼び出しは始めない。
// 事実確認の3案は Promise.all で並べるので、同じ期限を共有する。
// 150秒×2回 ≦ 330秒 は、遅い返事が1回あっても2回目が入る目安（tests/research/propose.test.ts の「時間の上限」）
export const PROPOSE_STEP_TIMEOUT_MS = 330_000;
const DEADLINE_MARGIN_MS = 20_000;
const PROMPT_CHARS_PER_PAGE = 6000;

const PROPOSALS_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      id: { type: "string" },
      title: { type: "string" },
      why: { type: "string" },
      criteria: { type: "array", items: { type: "string" } },
      talkingPoints: { type: "array", items: { type: "string" } },
      script: {
        type: "array",
        items: {
          type: "object",
          properties: {
            text: { type: "string" }, factual: { type: "boolean" },
            sourceUrl: { type: "string" }, sourceQuote: { type: "string" },
          },
          required: ["text", "factual"],
        },
      },
    },
    required: ["id", "title", "why", "criteria", "talkingPoints", "script"],
  },
};

function prompt(args: { profile: SiteProfile; pages: Page[]; rubric: Rubric; rules: PlaybookRule[] }, note: string): string {
  const { profile, pages, rubric, rules } = args;
  const scriptRules = rules.filter(r => r.target === "script");
  return [
    `業種：${profile.industry}\n地域：${profile.area}\n要約：${profile.summary}`,
    "サイトから取り出した事実：\n" + profile.facts.map(f => `- ${f.claim}（${f.sourceUrl}／引用：${f.sourceQuote}）`).join("\n"),
    "採点基準（id：名前 — 5点の状態）：\n" + rubric.criteria.map(c => `- ${c.id}：${c.name} — ${c.good}`).join("\n"),
    scriptRules.length > 0 ? "これまでの撮影から分かった、台本についての学び：\n" + scriptRules.map(r => `- ${r.text}`).join("\n") : "",
    `この事業者のオーナーが撮るとよい動画を${COUNT}つ提案してください。1つの案は、スマートフォンで3分ほど撮る1回の撮影です。その撮影から20〜60秒のショート動画を3本切り出します。`,
    "各案：id（p1・p2・p3）、title（案の名前）、why（勧める理由。サイトのどの内容にもとづくか、採点基準のどの項目に効くか）、" +
      "criteria（効く採点基準の id。上の一覧にある id だけ）、talkingPoints（話してほしいことを3〜6個）、script（話し言葉の台本。6〜12文）。",
    "script の各文：text（話す文）、factual（事業者についての事実を述べる文なら true、挨拶・意見・呼びかけなら false）。" +
      "factual が true の文には sourceUrl（その事実が載っているページのURL）と sourceQuote（下の本文からそのまま抜き出した一続きの文。言い換えない）を必ず付けてください。" +
      "本文に無い事実（数字・保証・程度・実績など）は書かないでください。",
    "サイトの本文：\n" + pages.map(p => `# ${p.url}\n${p.text.slice(0, PROMPT_CHARS_PER_PAGE)}`).join("\n\n"),
    note,
  ].filter(Boolean).join("\n\n");
}

// 引用が実際に載っているページを出典にする（モデルが書いたURLが違っていても、画面のリンクが正しいページを指すように）。
// どのページにも無ければ、モデルが書いたURLは信用せず空にする
export function pointAtSource(line: ScriptLine, pages: Page[]): ScriptLine {
  if (!line.factual || !line.sourceQuote) return line;
  const page = pages.find(p => quoteExists(line.sourceQuote!, [p]));
  return { ...line, sourceUrl: page?.url };
}

type ProposeArgs = { profile: SiteProfile; pages: Page[]; rubric: Rubric; rules: PlaybookRule[] };

// 案を3つ作る（数が足りなければ1度だけ頼み直す）。事実の確認はまだしない
export async function draftProposals(gemini: Gemini, args: ProposeArgs, now: () => number = Date.now): Promise<Proposal[]> {
  const deadlineAt = now() + PROPOSE_STEP_TIMEOUT_MS - DEADLINE_MARGIN_MS;
  let drafts: Proposal[] = [];
  let note = "";
  for (let attempt = 0; attempt < 2 && drafts.length < COUNT; attempt++) {
    drafts = await timed("draft", () => gemini.json<Proposal[]>({
      model: MODELS.editor,
      system: "あなたは店舗・医院のショート動画を企画する編集者です。サイトに書かれていることだけを事実として使います。",
      text: prompt(args, note),
      schema: PROPOSALS_SCHEMA,
      thinkingLevel: DRAFT_THINKING,
      timeoutMs: DRAFT_TIMEOUT_MS,
      deadlineAt,
    }));
    note = `前回は案が${drafts.length}つでした。必ず${COUNT}つ返してください。`;
  }
  if (drafts.length < COUNT) throw new Error(`提案が${COUNT}つそろわなかった（${drafts.length}つ）`);
  return drafts.slice(0, COUNT);
}

// 案ごとに台本の事実を確かめ、出典を正しいページに付け直す（3案は並べて確かめる）
export async function checkFacts(
  gemini: Gemini,
  args: { drafts: Proposal[]; pages: Page[]; rubric: Rubric },
  now: () => number = Date.now,
): Promise<Proposal[]> {
  const deadlineAt = now() + PROPOSE_STEP_TIMEOUT_MS - DEADLINE_MARGIN_MS;
  const known = new Set(args.rubric.criteria.map(c => c.id));
  return Promise.all(
    args.drafts.map(async draft => {
      const { kept } = await verifyScript(gemini, draft.script, args.pages, deadlineAt);
      return {
        ...draft,
        criteria: [...new Set(draft.criteria.filter(id => known.has(id)))],
        script: kept.map(l => pointAtSource(l, args.pages)),
      };
    }),
  );
}

export async function proposeVideos(gemini: Gemini, args: ProposeArgs): Promise<Proposal[]> {
  const drafts = await draftProposals(gemini, args);
  return checkFacts(gemini, { drafts, pages: args.pages, rubric: args.rubric });
}
