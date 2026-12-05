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
  getTake(takeId: string): Promise<TakeRow | null>;
  // 元動画を登録する。number はプロジェクト内の連番。
  insertTake(args: { id: string; projectId: string; sourceKey: string }): Promise<void>;
}

export function createDb(d1: D1Database): Db {
  return {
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
  };
}
