import { SEED_RUBRIC } from "./rubric-seed";
import type { BenchmarkVideo, PlaybookRule, Proposal, Rubric, SiteProfile } from "./types";

// D1 へのアクセスはここに集める。後続のタスクが必要になったときにメソッドを足す。
export interface TakeRow {
  id: string;
  project_id: string;
  number: number;
  source_key: string | null;
  status: "uploaded" | "processing" | "done" | "failed";
}

export type ProjectStatus = "researching" | "needs_description" | "proposed" | "failed";
export interface ProjectRow {
  id: string;
  url: string;
  status: ProjectStatus;
  step: string | null;
  error: string | null;
  industry: string | null;
  site_profile_json: string | null;
  description: string | null; // 貼り付けてもらった説明。画面には返さない
}
export type ProposalWithChoice = Proposal & { chosen: boolean };

// プロジェクトの画面が読むもの。後のタスクがテイク・クリップ・版をここに足す。
export interface ProjectState {
  project: { id: string; url: string; status: ProjectStatus; step: string | null; error: string | null };
  proposals: ProposalWithChoice[];
  // 調査が終わるまでは null。保存済みの基準が無い業種は手書きの基準
  rubric: (Rubric & { benchmarks: BenchmarkVideo[] }) | null;
}

export interface Db {
  readonly d1: D1Database;
  projectExists(projectId: string): Promise<boolean>;
  getTake(takeId: string): Promise<TakeRow | null>;
  // 元動画を登録する。number はプロジェクト内の連番。
  insertTake(args: { id: string; projectId: string; sourceKey: string }): Promise<void>;
  getRubric(industry: string): Promise<Rubric | null>;
  saveRubric(rubric: Rubric): Promise<void>;
  saveBenchmarks(industry: string, videos: BenchmarkVideo[]): Promise<void>;
  listBenchmarks(industry: string): Promise<BenchmarkVideo[]>;
  listPlaybookRules(target: PlaybookRule["target"]): Promise<PlaybookRule[]>;

  createProject(args: { id: string; url: string }): Promise<void>;
  getProject(projectId: string): Promise<ProjectRow | null>;
  setProjectStep(projectId: string, step: string): Promise<void>;
  saveSiteProfile(projectId: string, profile: SiteProfile): Promise<void>;
  markNeedsDescription(projectId: string): Promise<void>;
  markFailed(projectId: string, error: string): Promise<void>;
  // from の状態のときだけ researching に戻す。戻したら true（二重に始めないため）
  restartResearch(projectId: string, from: ProjectStatus): Promise<boolean>;
  // 説明を待っているときだけ、説明を保存して researching に戻す。戻したら true
  submitDescription(projectId: string, description: string): Promise<boolean>;
  // 提案を入れ替え、プロジェクトを proposed にする
  replaceProposals(projectId: string, proposals: Proposal[]): Promise<void>;
  listProposals(projectId: string): Promise<ProposalWithChoice[]>;
  // 選んだ提案だけ chosen を立てる。提案が無ければ null、あればそのプロジェクトのID
  chooseProposal(proposalId: string): Promise<string | null>;
  getProjectState(projectId: string): Promise<ProjectState | null>;
}

