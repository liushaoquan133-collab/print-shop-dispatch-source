// d1-mock.js —— 用 node:sqlite 模拟 D1（本地测试用）
'use strict';
import { DatabaseSync } from 'node:sqlite';



function createMockDb(migrationSql) {
  const db = new DatabaseSync(':memory:');
  db.exec(migrationSql);
  return {
    _sqlite: db,
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        bind(...params) {
          return {
            all: async () => ({ results: stmt.all(...params) }),
            first: async () => stmt.get(...params) || null,
            run: async () => {
              const info = stmt.run(...params);
              return { meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
            },
          };
        },
      };
    },
    async batch(stmts) {
      const out = [];
      db.exec('BEGIN');
      try {
        for (const s of stmts) {
          // 支持 [prepared, ...params] 形式
          const info = s[0]._run ? null : null;
          out.push(null);
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return out;
    },
  };
}

export { createMockDb };