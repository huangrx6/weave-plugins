// The index only selects candidates. Excerpts, offsets and counts always come
// from a fresh, validated read of the original note, never a stored text copy.
import { closeSync, openSync, constants } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const separator = '\x01';
const fold = text => text.replaceAll('\0', separator).toLowerCase().toUpperCase();

function terms(text) {
  const folded = fold(text);
  // In addition to ordinary trigrams index |字| and 字|词 for short searches.
  return folded + separator + folded.replace(/./gsu, '$&' + separator);
}

function expression(query) {
  const chars = Array.from(fold(query));
  const tokens = new Set();
  if (chars.length === 1) tokens.add(separator + chars[0] + separator);
  else if (chars.length === 2) tokens.add(chars.join(separator));
  else {
    // Limit expression depth for long literals. Full matching is done by the caller.
    for (let i = 0; i <= chars.length - 3; i += Math.ceil(chars.length / 24)) {
      tokens.add(chars.slice(i, i + 3).join(''));
    }
  }
  return [...tokens].map(token => '"' + token.replaceAll('"', '""') + '"').join(' AND ');
}

function database(filename) {
  const fd = openSync(filename, constants.O_CREAT | constants.O_RDWR | (constants.O_NOFOLLOW ?? 0), 0o600);
  closeSync(fd);
  const db = new DatabaseSync(filename);
  try {
    db.exec(`
      PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS documents(id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, stamp TEXT);
      CREATE VIRTUAL TABLE IF NOT EXISTS grams USING fts5(
        terms, tokenize='trigram case_sensitive 1', detail=none, content='', contentless_delete=1
      );
    `);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function openSearchIndex(filename, inspect) {
  const db = database(filename);
  const rows = db.prepare('SELECT id, path, stamp FROM documents');
  const existing = db.prepare('SELECT id, stamp FROM documents WHERE path=?');
  const removeTerms = db.prepare('DELETE FROM grams WHERE rowid=?');
  const remove = db.prepare('DELETE FROM documents WHERE id=?');
  const save = db.prepare(`INSERT INTO documents(path, stamp) VALUES(?, ?)
    ON CONFLICT(path) DO UPDATE SET stamp=excluded.stamp RETURNING id`);
  const insert = db.prepare('INSERT INTO grams(rowid, terms) VALUES(?, ?)');
  const matches = db.prepare(`SELECT path FROM documents WHERE id IN
    (SELECT rowid FROM grams WHERE grams MATCH ?) UNION ALL SELECT path FROM documents WHERE stamp IS NULL`);
  let pending = Promise.resolve();
  let closed = false;
  let dirty = new Set();
  let full = true;
  let lastSync = 0;
  let listing;

  // File reads happen outside transactions. A cancelled pass can resume using
  // previous complete batches without ever serving an unfinished index.
  function commit(changes) {
    if (!changes.length) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const change of changes) {
        const previous = existing.get(change.path);
        if (previous?.stamp != null) removeTerms.run(previous.id);
        if (change.deleted) {
          if (previous) remove.run(previous.id);
        } else {
          const { id } = save.get(change.path, change.stamp);
          if (change.stamp !== null) insert.run(id, terms(change.text));
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function invalidate(relative) {
    if (relative) dirty.add(relative);
    else full = true;
  }

  async function refresh(loadTree, watching, signal) {
    signal?.throwIfAborted();
    if (closed) throw new Error('Index closed');
    const reconcile = full || !watching || Date.now() - lastSync > 60_000;
    if (!reconcile && !dirty.size) return;
    const changed = dirty;
    dirty = new Set();
    full = false;
    try {
      const next = await loadTree();
      const files = new Map(next.entries.filter(entry => entry.kind === 'markdown' || entry.kind === 'html')
        .map(entry => [entry.path, entry]));
      const known = new Map(rows.all().map(row => [row.path, row]));
      const deleted = [];
      for (const path of known.keys()) if (!files.has(path)) deleted.push({ path, deleted: true });
      const work = [...files.keys()].filter(path => reconcile || changed.has(path) || !known.has(path));
      for (let i = 0; i < work.length; i += 16) {
        signal?.throwIfAborted();
        const updates = await Promise.all(work.slice(i, i + 16).map(async path => {
          const previous = known.get(path);
          const file = await inspect(path, changed.has(path) ? undefined : previous?.stamp);
          if (!file || (file.stamp === null && previous?.stamp === null)) return null;
          return { path, ...file };
        }));
        signal?.throwIfAborted();
        if (closed) throw new Error('Index closed');
        commit(updates.filter(Boolean));
      }
      if (closed) throw new Error('Index closed');
      commit(deleted);
      listing = next;
      if (reconcile) lastSync = Date.now();
    } catch (error) {
      full = true;
      throw error;
    }
  }

  function find(query, loadTree, watching, signal) {
    const result = pending.then(async () => {
      await refresh(loadTree, watching, signal);
      signal?.throwIfAborted();
      // Changes arriving during a cold build must be applied before its first result.
      if (dirty.size || full) await refresh(loadTree, watching, signal);
      if (closed) throw new Error('Index closed');
      return { listing, paths: new Set(matches.all(expression(query)).map(row => row.path)) };
    });
    pending = result.catch(() => {});
    return result;
  }

  return { find, invalidate, close() { if (!closed) db.close(); closed = true; } };
}
