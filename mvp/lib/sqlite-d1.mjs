import {DatabaseSync} from 'node:sqlite';

/** D1-shaped adapter whose batch runs synchronously in one SQLite transaction. */
export function createSqliteD1(filename = ':memory:') {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const statements = new WeakMap();
  const execute = (sql, values) => {
    const result = sqlite.prepare(sql).run(...values);
    return {success: true, meta: {changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid)}};
  };
  function prepare(sql, values = []) {
    const statement = {
      bind: (...bound) => prepare(sql, bound),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({results: sqlite.prepare(sql).all(...values)}),
      run: async () => execute(sql, values),
    };
    statements.set(statement, {sql, values});
    return statement;
  }
  return {prepare, exec: sql => sqlite.exec(sql), close: () => sqlite.close(),
    batch: async items => {
      const planned = items.map(item => {const stored = statements.get(item); if (!stored) throw new Error('Batch statement belongs to another database.'); return stored;});
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = planned.map(({sql, values}) => execute(sql, values));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {sqlite.exec('ROLLBACK'); throw error;}
    },
  };
}
