import { randomUUID } from 'node:crypto';
import { closeSync, constants, openSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Strip unchanged leading and trailing lines, keeping complete changed lines.
// A contiguous region also works for arbitrary HTML and repeated paragraphs.
export function changedRegion(before, after) {
  let first = 0;
  while (first < before.length && before[first] === after[first]) first++;
  const start = first ? before.lastIndexOf('\n', first - 1) + 1 : 0;
  let common = 0;
  while (common < Math.min(before.length, after.length) - first &&
    before[before.length - common - 1] === after[after.length - common - 1]) common++;
  const newline = before.indexOf('\n', before.length - common);
  const suffix = newline === -1 ? 0 : before.length - newline - 1;
  return {
    line: 1 + (before.slice(0, start).match(/\n/g)?.length ?? 0),
    removed: before.slice(start, before.length - suffix),
    added: after.slice(start, after.length - suffix),
  };
}

// Use native plain text. No note content is interpreted as HTML or a URL.
export async function reviewWrite(show, { path, before, after }) {
  const { line, removed, added } = changedRegion(before ?? '', after);
  const width = 480;
  const pages = Math.max(1, Math.ceil(Math.max(removed.length, added.length) / width));
  const excerpt = (text, page) => text.slice(page * width, (page + 1) * width).replaceAll('\0', '␀');
  let page = 0;
  while (true) {
    const buttons = ['写入', '取消'];
    if (page + 1 < pages) buttons.push('下一页');
    if (page > 0) buttons.push('上一页');
    const result = await show({
      type: 'question', title: '知识库 · AI 写入',
      message: `${before === null ? '新建' : '修改'}「${path}」`,
      detail: [
        `从第 ${line} 行开始 · 原文 ${removed.length} 字符 → 新文 ${added.length} 字符` +
          (pages > 1 ? ` · 第 ${page + 1}/${pages} 页` : ''),
        removed && page * width < removed.length ? '− 原文\n' + excerpt(removed, page) : '',
        added && page * width < added.length ? '+ 新文\n' + excerpt(added, page) : '',
      ].filter(Boolean).join('\n\n'),
      buttons, defaultId: 1, cancelId: 1, noLink: true,
    });
    if (buttons[result.response] === '下一页') page++;
    else if (buttons[result.response] === '上一页') page--;
    else return result.response === 0;
  }
}

export function openWriteHistory(dataDirectory) {
  const filename = join(dataDirectory, 'ai-writes.sqlite');
  const fd = openSync(filename, constants.O_CREAT | constants.O_RDWR | (constants.O_NOFOLLOW ?? 0), 0o600);
  closeSync(fd);
  const db = new DatabaseSync(filename);
  try {
    db.exec(`
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS writes (
        id TEXT PRIMARY KEY, library TEXT NOT NULL, path TEXT NOT NULL, created INTEGER NOT NULL,
        previous BLOB, revision TEXT NOT NULL, status TEXT NOT NULL, undone INTEGER
      );
      CREATE INDEX IF NOT EXISTS library_writes ON writes(library, created DESC);
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    start(library, path, before, revision) {
      const id = randomUUID();
      db.prepare(`INSERT INTO writes(id, library, path, created, previous, revision, status)
        VALUES(?,?,?,?,?,?,'pending')`).run(id, library, path, Date.now(), before === null ? null : Buffer.from(before), revision);
      return id;
    },
    finish(id, library) {
      db.prepare("UPDATE writes SET status='saved' WHERE id=?").run(id);
      db.prepare(`DELETE FROM writes WHERE library=? AND id NOT IN
        (SELECT id FROM writes WHERE library=? ORDER BY created DESC, rowid DESC LIMIT 50)`).run(library, library);
    },
    cancel(id) { db.prepare("DELETE FROM writes WHERE id=? AND status='pending'").run(id); },
    list(library) {
      return db.prepare(`SELECT id, path, created, previous IS NULL AS isNew, status, undone FROM writes
        WHERE library=? ORDER BY created DESC, rowid DESC LIMIT 50`).all(library)
        .map(item => ({ ...item, isNew: Boolean(item.isNew) }));
    },
    get(id, library) {
      const item = db.prepare("SELECT * FROM writes WHERE id=? AND library=? AND status='saved'").get(id, library);
      if (item && item.previous !== null) item.previous = Buffer.from(item.previous).toString();
      return item;
    },
    markUndone(id) { db.prepare("UPDATE writes SET status='undone', undone=? WHERE id=?").run(Date.now(), id); },
    close() { db.close(); },
  };
}
