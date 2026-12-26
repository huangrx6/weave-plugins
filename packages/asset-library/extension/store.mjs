import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));
const hashes = new Map(catalog.map(({ id, sha256 }) => [sha256, id]));
const originals = catalog.map(({ sha256, ...asset }) => asset);
const mime = { JPG: 'image/jpeg', WEBP: 'image/webp', PNG: 'image/png', SVG: 'image/svg+xml' };
const maxBytes = 10 * 1024 * 1024;

function label(value, max = 40) {
  if (typeof value !== 'string') throw new Error('请填写名称。');
  const text = value.trim();
  if (!text || text.length > max || /[\u0000-\u001f\\/:*?"<>|]/u.test(text)) {
    throw new Error('请使用 1 至 ' + max + ' 个字符，避免路径符号。');
  }
  return text;
}

function fields(params) {
  return {
    name: label(params.name, 100), type: label(params.type),
    topic: label(params.topic), style: label(params.style),
  };
}

function decode(url, limit) {
  const match = typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!match) throw new Error('请选择 PNG、JPEG 或 WebP 图片。');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > limit) throw new Error('图片过大，请选择不超过 10 MB 的原图。');
  const format = bytes.length < 12 ? null :
    bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a ? 'PNG' :
    bytes.readUInt16BE(0) === 0xffd8 && bytes[2] === 255 ? 'JPG' :
    bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'WEBP' : null;
  if (mime[format] !== 'image/' + match[1]) throw new Error('文件格式与图片内容不一致。');
  return { bytes, format };
}

export function openLibrary(directory) {
  const file = join(directory, 'assets.sqlite');
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error('素材库数据文件无效。');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=3000');
  if (db.prepare('PRAGMA user_version').get().user_version > 1) {
    db.close();
    throw new Error('请更新素材库后重新打开。');
  }
  db.exec('CREATE TABLE IF NOT EXISTS imports (id TEXT PRIMARY KEY, metadata TEXT NOT NULL, original BLOB NOT NULL, thumb BLOB NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); PRAGMA user_version=1');
  const getSetting = key => JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? 'null');
  const setSetting = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, JSON.stringify(value));
  let assets, byId, revision;
  function refresh() {
    const imported = db.prepare('SELECT metadata FROM imports ORDER BY rowid DESC').all().map(row => JSON.parse(row.metadata));
    assets = [...originals, ...imported];
    byId = new Map(assets.map(item => [item.id, item]));
    revision = randomUUID();
  }
  refresh();

  function requireAsset(id) {
    const item = byId.get(id);
    if (!item) throw new Error('素材已不存在，请重新选择。');
    return item;
  }
  function bytes(item, thumb = false) {
    if (item.local) {
      const row = db.prepare(thumb ? 'SELECT thumb AS data FROM imports WHERE id=?' :
        'SELECT original AS data FROM imports WHERE id=?').get(item.id);
      if (!row) throw new Error('找不到导入的图片。');
      return Buffer.from(row.data);
    }
    return readFileSync(new URL('./ui/media/' + item.id + '.' + item.format.toLowerCase(), import.meta.url));
  }
  function state() {
    const ids = key => (getSetting(key) ?? []).filter(id => byId.has(id));
    return { favorites: ids('favorites'), recent: ids('recent'), prefs: getSetting('prefs') ?? {}, revision };
  }
  function importImage(params) {
    const { bytes, format } = decode(params.original, maxBytes);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const id = hashes.get(digest) ?? 'local-' + digest;
    if (byId.has(id)) return { id, duplicate: true };
    const thumb = decode(params.thumb, 1024 * 1024);
    const { w, h, alpha } = params;
    if (thumb.format !== 'WEBP' || ![w,h].every(n => Number.isSafeInteger(n) && n > 0 && n <= 16384)
      || w * h > 32_000_000 || typeof alpha !== 'boolean') throw new Error('图片尺寸或缩略图无效。');
    const file = label(params.file, 255);
    if (!file.toLowerCase().endsWith('.' + format.toLowerCase()) && !(format === 'JPG' && /\.jpeg$/i.test(file))) {
      throw new Error('文件扩展名与图片格式不一致。');
    }
    const item = { ...fields(params), id, file, format, w, h, alpha, size: bytes.length, source: '本地导入', local: true };
    if (params.variantOf) {
      const parent = requireAsset(params.variantOf);
      item.family = parent.family || parent.id;
    }
    db.prepare('INSERT INTO imports VALUES (?,?,?,?)').run(id, JSON.stringify(item), bytes, thumb.bytes);
    refresh();
    return { id, duplicate: false };
  }
  function change(method, params) {
    if (method === 'preferences') {
      const { view, zoom, sort, collapsed, paper } = params;
      if (!['gallery','grid','list'].includes(view) || ![1,2,3,4].includes(zoom)
        || !['default','name','area','size'].includes(sort) || typeof collapsed !== 'boolean'
        || !['tint','checker','white','black'].includes(paper)) throw new Error('显示偏好无效。');
      setSetting('prefs', { view, zoom, sort, collapsed, paper });
      return;
    }
    if (method === 'clearRecent') return void setSetting('recent', []);
    const item = requireAsset(params.id);
    if (method === 'visit' || method === 'favorite') {
      const key = method === 'visit' ? 'recent' : 'favorites';
      const ids = state()[key].filter(id => id !== item.id);
      if (method === 'visit' || params.active === true) ids.unshift(item.id);
      return void setSetting(key, method === 'visit' ? ids.slice(0, 80) : ids);
    }
    if (!item.local) throw new Error('内置素材只读。');
    if (method === 'edit') {
      db.prepare('UPDATE imports SET metadata=? WHERE id=?').run(JSON.stringify({ ...item, ...fields(params) }), item.id);
    } else if (method === 'remove') {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM imports WHERE id=?').run(item.id);
        for (const key of ['favorites','recent']) setSetting(key, state()[key].filter(id => id !== item.id));
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    } else throw new Error('不支持的素材操作。');
    refresh();
  }
  return {
    close: () => db.close(), state, requireAsset, bytes, importImage, change,
    catalog: () => assets,
    image(id, thumb) {
      const item = requireAsset(id);
      const format = item.local && thumb ? 'WEBP' : item.format;
      return 'data:' + mime[format] + ';base64,' + bytes(item, thumb).toString('base64');
    },
  };
}
