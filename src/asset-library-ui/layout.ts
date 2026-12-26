import type { Asset, Preferences } from './model';

export const gap = 10;
type Box = { left: number; top: number; width: number; height: number };
const opening = [
  [0,0,.4,.51],[.4,0,.6,.61],[.6,0,.8,.366],[.8,0,1,.585],
  [0,.51,.2,1],[.2,.51,.4,1],[.4,.61,.6,1],[.6,.366,.8,.628],[.6,.628,.8,1],[.8,.585,1,1],
];

export function pageLayout(w: number, h: number, prefs: Preferences, featured: boolean) {
  const size = [0,128,190,255,325][prefs.zoom];
  const cols = Math.max(1, Math.min(12, Math.round(w / size)));
  const rows = Math.max(1, Math.min(8, Math.round(h / size)));
  const intro = featured && w >= 680 && h >= 360 && w/h > 1.2 && w/h < 2.55 && w < 1390
    && prefs.view === 'gallery' && prefs.zoom === 2;
  const count = prefs.view === 'list' ? Math.max(1, Math.floor((h-30)/60)) : intro ? 10 : cols * rows;
  return { cols, rows, count, intro };
}

// Balance rows or columns by aspect ratio. A partial last page uses only part
// of the viewport so the final few images don't stretch into long strips.
export function mosaic(items: Asset[], w: number, height: number, count: number, intro: boolean) {
  if (intro) return opening.map(([x,y,x2,y2]) => ({
    left: x*(w+gap), top: y*(height+gap), width: (x2-x)*(w+gap)-gap, height: (y2-y)*(height+gap)-gap,
  }));
  const n = items.length;
  if (!n) return [];
  const h = height * Math.min(1, Math.sqrt(n / count) * 1.18);
  const ratios = items.map(a => a.alpha ? Math.min(1.35,Math.max(.8,a.w/a.h)) : Math.min(2.35,Math.max(.42,a.w/a.h)));
  if (n <= 3 && n < count && w >= n*170) {
    const bh = Math.min(h, 360, (w-gap*(n-1))/ratios.reduce((a,b) => a+b));
    let left = 0;
    return ratios.map(r => {
      const box = { left, top: 0, width: bh*r, height: bh };
      left += box.width + gap;
      return box;
    });
  }
  let best = Infinity, boxes: Box[] = [];
  for (const columns of [false,true]) {
    const along = columns ? h : w, across = columns ? w : h;
    const weights = ratios.map(r => columns ? 1/r : r);
    for (let bands=1; bands<=Math.min(n, Math.floor(across/85)+1); bands++) {
      const groups = Array.from({length:bands}, () => ({ ids: [] as number[], sum: 0 }));
      weights.forEach((weight,i) => {
        const group = groups.reduce((a,b) => a.sum <= b.sum ? a : b);
        group.ids.push(i);
        group.sum += weight;
      });
      const sizes = groups.map(g => (along-gap*(g.ids.length-1))/g.sum);
      if (sizes.some(size => size <= 0)) continue;
      const stretch = (across-(bands-1)*gap)/sizes.reduce((a,b) => a+b);
      const score = Math.abs(Math.log(stretch)) + sizes.reduce((p,size) => p+Math.max(0,92-size*stretch)/90,0);
      if (score >= best) continue;
      best = score;
      boxes = [];
      let offset = 0;
      groups.forEach((group,j) => {
        const extent = sizes[j]*stretch;
        let cursor = 0;
        for (const i of group.ids) {
          const length = weights[i]*sizes[j];
          boxes[i] = columns ? { left:offset, top:cursor, width:extent, height:length }
            : { left:cursor, top:offset, width:length, height:extent };
          cursor += length + gap;
        }
        offset += extent + gap;
      });
    }
  }
  return boxes;
}
