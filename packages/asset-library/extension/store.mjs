import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { vocabulary, approvedFields, review } from './intake.mjs';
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
  const schema = db.prepare('PRAGMA user_version').get().user_version;
  if (schema > 2) {
    db.close();
    throw new Error('请更新素材库后重新打开。');
  }
  if (schema < 2) db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS imports (id TEXT PRIMARY KEY, metadata TEXT NOT NULL, original BLOB NOT NULL, thumb BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending_images (
      ref TEXT PRIMARY KEY, asset TEXT NOT NULL UNIQUE, metadata TEXT NOT NULL, original BLOB NOT NULL,
      thumb BLOB NOT NULL, proposal TEXT, expires INTEGER NOT NULL
    );
    PRAGMA user_version=2;
    COMMIT;
  `);
  const getSetting = key => JSON.parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? 'null');
  const setSetting = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, JSON.stringify(value));
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  let observed = version();
  const load = () => [...originals,...db.prepare('SELECT metadata FROM imports ORDER BY rowid DESC').all().map(row => JSON.parse(row.metadata))];
  let assets = load();
  let byId = new Map(assets.map(item => [item.id, item]));
  let terms = vocabulary(assets);
  let revision = randomUUID();
  // A bounded journal lets other windows catch up after batch imports. Older
  // windows and newly activated extensions fall back to a paged snapshot.
  const journal = [];
  // The tool and a panel can be activated in separate host instances.
  function refreshExternal() {
    const value = version();
    if (observed === value) return false;
    assets = load();
    byId = new Map(assets.map(item => [item.id,item]));
    terms = vocabulary(assets);
    journal.length = 0;
    revision = randomUUID();
    observed = value;
    return true;
  }
  function record(id, item) {
    const previous = byId.get(id);
    if (previous) {
      const at = assets.indexOf(previous);
      if (item) assets[at] = item;
      else assets.splice(at,1);
    } else assets.splice(originals.length,0,item);
    if (item) byId.set(id,item); else byId.delete(id);
    terms = previous ? vocabulary(assets) : vocabulary([item],terms);
    journal.push({ revision, id, item });
    if (journal.length > 128) journal.shift();
    revision = randomUUID();
  }
  function catalogPage({ since, offset = 0 }) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('无效的目录位置。');
    const index = journal.findIndex(entry => entry.revision === since);
    if (since === revision || index >= 0) {
      return { revision, changes: since === revision ? [] : journal.slice(index).map(({id,item}) => ({id,item})) };
    }
    const rows = assets.slice(offset,offset+500);
    const next = offset + rows.length;
    return { revision, rows, next:next < assets.length ? next : null };
  }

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
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      refreshExternal();
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  // Local file grants and generated images awaiting new terms share the
  // same retention limit. Only the gallery can approve or discard proposals.
  function expire() {
    const now = Date.now();
    if (!db.prepare('SELECT 1 FROM pending_images WHERE expires <= ? LIMIT 1').get(now)) return 0;
    return db.prepare('DELETE FROM pending_images WHERE expires <= ?').run(now).changes;
  }
  function pending() {
    expire();
    return db.prepare('SELECT ref,metadata,proposal,expires FROM pending_images ORDER BY rowid DESC').all()
      .map(({ref,metadata,proposal,expires}) => ({
        ref,...JSON.parse(metadata),proposal:proposal && JSON.parse(proposal),expires,
      }));
  }
  function grant(ref) {
    const row = typeof ref === 'string' && db.prepare(
      'SELECT asset,metadata,proposal FROM pending_images WHERE ref=? AND expires>?'
    ).get(ref,Date.now());
    if (!row) throw Error('图片未授权、已过期或已处理，请在素材库重新选择图片。');
    return row;
  }
  function preview(ref,agent) {
    const row = grant(ref);
    if (agent && (!JSON.parse(row.metadata).allowPreview || row.proposal)) throw Error('没有查看这张缩略图的授权。');
    const bytes = db.prepare('SELECT thumb FROM pending_images WHERE ref=? AND expires>? AND (?=0 OR proposal IS NULL)')
      .get(ref,Date.now(),agent ? 1 : 0)?.thumb;
    if (!bytes) throw Error('预览授权已失效。');
    return Buffer.from(bytes).toString('base64');
  }
  function state() {
    const ids = key => (getSetting(key) ?? []).filter(id => byId.has(id));
    return { pending:pending(), favorites:ids('favorites'), recent:ids('recent'), prefs:getSetting('prefs') ?? {}, revision };
  }
  function identify(original) {
    const { bytes, format } = decode(original, maxBytes);
    const digest = createHash('sha256').update(bytes).digest('hex');
    return {id:hashes.get(digest) ?? 'local-' + digest,bytes,format};
  }
  function prepareImage(params,{id,bytes,format}=identify(params.original)) {
    if (byId.has(id)) return {id};
    const thumb = decode(params.thumb, 1024 * 1024);
    const { w, h, alpha } = params;
    if (thumb.format !== 'WEBP' || ![w,h].every(n => Number.isSafeInteger(n) && n > 0 && n <= 16384)
      || w * h > 32_000_000 || typeof alpha !== 'boolean') throw new Error('图片尺寸或缩略图无效。');
    const file = label(params.file, 255);
    if (!file.toLowerCase().endsWith('.' + format.toLowerCase()) && !(format === 'JPG' && /\.jpeg$/i.test(file))) {
      throw new Error('文件扩展名与图片格式不一致。');
    }
    return {id,bytes,thumb:thumb.bytes,image:{file,format,w,h,alpha,size:bytes.length}};
  }
  function stage({id,bytes,thumb,image},proposal=null) {
    if (db.prepare('SELECT COUNT(*) AS n FROM pending_images').get().n >= 20) throw Error('待处理图片最多 20 张，请先处理部分图片。');
    const ref = randomUUID();
    db.prepare('INSERT INTO pending_images (ref,asset,metadata,original,thumb,proposal,expires) VALUES (?,?,?,?,?,?,?)')
      .run(ref,id,JSON.stringify(image),bytes,thumb,proposal && JSON.stringify(proposal),Date.now()+86400000);
    return {ref};
  }
  function authorize(params) {
    const prepared = prepareImage(params);
    const {id,image} = prepared;
    if (!image) return {id,duplicate:true};
    return transaction(() => {
      expire();
      if (byId.has(id) || db.prepare('SELECT 1 FROM pending_images WHERE asset=?').get(id)) return {duplicate:true};
      return stage({...prepared,image:{...image,allowPreview:params.allowPreview === true}});
    });
  }
  function entry(id,image,fields,variantOf) {
    const {file,format,w,h,alpha,size} = image;
    const item = { ...fields,id,file,format,w,h,alpha,size,source:image.generated ? 'AI 生成' : '本地导入',local:true };
    if (variantOf) {
      const parent = requireAsset(variantOf);
      item.family = parent.family || parent.id;
    }
    return item;
  }
  function importImage(params) {
    const {id,bytes,thumb,image} = prepareImage(params);
    if (!image) return {id,duplicate:true};
    const item = transaction(() => {
      if (byId.has(id)) return null;
      const item = entry(id,image,approvedFields(params,terms),params.variantOf);
      db.prepare('INSERT INTO imports VALUES (?,?,?,?)').run(id,JSON.stringify(item),bytes,thumb);
      db.prepare('DELETE FROM pending_images WHERE asset=?').run(id);
      return item;
    });
    if (item) record(id,item);
    return {id,duplicate:!item};
  }
  async function importGenerated(input,block,inspect) {
    if (block.data.length > 4 * Math.ceil(maxBytes/3)) throw Error('生成图片不能超过 10 MB。');
    const original = identify('data:'+block.mimeType+';base64,'+block.data);
    const {id,bytes,format} = original;
    refreshExternal();
    if (byId.has(id)) return {status:'duplicate',id};
    const {fields} = review(input,terms);
    if (input.variantOf) requireAsset(input.variantOf);
    // Decode outside the write transaction. Recheck both the vocabulary and
    // pending proposals after decoding, as another window may have written.
    const info = await inspect('data:'+mime[format]+';base64,'+bytes.toString('base64'));
    const file = fields.name+'.'+format.toLowerCase();
    let added;
    const result = transaction(() => {
      if (byId.has(id)) return {status:'duplicate',id};
      const prepared = prepareImage({...info,file},original);
      const image = {...prepared.image,generated:true,allowPreview:false};
      const pending = db.prepare('SELECT proposal FROM pending_images WHERE asset=? AND expires>?').get(id,Date.now());
      if (pending?.proposal) return {status:'needs_confirmation'};
      const {fields,additions} = review(input,terms);
      const item = entry(id,image,fields,input.variantOf);
      if (input.dryRun) return {status:'preview',fields,additions};
      db.prepare('DELETE FROM pending_images WHERE asset=?').run(id);
      if (additions.length) {
        expire();
        stage({...prepared,image},{...fields,variantOf:input.variantOf});
        return {status:'needs_confirmation',fields,additions};
      }
      item.intake = 'AI 入库';
      db.prepare('INSERT INTO imports VALUES (?,?,?,?)').run(id,JSON.stringify(item),bytes,prepared.thumb);
      added = item;
      return {status:'imported',id};
    });
    if (added) record(id,added);
    return result;
  }
  function importAuthorized(input,agent) {
    let added;
    const result = transaction(() => {
      const {asset:id,metadata,proposal} = grant(input.ref);
      const image = JSON.parse(metadata);
      if (agent && image.generated) throw Error('该图片需要在素材库中确认新词。');
      if (agent && proposal) return {status:'needs_confirmation'};
      const {fields,additions} = review(input,terms);
      const item = entry(id,image,fields,input.variantOf);
      if (agent) item.intake = 'AI 入库';
      else if (proposal) item.intake = 'AI 建议，人工确认';
      if (agent && input.dryRun) return {status:'preview',fields,additions};
      if (agent && additions.length) {
        db.prepare('UPDATE pending_images SET proposal=? WHERE ref=?')
          .run(JSON.stringify({...fields,variantOf:input.variantOf}),input.ref);
        return {status:'needs_confirmation',fields,additions};
      }
      if (!agent) approvedFields(input,terms);
      if (!byId.has(id)) {
        // Copy within SQLite. The tool never handles original bytes.
        db.prepare('INSERT INTO imports SELECT asset,?,original,thumb FROM pending_images WHERE ref=?')
          .run(JSON.stringify(item),input.ref);
        added = item;
      }
      db.prepare('DELETE FROM pending_images WHERE ref=?').run(input.ref);
      return {status:added ? 'imported' : 'duplicate',id,duplicate:!added};
    });
    if (added) record(added.id,added);
    return result;
  }
  function change(method, params) {
    if (method === 'authorize') return authorize(params);
    if (method === 'confirmImport') return importAuthorized(params,false);
    if (method === 'revoke') return void db.prepare('DELETE FROM pending_images WHERE ref=?').run(params.ref);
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
      const next = transaction(() => {
        const updated = {...requireAsset(item.id),...approvedFields(params,terms)};
        db.prepare('UPDATE imports SET metadata=? WHERE id=?').run(JSON.stringify(updated), item.id);
        return updated;
      });
      record(item.id,next);
    } else if (method === 'remove') {
      transaction(() => {
        db.prepare('DELETE FROM imports WHERE id=?').run(item.id);
        for (const key of ['favorites','recent']) setSetting(key, state()[key].filter(id => id !== item.id));
      });
      record(item.id,null);
    } else throw new Error('不支持的素材操作。');
  }
  return {
    close: () => db.close(), state, requireAsset, bytes, importImage, change,
    catalog: () => assets, catalogPage, terms:() => terms, pending, expire, preview, importAuthorized, importGenerated, refreshExternal,
    image(id, thumb) {
      const item = requireAsset(id);
      const format = item.local && thumb ? 'WEBP' : item.format;
      return 'data:' + mime[format] + ';base64,' + bytes(item, thumb).toString('base64');
    },
  };
}
