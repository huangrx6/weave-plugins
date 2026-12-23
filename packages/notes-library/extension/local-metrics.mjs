// Shared source. The registry build copies this file into each standalone extension.
import { closeSync, constants, lstatSync, openSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

function openCounters(directory, create = false) {
  const file = join(directory, 'local-metrics.sqlite');
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat && !create) return null;
  if (stat && !stat.isFile()) throw new Error('本地统计需要普通文件');
  if (!stat) closeSync(openSync(file, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR, 0o600));
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(file);
  try {
    if (create) db.exec(`
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, total INTEGER NOT NULL);
      INSERT OR IGNORE INTO settings VALUES (1,0);
    `);
    return db;
  } catch (err) { db.close(); throw err; }
}

// Local management command only. Deliberately not exposed as an AI tool.
export function manageCounters(directory, action) {
  if (!['enable', 'disable', 'status', 'clear'].includes(action)) throw new Error('统计操作无效');
  const db = openCounters(directory, action === 'enable');
  if (!db) return { enabled: false, counts: {} };
  try {
    if (action === 'enable' || action === 'disable') {
      db.prepare('UPDATE settings SET enabled=? WHERE id=1').run(Number(action === 'enable'));
    }
    if (action === 'clear') db.exec('DELETE FROM counters');
    const enabled = Boolean(db.prepare('SELECT enabled FROM settings WHERE id=1').get().enabled);
    const counts = Object.fromEntries(db.prepare('SELECT name,total FROM counters ORDER BY name').all()
      .map(row => [row.name, row.total]));
    return { enabled, counts };
  } finally { db.close(); }
}

export function withLocalMetrics(directory, extension) {
  let db, increment;
  try {
    db = openCounters(directory);
    if (!db) return extension;
    if (!db.prepare('SELECT enabled FROM settings WHERE id=1').get().enabled) {
      db.close();
      return extension;
    }
    increment = db.prepare(`INSERT INTO counters(name,total)
      SELECT ?,? FROM settings WHERE id=1 AND enabled=1
      ON CONFLICT(name) DO UPDATE SET total=counters.total + excluded.total`);
  } catch {
    db?.close();
    return extension;
  }

  function count(key, n = 1) {
    if (Number.isSafeInteger(n) && n > 0) {
      try { increment.run(key, n); } catch { /* Metrics must never fail an operation. */ }
    }
  }

  // Only declared tool names and fixed keys reach the database. No arguments,
  // results, exception text, document IDs, timestamps or conversation IDs.
  for (const tool of extension.durableExtension.tools) {
    const execute = tool.execute;
    const key = 'tool.' + tool.name;
    tool.execute = async function (...args) {
      let response;
      try {
        response = await execute.apply(this, args);
      } catch (error) {
        count(key + '.error');
        throw error;
      }
      count(key + '.ok');
      if (tool.name === 'task_board_create' || tool.name === 'notes_library_write') {
        try {
          const result = JSON.parse(response.output[0].text);
          if (tool.name === 'task_board_create' && result.proposedCount) count('draft.proposed', result.proposedCount);
          if (tool.name === 'notes_library_write' && !result.unchanged) count('write.saved');
        } catch { /* No diagnostic data for an unknown result shape. */ }
      }
      return response;
    };
  }

  for (const source of Object.values(extension.dataSources)) {
    if (!source.invoke) continue;
    const invoke = source.invoke;
    source.invoke = function (context, method, params) {
      function success(value) {
        if (method === 'resolveDraft') count(params?.action === 'accept' ? 'draft.accepted' : 'draft.dismissed');
        if (method === 'undoWrite') count('write.undone');
        return value;
      }
      function failure(err) { count('panel.error'); throw err; }
      try {
        const value = invoke.call(this, context, method, params);
        return value?.then ? value.then(success, failure) : success(value);
      } catch (err) { return failure(err); }
    };
  }

  const cleanup = extension.cleanup;
  let closed = false;
  extension.cleanup = function () {
    if (closed) return;
    closed = true;
    try { return cleanup?.call(this); }
    finally { db.close(); }
  };
  return extension;
}
