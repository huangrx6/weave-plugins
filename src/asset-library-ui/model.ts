export type Asset = {
  id: string; name: string; type: string; topic: string; style: string; format: string;
  w: number; h: number; size: number; alpha: boolean; source: string; file: string;
  family?: string; local?: boolean;
};
export type Fields = Pick<Asset, 'name' | 'type' | 'topic' | 'style'>;
export type Scope = { section: 'all' | 'starred' | 'recent' | 'imported' } | { type: string; topic?: string };
export const sections = { all: '全部素材', starred: '我的收藏', recent: '最近浏览', imported: '本地导入' };
export const views = { gallery: '画廊', grid: '网格', list: '列表' };
export const sorts = { default: '默认顺序', name: '按名称', area: '按图片尺寸', size: '按文件大小' };
export const papers = { tint: '柔色背景', checker: '透明棋盘', white: '白色背景', black: '黑色背景' };
export type Preferences = {
  view: keyof typeof views; sort: keyof typeof sorts; zoom: number; collapsed: boolean; paper: keyof typeof papers;
};
export const defaults: Preferences = { view: 'gallery', sort: 'default', zoom: 2, collapsed: false, paper: 'tint' };
export type Snapshot = { revision: string; favorites: string[]; recent: string[]; prefs: Partial<Preferences> };
export const labels = { ratio: '比例', alpha: '背景', format: '格式', style: '风格', source: '来源' };
export type Facet = keyof typeof labels;
export type Filters = Partial<Record<Facet, string>>;
export const keys = <T extends object>(record: T) => Object.keys(record) as Array<keyof T>;
export const unique = (values: string[]) => Array.from(new Set(values));
export const dims = (a: Asset) => a.format === 'SVG' ? '矢量图' : a.w + ' × ' + a.h;
export const bytes = (a: Asset) => a.size >= 1048576 ? (a.size / 1048576).toFixed(1) + ' MB' : (a.size / 1024).toFixed(1) + ' KB';
const ratios = [[1,1],[16,9],[4,3],[3,2],[2,3],[3,4],[9,16],[21,9],[16,10],[4,5],[5,4]];
export const ratio = (a: Asset) => ratios.find(([x,y]) => Math.abs(a.w*y / (a.h*x) - 1) < 0.005)?.join(':') || '其他比例';
export const orientation = (a: Asset) => a.w === a.h ? '正方形' : a.w > a.h ? '横向' : '竖向';
export const background = (a: Asset) => a.alpha ? '透明' : '不透明';

export function choices(items: Asset[], key: Facet) {
  if (key === 'ratio') return ['横向','竖向', ...ratios.map(pair => pair.join(':')), '其他比例']
    .filter(r => items.some(a => orientation(a) === r || ratio(a) === r));
  return unique(items.map(a => key === 'alpha' ? background(a) : a[key]));
}

export function filterAssets(items: Asset[], query: string, filters: Filters, sort: Preferences['sort']) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = items.filter(a => {
    if (filters.ratio && filters.ratio !== orientation(a) && filters.ratio !== ratio(a)) return false;
    if (filters.alpha && filters.alpha !== background(a)) return false;
    if (filters.style && filters.style !== a.style || filters.source && filters.source !== a.source ||
      filters.format && filters.format !== a.format) return false;
    if (!terms.length) return true;
    const text = [a.name,a.id,a.file,a.type,a.topic,a.style,a.format,a.source,orientation(a),ratio(a),background(a)].join(' ').toLowerCase();
    return terms.every(term => term === '透明' || term === '不透明' ? term === background(a) : text.includes(term));
  });
  if (sort === 'name') matches.sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
  if (sort === 'size') matches.sort((a,b) => b.size - a.size);
  if (sort === 'area') matches.sort((a,b) => b.w*b.h - a.w*a.h);
  return matches;
}

export function categorize(assets: Asset[]) {
  const types = new Map<string, Asset[]>();
  for (const type of ['插画','图标','背景图','头像','封面','界面截图']) types.set(type, []);
  for (const a of assets) {
    if (!types.has(a.type)) types.set(a.type, []);
    types.get(a.type)!.push(a);
  }
  return types;
}

// An explicit family can connect different drawings. Within one topic, identical
// names also group together, without replacing either original.
export function families(assets: Asset[]) {
  const names = new Map<string, string>();
  const groups = new Map<string, Asset[]>();
  const key = (a: Asset) => JSON.stringify([a.type, a.topic, a.name.toLowerCase()]);
  for (const a of assets) if (a.family) names.set(key(a), a.family);
  const result = new Map<string, Asset[]>();
  for (const a of assets) {
    const name = key(a);
    const id = a.family ?? names.get(name) ?? a.id;
    names.set(name, id);
    if (!groups.has(id)) groups.set(id, []);
    const group = groups.get(id)!;
    group.push(a);
    result.set(a.id, group);
  }
  return result;
}

const tints: Record<string,string> = { rocket: 'lilac', panda: 'sand', arcade: 'sea', stonebridge: 'rose', 'notes-library-icon': 'butter' };
const palette = ['mist','sea','lilac','rose','sand','butter'];
export function tint(a: Asset) {
  return a.alpha ? tints[a.id] ?? palette[Array.from(a.id).reduce((sum,n) => sum+n.charCodeAt(0),0) % palette.length] : '';
}
