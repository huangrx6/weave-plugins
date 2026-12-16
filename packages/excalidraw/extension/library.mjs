import { createHmac, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import path from 'node:path';

// Old multi-board files stay in place. References are stable across renames and restarts.
export function openLibrary(directory, boards, readJson, write) {
  const sessions = path.join(directory, 'sessions');
  const file = path.join(directory, 'library.json');
  const prefs = readJson(file, 8 * 1024 * 1024) || { secret: randomUUID(), items: {} };
  if (!existsSync(file)) write(file, JSON.stringify(prefs));
  const refs = new Map();
  const indexes = new Map();
  prefs.generations ??= {};
  const refFor = (id, boardId) => {
    const key = id + ':' + boardId;
    const ref = createHmac('sha256', prefs.secret)
      .update(key + (prefs.generations[key] || ''))
      .digest('hex')
      .slice(0, 32);
    refs.set(ref, { id, boardId });
    return ref;
  };
  function update(ref, patch) {
    prefs.items[ref] = { ...prefs.items[ref], ...patch };
    write(file, JSON.stringify(prefs));
  }
  function list() {
    const owners = new Set();
    for (const dir of [directory, sessions]) {
      for (const name of readdirSync(dir)) {
        const match = /^([1-9]\d*|local_[a-f0-9-]{36})\.(?:boards|excalidraw)\.json$/.exec(name);
        if (match) owners.add(match[1]);
      }
    }
    const items = [];
    let skipped = 0;
    for (const id of owners) {
      try {
        const index = indexes.get(id) || boards.readIndex(id);
        indexes.set(id, index);
        for (const entry of index.boards) {
          const ref = refFor(id, entry.id);
          if (prefs.items[ref]?.hidden) continue;
          if (!entry.title && !entry.updatedAt && !boards.readBoardState(id, entry.id).scene.elements.length)
            continue;
          items.push({
            ref,
            reference: reference(ref),
            title: entry.title || '未命名画板',
            ai: !!prefs.items[ref]?.ai,
            updatedAt: entry.updatedAt,
            opened: prefs.items[ref]?.opened || 0,
          });
        }
      } catch {
        skipped++;
      }
    }
    return { items, skipped };
  }
  function resolve(ref) {
    if (typeof ref !== 'string' || !/^[a-f0-9]{32}$/.test(ref)) throw new Error('画板引用无效');
    if (!refs.has(ref)) list();
    const target = refs.get(ref);
    if (!target || prefs.items[ref]?.hidden) throw new Error('找不到这块画板');
    return target;
  }
  const historyPath = (ref) => path.join(directory, 'versions', ref);
  function versions(ref) {
    const dir = historyPath(ref);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => /^\d+-\d+\.json$/.test(name))
      .sort()
      .reverse();
  }
  function snapshot(id, boardId, before) {
    if (!before.scene.elements.length && !before.revision) return;
    const ref = refFor(id, boardId);
    const dir = historyPath(ref);
    write(
      path.join(dir, Date.now() + '-' + before.revision + '.json'),
      JSON.stringify({ title: before.title, scene: before.scene }),
    );
    for (const name of versions(ref).slice(8)) rmSync(path.join(dir, name), { force: true });
  }
  function reference(ref) {
    return 'boardRef="' + ref + '"';
  }
  function project(id, view) {
    const ref = refFor(id, view.boardId);
    return {
      ...view,
      reference: reference(ref),
      boardId: ref,
      appearance: prefs.items[ref]?.appearance,
      versions: versions(ref),
    };
  }

  function defaultTitle() {
    const names = new Set(list().items.map((item) => item.title));
    let title = '未命名画板';
    for (let n = 2; names.has(title); n++) title = '未命名画板 ' + n;
    return title;
  }

  function invoke(method, params) {
    if (method === 'list') {
      const { items, skipped } = list();
      const query = String(params.query || '')
        .trim()
        .toLowerCase();
      const lookup = /^(?:boardref\s*=\s*"([a-f0-9]{32})"|([a-f0-9]{32}))$/.exec(query);
      const matches = items.filter(
        (item) =>
          (!params.aiOnly || item.ai) &&
          (lookup ? item.ref === (lookup[1] || lookup[2]) : item.title.toLowerCase().includes(query)),
      );
      const rank = (item) => (params.recent ? item.opened || item.updatedAt : item.updatedAt);
      matches.sort((a, b) => rank(b) - rank(a) || a.ref.localeCompare(b.ref));
      const offset = Math.max(0, Number(params.offset) || 0);
      return { items: matches.slice(offset, offset + 24), total: matches.length, skipped };
    }
    if (method === 'createBoard') {
      const id = 'local_' + randomUUID();
      const initial = boards.renameBoard(id, 'default', params.title || defaultTitle());
      update(refFor(id, 'default'), { opened: Date.now() });
      return project(id, initial);
    }
    const ref = params.boardId;
    const { id, boardId } = resolve(ref);
    if (method === 'reference') return reference(ref);
    if (method === 'preview') {
      const { scene } = boards.readBoardState(id, boardId);
      return scene.elements
        .filter((e) => !e.isDeleted)
        .slice(0, 120)
        .map((e) => ({
          x: e.x,
          y: e.y,
          w: e.width,
          h: e.height,
          type: e.type,
          stroke: e.strokeColor,
          fill: e.backgroundColor,
          text: e.text?.slice(0, 42),
          points: e.points?.slice(0, 80),
        }));
    }
    if (method === 'appearance') {
      if (!['app', 'light', 'dark'].includes(params.theme) || typeof params.grid !== 'boolean')
        throw new Error('画板外观无效');
      update(ref, { appearance: { theme: params.theme, grid: params.grid } });
      return true;
    }
    const before = boards.read(id, boardId);
    if (method === 'selectBoard') {
      update(ref, { opened: Date.now() });
      return project(id, before);
    }
    if (before.drawing) throw new Error('请等待绘制完成');
    if (method === 'renameBoard') {
      return project(id, boards.renameBoard(id, boardId, params.title));
    }
    if (method === 'deleteBoard') {
      boards.deleteBoard(id, boardId);
      const dir = path.join(sessions, id);
      if (existsSync(dir) && !readdirSync(dir).length) rmdirSync(dir);
      prefs.generations[id + ':' + boardId] = ':' + randomUUID();
      delete prefs.items[ref];
      write(file, JSON.stringify(prefs));
      for (const name of versions(ref)) rmSync(path.join(historyPath(ref), name), { force: true });
      refs.delete(ref);
      return { home: true };
    }
    if (!['save', 'restore'].includes(method)) throw new Error('不支持的画板操作');
    if (params.revision !== before.revision) throw new Error('画板已被更新，请先导出未保存的内容再重新打开');
    let scene = params.scene;
    let title = before.title;
    if (method === 'save' && params.importing) snapshot(id, boardId, before);
    if (method === 'restore') {
      if (!versions(ref).includes(params.version)) throw new Error('该版本已不可用');
      const old = readJson(path.join(historyPath(ref), params.version));
      snapshot(id, boardId, before);
      scene = old.scene;
      title = old.title;
    }
    const saved = boards.save(id, boardId, {
      title,
      scene: boards.normalize(scene),
      revision: before.revision + 1,
    });
    return project(id, saved);
  }
  return {
    defaultTitle,
    invoke,
    resolve,
    project,
    snapshot,
    refFor,
    update,
    invalidate: (id) => indexes.delete(id),
  };
}
