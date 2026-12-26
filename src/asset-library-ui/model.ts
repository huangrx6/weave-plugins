import { describe, matchesTerm, termsFor } from '../../packages/asset-library/extension/search.mjs';

export type Asset = {
  id: string; name: string; type: string; topic: string; style: string; format: string;
  w: number; h: number; size: number; alpha: boolean; source: string; file: string;
  purpose?: string; keywords?: string; intake?: string; family?: string; local?: boolean;
};
export type Fields = Pick<Asset, 'name' | 'type' | 'topic' | 'style' | 'purpose' | 'keywords'>;
export type Category = { type: string; style?: string; purpose?: string };
export type Scope = { section: 'all' | 'starred' } | Category;
export const sections = { all: '全部素材', starred: '我的收藏' };
export const scopeTitle = (s:Scope,byPurpose:boolean) => 'section' in s ? sections[s.section] :
  (byPurpose ? [s.type,s.purpose,s.style] : [s.type,s.style,s.purpose]).filter(Boolean).join(' / ');
export const views = { gallery: '画廊', grid: '网格', list: '列表' };
export const sorts = { default: '默认顺序', name: '按名称', area: '按图片尺寸', size: '按文件大小' };
export const papers = { tint: '柔色背景', checker: '透明棋盘', white: '白色背景', black: '黑色背景' };
export type Preferences = {
  view: keyof typeof views; sort: keyof typeof sorts; zoom: number; collapsed: boolean; paper: keyof typeof papers;
};
export const defaults: Preferences = { view: 'gallery', sort: 'default', zoom: 2, collapsed: false, paper: 'tint' };
export type PendingImage = {
  ref:string; file:string; w:number; h:number; expires:number; allowPreview:boolean; generated?:boolean;
  proposal: (Fields & { variantOf?:string }) | null;
};
export type Snapshot = { revision: string; pending:PendingImage[]; favorites: string[]; recent: string[]; prefs: Partial<Preferences> };
export const labels = { purpose: '用途', style: '风格', topic: '系列', ratio: '比例', alpha: '背景', format: '格式', source: '来源' };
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
  if (key === 'purpose') return unique(items.flatMap(a => describe(a).purposes));
  if (key === 'ratio') {
    const present = new Set(items.flatMap(a => [orientation(a),ratio(a)]));
    return ['横向','竖向', ...ratios.map(pair => pair.join(':')), '其他比例'].filter(r => present.has(r));
  }
  return unique(items.map(a => key === 'alpha' ? background(a) : a[key]));
}

export function filterAssets(items: Asset[], query: string, filters: Filters, sort: Preferences['sort']) {
  const terms = termsFor(query);
  if (!terms.length && !Object.keys(filters).length && sort === 'default') return items;
  const matches = items.filter(a => {
    if (filters.ratio && filters.ratio !== orientation(a) && filters.ratio !== ratio(a)) return false;
    if (filters.alpha && filters.alpha !== background(a)) return false;
    if (filters.style && filters.style !== a.style || filters.source && filters.source !== a.source ||
      filters.format && filters.format !== a.format) return false;
    if (filters.topic && filters.topic !== a.topic || filters.purpose && !describe(a).purposes.includes(filters.purpose)) return false;
    return terms.every(term => matchesTerm(a,term) || term === orientation(a) || term === ratio(a));
  });
  if (sort === 'name') matches.sort((a,b) => a.name.localeCompare(b.name,'zh-CN'));
  if (sort === 'size') matches.sort((a,b) => b.size - a.size);
  if (sort === 'area') matches.sort((a,b) => b.w*b.h - a.w*a.h);
  return matches;
}

export type Branch = { items: Asset[]; children: Map<string,Branch> };
function branch(map:Map<string,Branch>, name:string) {
  if (!map.has(name)) map.set(name,{items:[],children:new Map()});
  return map.get(name)!;
}

export function categorize(assets:Asset[],byPurpose = false) {
  const types = new Map<string,Branch>();
  for (const type of ['插画','图标','背景图','头像','封面','界面截图']) branch(types,type);
  for (const a of assets) {
    const { types:paths,purposes } = describe(a);
    for (const name of paths) {
      const type = branch(types,name);
      type.items.push(a);
      if (byPurpose) {
        for (const purpose of purposes) {
          const group = branch(type.children,purpose);
          group.items.push(a);
          branch(group.children,a.style).items.push(a);
        }
      } else {
        const style = branch(type.children,a.style);
        style.items.push(a);
        for (const purpose of purposes) branch(style.children,purpose).items.push(a);
      }
    }
  }
  for (const [name,b] of types) if (!b.items.length) types.delete(name);
  return types;
}

export function within(types: Map<string,Branch>, scope:Category,byPurpose = false) {
  let node = types.get(scope.type);
  const path = byPurpose ? [scope.purpose,scope.style] : [scope.style,scope.purpose];
  for (const name of path) if (name) node = node?.children.get(name);
  return node?.items ?? [];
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
