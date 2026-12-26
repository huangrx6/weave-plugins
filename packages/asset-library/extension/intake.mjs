import { describe } from './search.mjs';

// Shared by the import form, SQLite writes and agent tools. Terms are scoped
// to their field: a series called "摄影" is not itself a style declaration.
export const limits = { name:100, type:40, style:40, purpose:80, topic:40, keywords:160 };
export const labels = { name:'名称', type:'分类', style:'风格', purpose:'用途', topic:'系列', keywords:'关键词' };
export const guidance = {
  name:'写画面主体或功能，如“数据库”“数据库备份”。用有意义的差异区分同名素材，去掉扩展名、尺寸、版本号和“最终版”。',
  type:'选一种素材类型，如“图标”或“背景图”。',
  style:'选一种画法，如“彩绘手记”。',
  purpose:'选 1 至 3 个使用场景，如“数据与存储、开发与运维”。',
  topic:'系列选填。成套素材使用同一系列名，如“远程主机”。',
  keywords:'选填，最多 8 个别名或检索词，如“database、db、SQL”。多项用顿号或逗号分隔。',
};
export const example = {
  name:'数据库', type:'图标', style:'彩绘手记', purpose:'数据与存储、开发与运维', topic:'远程主机', keywords:'database、db、SQL',
};
const aliases = {
  type: { icon:'图标', icons:'图标', illustration:'插画', avatar:'头像', background:'背景图',
    wallpaper:'背景图', 背景:'背景图', 壁纸:'背景图', cover:'封面', screenshot:'界面截图', 截图:'界面截图' },
  style: { 'pixel art':'像素乐园', 像素风:'像素乐园', 像素画:'像素乐园', 纸雕:'层叠纸景', 毛毡:'毛毡小铺' },
  purpose: { 存储:'数据与存储', 数据存储:'数据与存储', 数据库:'数据与存储', database:'数据与存储', storage:'数据与存储',
    运维:'开发与运维', 开发:'开发与运维', devops:'开发与运维', 安全:'安全与权限', 通信:'网络与通信' },
};

const clean = s => s.normalize('NFKC').trim().replace(/\s+/gu,' ');
const fold = s => clean(s).toLowerCase();
const separator = /[、,，;；]/u;
const illegal = /[\u0000-\u001f\u007f\\/:*?"<>|]/u;
const placeholder = /^(?:(?:img|dscf?|pxl|image|photo|screenshot|untitled|未命名|无标题|截[图屏]|图片|图像|新建位图|新建图片|微信图片|chatgpt image|generated image)(?:[\s_.()-]*\d.*)?|[0-9a-f]{16,}|\d{8,}|[._\s-]+|v\d+(?:\.\d+)*|最终版|副本)$/iu;
const suffix = /(?:[\s_-](?:v\d+(?:\.\d+)*|final|copy|\d{2,5}\s*[x×]\s*\d{2,5})|(?<=\p{Script=Han})v\d+(?:\.\d+)*|[\s_-]*(?:最终版|副本)|\.(?:png|jpe?g|webp))$/iu;

export function suggestName(file) {
  let name = clean(file).replace(/\.[^.]+$/u,'');
  while (suffix.test(name)) name = name.replace(suffix,'').trim();
  return placeholder.test(name) ? '' : name;
}

export function vocabulary(assets,terms = {type:new Map(),style:new Map(),purpose:new Map(),topic:new Map()}) {
  function add(key,value) {
    if (!value || value === '未指定' || value === '未分类') return;
    const k = fold(value);
    if (!terms[key].has(k)) terms[key].set(k,value);
  }
  for (const a of assets) {
    const {types,purposes} = describe(a);
    for (const type of types) add('type',type);
    add('style',a.style);
    add('topic',a.topic);
    for (const purpose of purposes) add('purpose',purpose);
  }
  return terms;
}

function text(key,value,max = limits[key]) {
  if (typeof value !== 'string') throw Error('请填写'+labels[key]+'。');
  const normalized = clean(value);
  if (!normalized || illegal.test(value) || illegal.test(normalized) || normalized.length > max) {
    throw Error(labels[key]+'需为 1 至 '+max+' 个字符，不能含路径符号或控制字符。');
  }
  return normalized;
}

export function displayName(input) {
  const name = text('name',input);
  if (placeholder.test(name) || suffix.test(name) || !/[\p{L}\p{N}]/u.test(name)) {
    throw Error('请用主体或功能命名，如“数据库”，去掉自动编号、尺寸、版本号和扩展名。');
  }
  return name;
}

/** @returns {{ fields: {name:string,type:string,style:string,purpose:string,topic:string,keywords:string}, additions:string[] }} */
export function review(input,terms) {
  const additions = new Set();
  function term(key,value) {
    const normalized = text(key,value,40);
    if (separator.test(normalized) || ['未指定','未分类'].includes(normalized)) throw Error('请选择具体的'+labels[key]+'。');
    const token = fold(normalized);
    const alias = Object.hasOwn(aliases,key) && Object.hasOwn(aliases[key],token) ? aliases[key][token] : normalized;
    const known = terms[key].get(fold(alias));
    if (known) return known;
    additions.add(labels[key]+'「'+alias+'」');
    return alias;
  }
  function list(key,raw,max) {
    if (typeof raw !== 'string') throw Error(guidance[key]);
    const values = new Map();
    for (const s of raw.split(separator)) {
      if (!s.trim()) continue;
      const value = key === 'purpose' ? term(key,s) : text(key,s);
      if (!values.has(fold(value))) values.set(fold(value),value);
    }
    if (values.size > max || (key === 'purpose' && !values.size)) throw Error(guidance[key]);
    return values.size ? text(key,[...values.values()].join('、')) : '';
  }
  const fields = {
    name:displayName(input.name),
    type:term('type',input.type),
    style:term('style',input.style),
    purpose:list('purpose',input.purpose,3),
    topic:!input.topic || input.topic === '未分类' ? '未分类' : term('topic',input.topic),
    keywords:list('keywords',input.keywords ?? '',8),
  };
  return {fields,additions:[...additions]};
}

export function approvedFields(input,terms) {
  const {fields,additions} = review(input,terms);
  const unconfirmed = additions.filter(title => !Array.isArray(input.confirmTerms) || !input.confirmTerms.includes(title));
  if (unconfirmed.length) throw Error('请先确认新增'+unconfirmed.join('、')+'。');
  return fields;
}
