import type { BenchmarkVideo, Rubric } from "./types";

// D1 へのアクセスはここに集める。後続のタスクが必要になったときにメソッドを足す。
export interface TakeRow {
  id: string;
  project_id: string;
  number: number;
  source_key: string | null;
  status: "uploaded" | "processing" | "done" | "failed";
}

export interface Db {
  readonly d1: D1Database;
  projectExists(projectId: string): Promise<boolean>;
  // Creates a project in the 'proposed' state so the upload page can be opened right away.
  createProject(args: { id: string; url: string }): Promise<void>;
  getTake(takeId: string): Promise<TakeRow | null>;
  // 元動画を登録する。number はプロジェクト内の連番。
  insertTake(args: { id: string; projectId: string; sourceKey: string }): Promise<void>;
  getRubric(industry: string): Promise<Rubric | null>;
  saveRubric(rubric: Rubric): Promise<void>;
  saveBenchmarks(industry: string, videos: BenchmarkVideo[]): Promise<void>;
}

export function createDb(d1: D1Database): Db {
  return {
    d1,
    async projectExists(projectId) {
      const row = await d1.prepare("SELECT 1 AS x FROM projects WHERE id = ?").bind(projectId).first();
      return row !== null;
    },
    async createProject({ id, url }) {
      await d1.prepare("INSERT INTO projects (id, url, status) VALUES (?, ?, 'proposed')").bind(id, url).run();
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
  };
}
