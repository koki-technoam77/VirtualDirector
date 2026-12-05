/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

// Node 組み込みの SQLite で D1 の一部（prepare / bind / first / all / run / batch）をまねる。
// migrations/ の SQL をそのまま流すので、テストは本物と同じ表と制約で動く。
const MIGRATIONS = join(import.meta.dirname, "..", "migrations");

class FakeStatement {
  constructor(private db: DatabaseSync, private sql: string, private params: SQLInputValue[] = []) {}

  bind(...params: SQLInputValue[]) {
    return new FakeStatement(this.db, this.sql, params);
  }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    return (column ? (row as Record<string, unknown>)[column] : { ...row }) as T;
  }

  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.params).map(r => ({ ...r }) as T), success: true, meta: {} };
  }

  async run() {
    const r = this.db.prepare(this.sql).run(...this.params);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }

  // batch の中で使う。行を返す文は all、それ以外は run
  async execute() {
    return /^\s*(SELECT|WITH)\b/i.test(this.sql) ? this.all() : this.run();
  }
}

export function fakeD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).filter(f => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  }
  const d1 = {
    prepare: (sql: string) => new FakeStatement(db, sql),
    // D1 の batch と同じく、全部通るか全部取り消すか
    async batch(statements: FakeStatement[]) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) out.push(await s.execute());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return d1 as unknown as D1Database;
}
