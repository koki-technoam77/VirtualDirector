// D1 へのアクセスはここに集める。後続のタスクが必要になったときにメソッドを足す。
export interface Db {
  readonly d1: D1Database;
}

export function createDb(d1: D1Database): Db {
  return { d1 };
}
