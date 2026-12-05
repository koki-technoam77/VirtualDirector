import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from "cloudflare:workers";

import { createDb, type Db } from "../app/lib/db.server";
import { createGemini } from "../app/lib/gemini.server";
import { checkFacts, draftProposals, PROPOSE_STEP_TIMEOUT_MS } from "../app/lib/research/propose";
import { getRubric } from "../app/lib/research/rubric";
import { isTooThin, profileSite, type Page } from "../app/lib/research/site";
import { SEED_RUBRIC } from "../app/lib/rubric-seed";
import type { Rubric, SiteProfile } from "../app/lib/types";
import { createYouTube } from "../app/lib/youtube.server";
import { projectPages } from "./research-pages";

// description を渡さなければ、projects.description に保存してある説明を使う（やり直しでも同じ）
export type ResearchParams = { projectId: string; description?: string };

// 画面に出す段の名前（projects.step に入る）
export const RESEARCH_STEPS = ["サイトを読む", "競合の動画を見る", "提案を作る"] as const;
type ResearchStep = (typeof RESEARCH_STEPS)[number];

// 既定（5回・指数的に待つ）だと失敗が分かるまで5分ほどかかるので、少なめにする
const AI_STEP: WorkflowStepConfig = { retries: { limit: 2, delay: "5 seconds", backoff: "exponential" }, timeout: "5 minutes" };
// 案づくりと事実確認は、それぞれ最長 PROPOSE_STEP_TIMEOUT_MS（5.5分）・やり直し1回。各段の最悪は 5.5分×2回＋待ち5秒 ≒ 11分、2段で ≒ 22分。
// 5.5分の根拠（呼び出しごとの上限との関係）は propose.ts の PROPOSE_STEP_TIMEOUT_MS の注を見る
const PROPOSE_STEP: WorkflowStepConfig = { retries: { limit: 1, delay: "5 seconds", backoff: "constant" }, timeout: PROPOSE_STEP_TIMEOUT_MS };
const RUBRIC_STEP: WorkflowStepConfig = { retries: { limit: 1, delay: "5 seconds", backoff: "constant" }, timeout: "10 minutes" };
const DB_STEP: WorkflowStepConfig = { retries: { limit: 3, delay: "2 seconds", backoff: "constant" }, timeout: "1 minute" };

type Secrets = { GEMINI_API_KEY?: string; YOUTUBE_API_KEY?: string };

export class ResearchWorkflow extends WorkflowEntrypoint<Env, ResearchParams> {
  async run(event: WorkflowEvent<ResearchParams>, step: WorkflowStep) {
    const { projectId, description } = event.payload;
    const db = createDb(this.env.DB);
    const secrets = this.env as unknown as Secrets;
    let current: ResearchStep = "サイトを読む";

    try {
      const pages = await step.do("read site", DB_STEP, async (): Promise<Page[]> => {
        await db.setProjectStep(projectId, "サイトを読む");
        const project = await db.getProject(projectId);
        if (!project) throw new Error(`project ${projectId} not found`);
        return projectPages({ url: project.url, description: description ?? project.description });
      });

      if (isTooThin(pages)) {
        await step.do("ask for description", DB_STEP, () => db.markNeedsDescription(projectId));
        return { status: "needs_description" };
      }

      if (!secrets.GEMINI_API_KEY) throw new MissingKey();
      const gemini = createGemini(secrets.GEMINI_API_KEY);

      const profile = await step.do("profile site", AI_STEP, async (): Promise<SiteProfile> => {
        const profile = await profileSite(gemini, pages);
        await db.saveSiteProfile(projectId, profile);
        return profile;
      });

      current = "競合の動画を見る";
      const rubric = await step.do("get rubric", RUBRIC_STEP, async (): Promise<Rubric> => {
        await db.setProjectStep(projectId, current);
        // YouTube のキーが無いあいだは競合を探さない。保存済みの基準があればそれ、無ければ手書きの基準
        if (!secrets.YOUTUBE_API_KEY) return (await db.getRubric(profile.industry)) ?? SEED_RUBRIC;
        return getRubric({ gemini, youtube: createYouTube(secrets.YOUTUBE_API_KEY), db }, profile);
      });

      current = "提案を作る";
      const drafts = await step.do("draft proposals", PROPOSE_STEP, async () => {
        await db.setProjectStep(projectId, current);
        const rules = await db.listPlaybookRules("script");
        return draftProposals(gemini, { profile, pages, rubric, rules });
      });
      const proposals = await step.do("check facts", PROPOSE_STEP, () => checkFacts(gemini, { drafts, pages, rubric }));

      await step.do("save proposals", DB_STEP, () =>
        db.replaceProposals(projectId, proposals.map(p => ({ ...p, id: crypto.randomUUID().replaceAll("-", "") }))),
      );
      return { status: "proposed" };
    } catch (e) {
      console.error(`research ${projectId} failed at ${current}:`, e);
      const message = e instanceof MissingKey
        ? "AIの設定（APIキー）がまだ済んでいないため、調べられませんでした。"
        : `「${current}」の途中で止まりました。`;
      await step.do("record failure", DB_STEP, () => db.markFailed(projectId, message));
      throw e;
    }
  }
}

class MissingKey extends Error {
  constructor() {
    super("GEMINI_API_KEY is not set");
  }
}

// 調査の流れを始める。始められなければ、画面がずっと待ち続けないよう失敗として記録する。
export async function startResearch(
  workflow: Workflow<ResearchParams>,
  db: Db,
  params: ResearchParams,
  instanceId: string,
): Promise<void> {
  try {
    await workflow.create({ id: instanceId, params });
  } catch (e) {
    console.error(`research ${params.projectId} could not start:`, e);
    await db.markFailed(params.projectId, "調査を始められませんでした。");
  }
}