export function createDb(d1: D1Database): Db {
  const db: Db = {
    d1,
    async projectExists(projectId) {
      const row = await d1.prepare("SELECT 1 AS x FROM projects WHERE id = ?").bind(projectId).first();
      return row !== null;
    },
    async getTake(takeId) {
      return d1.prepare("SELECT id, project_id, number, source_key, status FROM takes WHERE id = ?").bind(takeId).first<TakeRow>();
    },
    async insertTake({ id, projectId, sourceKey }) {
      await d1
        .prepare(
          "INSERT INTO takes (id, project_id, number, source_key, status) VALUES (?, ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM takes WHERE project_id = ?), ?, 'uploaded')",
        )
        .bind(id, projectId, projectId, sourceKey)
        .run();
    },
    async getRubric(industry) {
      const row = await d1.prepare("SELECT json FROM rubrics WHERE industry = ?").bind(industry).first<{ json: string }>();
      return row ? (JSON.parse(row.json) as Rubric) : null;
    },
    async saveRubric(rubric) {
      await d1.prepare("INSERT OR REPLACE INTO rubrics (industry, json) VALUES (?, ?)").bind(rubric.industry, JSON.stringify(rubric)).run();
    },
    async saveBenchmarks(industry, videos) {
      if (videos.length === 0) return;
      await d1.batch(
        videos.map(v =>
          d1.prepare("INSERT OR REPLACE INTO benchmark_videos (video_id, industry, json) VALUES (?, ?, ?)").bind(v.videoId, industry, JSON.stringify(v)),
        ),
      );
    },
    async listBenchmarks(industry) {
      const { results } = await d1.prepare("SELECT json FROM benchmark_videos WHERE industry = ?").bind(industry).all<{ json: string }>();
      return results.map(r => JSON.parse(r.json) as BenchmarkVideo);
    },
    async listPlaybookRules(target) {
      const { results } = await d1
        .prepare("SELECT id, target, text, evidence_json FROM playbook_rules WHERE target = ? ORDER BY created_at")
        .bind(target)
        .all<{ id: string; target: PlaybookRule["target"]; text: string; evidence_json: string }>();
      return results.map(r => ({ id: r.id, target: r.target, text: r.text, evidence: JSON.parse(r.evidence_json) }));
    },

    async createProject({ id, url }) {
      await d1.prepare("INSERT INTO projects (id, url, status) VALUES (?, ?, 'researching')").bind(id, url).run();
    },
    async getProject(projectId) {
      return d1
        .prepare("SELECT id, url, status, step, error, industry, site_profile_json, description FROM projects WHERE id = ?")
        .bind(projectId)
        .first<ProjectRow>();
    },
    async setProjectStep(projectId, step) {
      await d1.prepare("UPDATE projects SET step = ? WHERE id = ?").bind(step, projectId).run();
    },
    async saveSiteProfile(projectId, profile) {
      await d1
        .prepare("UPDATE projects SET industry = ?, site_profile_json = ? WHERE id = ?")
        .bind(profile.industry, JSON.stringify(profile), projectId)
        .run();
    },
    async markNeedsDescription(projectId) {
      await d1.prepare("UPDATE projects SET status = 'needs_description', step = NULL, error = NULL WHERE id = ?").bind(projectId).run();
    },
    async markFailed(projectId, error) {
      await d1.prepare("UPDATE projects SET status = 'failed', error = ? WHERE id = ?").bind(error, projectId).run();
    },
    async restartResearch(projectId, from) {
      const r = await d1
        .prepare("UPDATE projects SET status = 'researching', step = NULL, error = NULL WHERE id = ? AND status = ?")
        .bind(projectId, from)
        .run();
      return r.meta.changes > 0;
    },
    async submitDescription(projectId, description) {
      const r = await d1
        .prepare("UPDATE projects SET status = 'researching', step = NULL, error = NULL, description = ? WHERE id = ? AND status = 'needs_description'")
        .bind(description, projectId)
        .run();
      return r.meta.changes > 0;
    },
    async replaceProposals(projectId, proposals) {
      await d1.batch([
        d1.prepare("DELETE FROM proposals WHERE project_id = ?").bind(projectId),
        ...proposals.map(p => d1.prepare("INSERT INTO proposals (id, project_id, json) VALUES (?, ?, ?)").bind(p.id, projectId, JSON.stringify(p))),
        d1.prepare("UPDATE projects SET status = 'proposed', step = NULL, error = NULL WHERE id = ?").bind(projectId),
      ]);
    },
    async listProposals(projectId) {
      const { results } = await d1
        .prepare("SELECT json, chosen FROM proposals WHERE project_id = ? ORDER BY rowid")
        .bind(projectId)
        .all<{ json: string; chosen: number }>();
      return results.map(r => ({ ...(JSON.parse(r.json) as Proposal), chosen: r.chosen === 1 }));
    },
    async chooseProposal(proposalId) {
      const row = await d1.prepare("SELECT project_id FROM proposals WHERE id = ?").bind(proposalId).first<{ project_id: string }>();
      if (!row) return null;
      await d1.batch([
        d1.prepare("UPDATE proposals SET chosen = 0 WHERE project_id = ?").bind(row.project_id),
        d1.prepare("UPDATE proposals SET chosen = 1 WHERE id = ?").bind(proposalId),
      ]);
      return row.project_id;
    },
    async getProjectState(projectId) {
      const p = await db.getProject(projectId);
      if (!p) return null;
      const proposals = await db.listProposals(projectId);
      let rubric: ProjectState["rubric"] = null;
      if (p.status === "proposed" && p.industry) {
        // 調査の流れと同じ決め方：保存済みの基準があればそれ、無ければ手書きの基準
        const saved = await db.getRubric(p.industry);
        rubric = saved
          ? { ...saved, benchmarks: await db.listBenchmarks(p.industry) }
          : { ...SEED_RUBRIC, benchmarks: [] };
      }
      return { project: { id: p.id, url: p.url, status: p.status, step: p.step, error: p.error }, proposals, rubric };
    },
  };
  return db;
}
